import type { Track } from '../library/types';

export type PlaylistEntry =
  | { kind: 'track'; key: string; file: string; track: Track }
  | { kind: 'missing'; key: string; file: string; label: string };

export type PlaylistDetail = {
  name: string;
  entries: PlaylistEntry[];
  tracks: Track[];
  totalDuration: number;
};
