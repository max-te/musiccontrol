import { toArtworkRef } from '../artwork/artwork';
import type { KodiPlaylistItem } from '../kodi/api/types';
import { kodiTrackId } from '../library/ids';
import { mapArtistRefs } from '../library/mappers';
import { itemAlbumId, itemArtist } from '../player/now-playing';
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
      artists: mapArtistRefs(item.artistid, item.artist),
      album: item.album ?? '',
      albumId: itemAlbumId(item),
      artwork: toArtworkRef(item.thumbnail),
      duration: item.duration ?? 0,
      ...(item.file ? { file: item.file } : {}),
    };
  });
}
