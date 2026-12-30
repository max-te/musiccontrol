import type { ArtworkRef } from '../artwork/artwork';
import type { AlbumId, TrackId } from '../library/ids';
import type { ArtistRef } from '../library/types';

/** One entry of Kodi's music playlist. `index` is its playlist position. */
export type QueueItem = {
  /** Stable across moves, distinct for duplicates: use for keyed lists. */
  key: string;
  index: number;
  trackId: TrackId | null;
  title: string;
  artist: string;
  artists: ArtistRef[];
  album: string;
  albumId: AlbumId | null;
  artwork?: ArtworkRef;
  duration: number;
  file?: string;
};
