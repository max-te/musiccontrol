import type { Track } from '../library/types';

export type PlaylistEntry =
  | { kind: 'track'; key: string; file: string; track: Track }
  | { kind: 'missing'; key: string; file: string; label: string }
  /** Read from the file, but not looked up yet. */
  | { kind: 'pending'; key: string; file: string; label: string };

export type PlaylistDetail = {
  name: string;
  entries: PlaylistEntry[];
  tracks: Track[];
  totalDuration: number;
};
