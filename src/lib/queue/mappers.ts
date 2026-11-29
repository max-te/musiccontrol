import { toArtworkRef } from '../artwork/artwork';
import type { KodiPlaylistItem } from '../kodi/api/types';
import { kodiAlbumId, kodiTrackId } from '../library/ids';
import { itemArtist } from '../player/now-playing';
import type { QueueItem } from './types';

export function mapQueueItems(items: readonly KodiPlaylistItem[]): QueueItem[] {
  const seen = new Map<string, number>();
  return items.map((item, index) => {
    const trackId = item.type === 'song' && item.id !== undefined ? kodiTrackId(item.id) : null;
    const identity = trackId ?? `${item.type}:${item.label}`;
    const occurrence = seen.get(identity) ?? 0;
    seen.set(identity, occurrence + 1);
    return {
      key: `${identity}#${occurrence}`,
      index,
      trackId,
      title: item.title || item.label,
      artist: itemArtist(item),
      album: item.album ?? '',
      albumId: item.albumid ? kodiAlbumId(item.albumid) : null,
      artwork: toArtworkRef(item.thumbnail),
      duration: item.duration ?? 0,
    };
  });
}
