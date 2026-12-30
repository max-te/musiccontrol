import type { AlbumId, TrackId } from '../lib/library/ids';
import type { ArtistRef } from '../lib/library/types';

export type QueueRow = {
  key: string;
  /** Kodi playlist index. */
  index: number;
  trackId: TrackId | null;
  title: string;
  artist: string;
  artists: readonly ArtistRef[];
  albumId: AlbumId | null;
  file?: string;
  coverSrc?: string;
  placeholder: { initials: string; hue: number };
};

/** The list position a dragged row lands on after moving `dy` pixels, kept within [min, max]. */
export function dropIndex(
  from: number,
  dy: number,
  rowHeight: number,
  min: number,
  max: number,
): number {
  if (rowHeight <= 0) return from;
  return Math.min(max, Math.max(min, from + Math.round(dy / rowHeight)));
}

/** A copy of `items` with the item at `from` moved so it ends up at index `to`. */
export function moved<T>(items: readonly T[], from: number, to: number): T[] {
  const next = [...items];
  const [item] = next.splice(from, 1);
  if (item !== undefined) next.splice(to, 0, item);
  return next;
}
