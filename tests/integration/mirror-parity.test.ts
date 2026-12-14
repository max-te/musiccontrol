import { describe, expect, it } from 'vite-plus/test';
import { KodiApi } from '../../src/lib/kodi/api/api';
import type { RpcCaller } from '../../src/lib/kodi/rpc/types';
import { KodiLiveRepository } from '../../src/lib/library/kodi-live-repository';
import type { AlbumSummary, Track } from '../../src/lib/library/types';
import { downloadLibrary } from '../../src/lib/mirror/download';
import { MirrorRepository } from '../../src/lib/mirror/mirror-repository';

const KODI_URL = process.env.KODI_PARITY_URL;

/** Plain HTTP JSON-RPC, enough for library reads. */
function httpRpc(baseUrl: string): RpcCaller {
  let nextId = 1;
  return {
    async call<T>(method: string, params?: Record<string, unknown>): Promise<T> {
      const response = await fetch(`${baseUrl}/jsonrpc`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: nextId++, method, params: params ?? {} }),
      });
      const body = (await response.json()) as { result?: T; error?: unknown };
      if (body.error) throw new Error(`${method}: ${JSON.stringify(body.error)}`);
      return body.result as T;
    },
    on: () => () => {},
  };
}

const sortedIds = (items: { id: string }[]) => items.map((item) => item.id).sort();
const summary = (album: AlbumSummary) => ({
  id: album.id,
  title: album.title,
  displayArtist: album.displayArtist,
  year: album.year,
  artwork: album.artwork,
  sortTitle: album.sortTitle,
  sortArtist: album.sortArtist,
});
const track = (t: Track) => ({
  id: t.id,
  title: t.title,
  displayArtist: t.displayArtist,
  albumId: t.albumId,
  albumTitle: t.albumTitle,
  disc: t.disc,
  trackNumber: t.trackNumber,
  duration: t.duration,
  artwork: t.artwork,
});

describe.skipIf(!KODI_URL)('mirror parity with live Kodi', () => {
  const api = new KodiApi(httpRpc(KODI_URL ?? ''));
  const live = new KodiLiveRepository(api);

  it('answers every album, artist and genre like Kodi', async () => {
    // A small page size exercises paging on the 28-song sample library.
    const mirror = new MirrorRepository(await downloadLibrary(api, { pageSize: 7 }));

    const liveAlbums = await live.getAlbums();
    expect(sortedIds(await mirror.getAlbums())).toEqual(sortedIds(liveAlbums));
    expect(sortedIds(await mirror.getArtists())).toEqual(sortedIds(await live.getArtists()));
    const liveGenres = await live.getGenres();
    expect(sortedIds(await mirror.getGenres())).toEqual(sortedIds(liveGenres));

    for (const { id } of liveAlbums) {
      const [m, l] = await Promise.all([mirror.getAlbum(id), live.getAlbum(id)]);
      expect(summary(m), id).toEqual(summary(l));
      expect([m.isCompilation, m.discCount, m.totalDuration], id).toEqual([
        l.isCompilation,
        l.discCount,
        l.totalDuration,
      ]);
      expect(m.tracks.map(track), id).toEqual(l.tracks.map(track));
    }

    for (const { id } of await live.getArtists()) {
      const [m, l] = await Promise.all([mirror.getArtist(id), live.getArtist(id)]);
      expect(sortedIds(m.albums), id).toEqual(sortedIds(l.albums));
      expect(m.tracks.map(track), id).toEqual(l.tracks.map(track));
    }

    for (const { id } of liveGenres) {
      const [m, l] = await Promise.all([mirror.getGenreAlbums(id), live.getGenreAlbums(id)]);
      expect(m.genre, id).toEqual(l.genre);
      expect(sortedIds(m.albums), id).toEqual(sortedIds(l.albums));
    }
  }, 60_000);

  it('finds at least what Kodi search finds', async () => {
    const mirror = new MirrorRepository(await downloadLibrary(api));
    for (const query of ['fern', 'abba', 'wolken', 'the', 'kuschel', 'ärzte']) {
      const [m, l] = await Promise.all([mirror.search(query), live.search(query)]);
      for (const group of ['artists', 'albums', 'tracks'] as const) {
        const found = new Set(m[group].items.map((item) => item.id));
        for (const item of l[group].items)
          expect(found.has(item.id), `${query}/${group}/${item.id}`).toBe(true);
      }
    }
  }, 60_000);
});
