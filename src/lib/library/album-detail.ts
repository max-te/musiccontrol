import type { AlbumDetail, AlbumSummary, ArtistRef, Track } from './types';

/** Disc, then track number, then title. */
export function albumTrackOrder(a: Track, b: Track): number {
  return a.disc - b.disc || a.trackNumber - b.trackNumber || a.title.localeCompare(b.title, 'de');
}

export function toAlbumDetail(
  summary: AlbumSummary,
  isCompilation: boolean,
  albumArtists: ArtistRef[],
  tracks: readonly Track[],
): AlbumDetail {
  const sorted = [...tracks].sort(albumTrackOrder);
  return {
    ...summary,
    isCompilation,
    albumArtists,
    tracks: sorted,
    totalDuration: sorted.reduce((sum, track) => sum + track.duration, 0),
    discCount: sorted.reduce((max, track) => Math.max(max, track.disc), 1),
  };
}
