import type { KodiApi } from '../kodi/api/api';
import type { KodiAlbum } from '../kodi/api/types';
import { mapAlbumSummary } from './mappers';
import type { AlbumSummary } from './types';

/** Shelves with a see-all page; also the names in their routes. */
export const HISTORY_SHELVES = ['played', 'added', 'top'] as const;
export type HistoryShelf = (typeof HISTORY_SHELVES)[number];
export type Shelf = HistoryShelf | 'random';

/** Albums on a Library page shelf. */
export const SHELF_LIMIT = 12;
/** Albums on a see-all page. */
export const SEE_ALL_LIMIT = 50;

export type ShelfApi = Pick<
  KodiApi,
  'getRecentlyPlayedAlbums' | 'getRecentlyAddedAlbums' | 'getMostPlayedAlbums' | 'getRandomAlbums'
>;

export function isHistoryShelf(value: string): value is HistoryShelf {
  return (HISTORY_SHELVES as readonly string[]).includes(value);
}

function fetchShelf(api: ShelfApi, shelf: Shelf, limit: number): Promise<KodiAlbum[]> {
  switch (shelf) {
    case 'played':
      return api.getRecentlyPlayedAlbums(limit);
    case 'added':
      return api.getRecentlyAddedAlbums(limit);
    case 'top':
      return api.getMostPlayedAlbums(limit);
    case 'random':
      return api.getRandomAlbums(limit);
  }
}

function belongsOn(shelf: Shelf, album: KodiAlbum): boolean {
  if (shelf === 'played') return Boolean(album.lastplayed);
  if (shelf === 'top') return (album.playcount ?? 0) > 0;
  return true;
}

/** Asks Kodi live for a shelf; the mirror holds no play data. */
export async function loadShelf(
  api: ShelfApi,
  shelf: Shelf,
  limit: number,
): Promise<AlbumSummary[]> {
  const albums = await fetchShelf(api, shelf, limit);
  return albums.filter((album) => belongsOn(shelf, album)).map(mapAlbumSummary);
}
