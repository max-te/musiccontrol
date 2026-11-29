import type { AlbumId } from '../lib/library/ids';
import { compareKeys, firstByLetter } from '../lib/library/sort';
import type { AlbumSummary } from '../lib/library/types';

export type AlbumSort = 'title' | 'artist';

export const SORT_STORAGE_KEY = 'mc.albums.sort';

export function sortAlbums(albums: readonly AlbumSummary[], sort: AlbumSort): AlbumSummary[] {
  return [...albums].sort((a, b) =>
    sort === 'title'
      ? compareKeys(a.sortTitle, b.sortTitle) || compareKeys(a.sortArtist, b.sortArtist)
      : compareKeys(a.sortArtist, b.sortArtist) ||
        (a.year ?? 0) - (b.year ?? 0) ||
        compareKeys(a.sortTitle, b.sortTitle),
  );
}

export function letterAnchors(
  sorted: readonly AlbumSummary[],
  sort: AlbumSort,
): Map<string, AlbumId> {
  return firstByLetter(
    sorted,
    (album) => (sort === 'title' ? album.sortTitle : album.sortArtist),
    (album) => album.id,
  );
}

export function tileDomId(id: AlbumId): string {
  return `album-${id.replace(/[^a-zA-Z0-9_-]/g, '-')}`;
}

export function loadSort(storage: Storage): AlbumSort {
  try {
    return storage.getItem(SORT_STORAGE_KEY) === 'artist' ? 'artist' : 'title';
  } catch {
    return 'title';
  }
}

export function saveSort(storage: Storage, sort: AlbumSort): void {
  try {
    storage.setItem(SORT_STORAGE_KEY, sort);
  } catch {
    // Storage may be blocked or full; the in-memory sort still applies.
  }
}
