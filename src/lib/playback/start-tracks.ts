import type { KodiApi } from '../kodi/api/api';
import type { KodiPlaylistItemRef } from '../kodi/api/types';
import { kodiNumericId, type TrackId } from '../library/ids';
import type { Track } from '../library/types';

export type PlayableItem = KodiPlaylistItemRef;

export function songIdsOf(tracks: readonly { id: TrackId }[]): number[] {
  return tracks.map((track) => {
    const songid = kodiNumericId(track.id);
    if (songid === null) throw new Error(`Track ${track.id} is not playable via Kodi`);
    return songid;
  });
}

export function playableItemsOf(tracks: readonly { id: TrackId }[]): PlayableItem[] {
  return songIdsOf(tracks).map((songid) => ({ songid }));
}

/** Replaces Kodi's music playlist with `items` and starts playing at `startIndex`. Not serialized. */
export async function startItems(
  api: Pick<KodiApi, 'playlistClear' | 'playlistAddItems' | 'openPlaylist'>,
  items: readonly PlayableItem[],
  startIndex = 0,
  shuffled = false,
): Promise<void> {
  if (items.length === 0) return;
  const position = Math.min(Math.max(0, startIndex), items.length - 1);
  await api.playlistClear();
  await api.playlistAddItems(items);
  await api.openPlaylist(position, shuffled);
}

/** Replaces Kodi's music playlist with `tracks` and starts playing at `startIndex`. Not serialized. */
export async function startTracks(
  api: Pick<KodiApi, 'playlistClear' | 'playlistAddItems' | 'openPlaylist'>,
  tracks: readonly Track[],
  startIndex = 0,
  shuffled = false,
): Promise<void> {
  if (tracks.length === 0) return;
  await startItems(api, playableItemsOf(tracks), startIndex, shuffled);
}
