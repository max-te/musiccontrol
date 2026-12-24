import { m } from '../lib/i18n';
import type { PlaylistSong } from '../lib/playlists/types';
import type { SheetAction } from '../ui/action-sheet';

/** The "Add to playlist…" entry; none when there is no library song to add. */
export function playlistAddActions(
  songs: readonly PlaylistSong[],
  available: boolean,
  onselect: () => void,
): SheetAction[] {
  if (songs.length === 0) return [];
  return [{ label: m.playlist_add(), disabled: !available, onselect }];
}
