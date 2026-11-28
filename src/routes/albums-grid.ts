import type { AlbumId } from '../lib/library/ids';
import { compareKeys, indexLetter } from '../lib/library/sort';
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
  const anchors = new Map<string, AlbumId>();
  for (const album of sorted) {
    const letter = indexLetter(sort === 'title' ? album.sortTitle : album.sortArtist);
    if (!anchors.has(letter)) anchors.set(letter, album.id);
  }
  return anchors;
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
