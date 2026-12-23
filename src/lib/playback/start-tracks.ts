import type { KodiApi } from '../kodi/api/api';
import { kodiNumericId, type TrackId } from '../library/ids';
import type { Track } from '../library/types';

export function songIdsOf(tracks: readonly { id: TrackId }[]): number[] {
  return tracks.map((track) => {
    const songid = kodiNumericId(track.id);
    if (songid === null) throw new Error(`Track ${track.id} is not playable via Kodi`);
    return songid;
  });
}

/** Replaces Kodi's music playlist with `tracks` and starts playing at `startIndex`. Not serialized. */
export async function startTracks(
  api: Pick<KodiApi, 'playlistClear' | 'playlistAddSongs' | 'openPlaylist'>,
  tracks: readonly Track[],
  startIndex = 0,
  shuffled = false,
): Promise<void> {
  if (tracks.length === 0) return;
  const songids = songIdsOf(tracks);
  const position = Math.min(Math.max(0, startIndex), tracks.length - 1);
  await api.playlistClear();
  await api.playlistAddSongs(songids);
  await api.openPlaylist(position, shuffled);
}
