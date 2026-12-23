import type { TrackId } from '../library/ids';
import type { Track } from '../library/types';

/** What a saved-playlist edit needs from a song: its Kodi song id. */
export type PlaylistSong = { id: TrackId };

export type PlaylistEntry =
  | { kind: 'track'; key: string; file: string; track: Track }
  | { kind: 'missing'; key: string; file: string; label: string }
  /** Read from the file, but not looked up yet. */
  | { kind: 'pending'; key: string; file: string; label: string };

export type PlaylistDetail = {
  name: string;
  entries: PlaylistEntry[];
};
