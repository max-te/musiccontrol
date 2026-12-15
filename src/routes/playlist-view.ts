import { m } from '../lib/i18n';
import { PlaylistHelperError, PlaylistTooLargeError } from '../lib/playlists/errors';
import type { NameProblem } from '../lib/playlists/names';
import type { PlaylistEntry } from '../lib/playlists/types';
import type { PlaylistRow } from '../ui/playlist-tracks';

export function playlistErrorMessage(error: unknown): string {
  if (error instanceof PlaylistTooLargeError) return m.toast_playlist_too_large();
  if (error instanceof PlaylistHelperError) {
    if (error.code === 'not_found') return m.playlist_gone();
    if (error.code === 'exists') return m.playlist_name_taken();
  }
  return m.toast_playlist_failed();
}

export function nameProblemMessage(problem: NameProblem): string {
  switch (problem) {
    case 'empty':
      return m.playlist_name_empty();
    case 'separator':
      return m.playlist_name_separator();
    case 'dot':
      return m.playlist_name_dot();
    case 'taken':
      return m.playlist_name_taken();
  }
}

export function playlistRows(
  entries: readonly PlaylistEntry[],
  notInLibrary: string,
  loading: string,
): PlaylistRow[] {
  return entries.map((entry) =>
    entry.kind === 'track'
      ? {
          key: entry.key,
          title: entry.track.title,
          artist: entry.track.displayArtist,
          duration: entry.track.duration,
          available: true,
        }
      : {
          key: entry.key,
          title: entry.label,
          artist: entry.kind === 'pending' ? loading : notInLibrary,
          duration: 0,
          available: false,
        },
  );
}

/** Index into the playlist's playable tracks; null for a missing entry. */
export function trackIndexAt(entries: readonly PlaylistEntry[], position: number): number | null {
  if (entries[position]?.kind !== 'track') return null;
  return entries.slice(0, position).filter((entry) => entry.kind === 'track').length;
}
