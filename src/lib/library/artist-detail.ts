import { compareKeys, sortKey } from './sort';
import type { ArtistDetail, Track } from './types';

/** Album (ignoring articles, album id as tie-break), then disc, then track number. */
export function artistPlayOrder(tracks: readonly Track[]): Track[] {
  return [...tracks].sort(
    (a, b) =>
      compareKeys(sortKey(a.albumTitle), sortKey(b.albumTitle)) ||
      a.albumId.localeCompare(b.albumId) ||
      a.disc - b.disc ||
      a.trackNumber - b.trackNumber,
  );
}

/** The artist's songs on albums that are not their own (samplers, guest appearances). */
export function appearsOn(detail: ArtistDetail): Track[] {
  const own = new Set(detail.albums.map((album) => album.id));
  return detail.tracks.filter((track) => !own.has(track.albumId));
}
