import { describe, expect, it, vi } from 'vitest';
import type { KodiAlbum, KodiLinkedSong } from '../../../src/lib/kodi/api/types';
import {
  downloadLibrary,
  latestLibraryChange,
  MirrorDownloadError,
  readFingerprint,
  sameFingerprint,
} from '../../../src/lib/mirror/download';
import type { SyncProgress } from '../../../src/lib/mirror/types';
import { kodiLinkedSong } from '../../helpers/mirror-records';

function kodiAlbum(albumid: number, title: string, artistid: number[]): KodiAlbum {
  return {
    albumid,
    label: title,
    title,
    displayartist: '',
    year: 0,
    thumbnail: '',
    compilation: false,
    artistid,
  };
}

function downloadApi(songs: KodiLinkedSong[]) {
  return {
    getGenres: vi.fn(async () => [
      { genreid: 1, label: 'Pop', title: 'Pop' },
      { genreid: 2, label: 'Rock', title: 'Rock' },
    ]),
    getArtists: vi.fn(async () => [{ artistid: 4, artist: 'ABBA', label: 'ABBA', thumbnail: '' }]),
    getAlbums: vi.fn(async () => [
      kodiAlbum(3, 'Arrival', [4]),
      kodiAlbum(6, 'Kuschelrock 5', [2]),
    ]),
    getSongsPage: vi.fn(async (start: number, end: number) => ({
      items: songs.slice(start, end),
      total: songs.length,
    })),
  };
}

describe('fingerprint', () => {
  const base = { stamps: { a: '1', b: '2' }, songs: 3, albums: 2, artists: 1 };

  it('ignores the order of stamp names', () => {
    expect(sameFingerprint(base, { ...base, stamps: { b: '2', a: '1' } })).toBe(true);
  });

  it('differs when a stamp or a count differs', () => {
    expect(sameFingerprint(base, { ...base, stamps: { a: '1', b: '3' } })).toBe(false);
    expect(sameFingerprint(base, { ...base, songs: 4 })).toBe(false);
  });

  it('reads stamps and counts from Kodi', async () => {
    const api = {
      getLibraryStamps: vi.fn(async () => ({ songsmodified: 'x' })),
      countLibrary: vi.fn(async () => ({ songs: 28, albums: 9, artists: 11 })),
    };
    expect(await readFingerprint(api)).toEqual({
      stamps: { songsmodified: 'x' },
      songs: 28,
      albums: 9,
      artists: 11,
    });
  });
});

describe('latestLibraryChange', () => {
  it('returns the newest Kodi UTC timestamp', () => {
    const stamps = {
      librarylastupdated: '2026-11-29 15:24:34',
      albumsmodified: '2026-11-29 16:54:18',
      librarylastcleaned: '',
    };
    expect(latestLibraryChange(stamps)).toBe(Date.UTC(2026, 10, 29, 16, 54, 18));
  });

  it('returns null when no valid timestamp is present', () => {
    expect(
      latestLibraryChange({
        empty: '',
        zero: '0000-00-00 00:00:00',
        invalid: 'changed',
      }),
    ).toBeNull();
  });
});

describe('downloadLibrary', () => {
  it('downloads songs page by page and reports progress', async () => {
    const songs = [1, 2, 3, 4, 5].map((id) => kodiLinkedSong(id, `Song ${id}`));
    const api = downloadApi(songs);
    const progress: SyncProgress[] = [];
    const records = await downloadLibrary(api, {
      pageSize: 2,
      onProgress: (p) => progress.push(p),
    });
    expect(api.getSongsPage.mock.calls).toEqual([
      [0, 2],
      [2, 4],
      [4, 6],
    ]);
    expect(progress).toEqual([
      { done: 2, total: 5 },
      { done: 4, total: 5 },
      { done: 5, total: 5 },
    ]);
    expect(records.songs.map((song) => song.id)).toEqual(['k:1', 'k:2', 'k:3', 'k:4', 'k:5']);
    expect(records.artists.map((artist) => artist.name)).toEqual(['ABBA']);
    expect(records.genres.map((genre) => genre.name)).toEqual(['Pop', 'Rock']);
  });

  it("derives each album's genres from its songs", async () => {
    const api = downloadApi([
      kodiLinkedSong(1, 'A', { albumid: 3, genreid: [1] }),
      kodiLinkedSong(2, 'B', { albumid: 3, genreid: [1, 2] }),
      kodiLinkedSong(3, 'C', { albumid: 6, genreid: [] }),
    ]);
    const { albums } = await downloadLibrary(api);
    const byId = new Map(albums.map((album) => [album.id, album]));
    expect([...byId.get('k:3' as never)!.genreIds].sort()).toEqual(['k:1', 'k:2']);
    expect(byId.get('k:6' as never)!.genreIds).toEqual([]);
    expect(byId.get('k:3' as never)!.artistIds).toEqual(['k:4']);
  });

  it('accepts an empty library', async () => {
    const records = await downloadLibrary(downloadApi([]));
    expect(records.songs).toEqual([]);
  });

  it('fails when Kodi lists a song twice', async () => {
    const api = downloadApi([kodiLinkedSong(1, 'A'), kodiLinkedSong(1, 'A')]);
    await expect(downloadLibrary(api, { pageSize: 1 })).rejects.toBeInstanceOf(MirrorDownloadError);
  });

  it('fails when fewer songs arrive than Kodi announced', async () => {
    const api = downloadApi([kodiLinkedSong(1, 'A')]);
    api.getSongsPage.mockResolvedValue({ items: [], total: 1 });
    await expect(downloadLibrary(api)).rejects.toBeInstanceOf(MirrorDownloadError);
  });
});
