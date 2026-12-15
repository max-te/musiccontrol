import { describe, expect, it, vi } from 'vite-plus/test';
import type { KodiAlbum } from '../../../src/lib/kodi/api/types';
import { mapAlbumSummary } from '../../../src/lib/library/mappers';
import { isHistoryShelf, loadShelf, type ShelfApi } from '../../../src/lib/library/shelves';

function album(albumid: number, extra: Partial<KodiAlbum> = {}): KodiAlbum {
  return {
    albumid,
    label: `Album ${albumid}`,
    title: `Album ${albumid}`,
    displayartist: 'Artist',
    year: 2000,
    thumbnail: '',
    compilation: false,
    ...extra,
  };
}

function stubApi(albums: KodiAlbum[]) {
  return {
    getRecentlyPlayedAlbums: vi.fn(async () => albums),
    getRecentlyAddedAlbums: vi.fn(async () => albums),
    getMostPlayedAlbums: vi.fn(async () => albums),
    getRandomAlbums: vi.fn(async () => albums),
  } satisfies ShelfApi;
}

describe('loadShelf', () => {
  it('drops never-played albums from recently played', async () => {
    const played = album(1, { lastplayed: '2026-12-14 19:36:40' });
    const api = stubApi([played, album(2, { lastplayed: '' })]);
    await expect(loadShelf(api, 'played', 12)).resolves.toEqual([mapAlbumSummary(played)]);
    expect(api.getRecentlyPlayedAlbums).toHaveBeenCalledWith(12);
  });

  it('drops albums with no plays from most played and keeps the order', async () => {
    const twice = album(1, { playcount: 2 });
    const once = album(3, { playcount: 1 });
    const api = stubApi([twice, once, album(2, { playcount: 0 })]);
    await expect(loadShelf(api, 'top', 50)).resolves.toEqual([
      mapAlbumSummary(twice),
      mapAlbumSummary(once),
    ]);
    expect(api.getMostPlayedAlbums).toHaveBeenCalledWith(50);
  });

  it.each([
    ['added', 'getRecentlyAddedAlbums'],
    ['random', 'getRandomAlbums'],
  ] as const)('keeps every album on the %s shelf', async (shelf, method) => {
    const albums = [album(1), album(2)];
    const api = stubApi(albums);
    await expect(loadShelf(api, shelf, 12)).resolves.toEqual(albums.map(mapAlbumSummary));
    expect(api[method]).toHaveBeenCalledWith(12);
  });
});

describe('isHistoryShelf', () => {
  it('accepts the shelves with a see-all page only', () => {
    expect(isHistoryShelf('played')).toBe(true);
    expect(isHistoryShelf('added')).toBe(true);
    expect(isHistoryShelf('top')).toBe(true);
    expect(isHistoryShelf('random')).toBe(false);
    expect(isHistoryShelf('')).toBe(false);
  });
});
