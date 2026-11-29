import type { ArtworkRef } from '../artwork/artwork';
import type { AlbumId, TrackId } from '../library/ids';

/** One entry of Kodi's music playlist. `index` is its playlist position. */
export type QueueItem = {
  /** Stable across moves, distinct for duplicates: use for keyed lists. */
  key: string;
  index: number;
  trackId: TrackId | null;
  title: string;
  artist: string;
  album: string;
  albumId: AlbumId | null;
  artwork?: ArtworkRef;
  duration: number;
};
