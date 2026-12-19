import { m } from '../lib/i18n';
import type { EditFailure } from '../lib/playlists/errors';
import type { NameProblem } from '../lib/playlists/names';
import type { PlaylistEntry } from '../lib/playlists/types';
import type { PlaylistRow } from '../ui/playlist-tracks';

export function editFailureMessage(failure: EditFailure): string {
  switch (failure) {
    case 'too_large':
      return m.toast_playlist_too_large();
    case 'gone':
      return m.playlist_gone();
    case 'name_taken':
      return m.playlist_name_taken();
    case 'failed':
      return m.toast_playlist_failed();
  }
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
