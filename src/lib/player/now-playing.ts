import { toArtworkRef, type ArtworkRef } from '../artwork/artwork';
import type { KodiPlayerItem } from '../kodi/api/types';
import { kodiAlbumId, kodiTrackId, type AlbumId, type TrackId } from '../library/ids';

export type NowPlaying = {
  trackId: TrackId | null;
  title: string;
  artist: string;
  album: string;
  albumId: AlbumId | null;
  artwork?: ArtworkRef;
};

export function itemArtist(item: { displayartist?: string; artist?: string[] }): string {
  return item.displayartist || (item.artist ?? []).join(', ');
}

export function mapNowPlaying(item: KodiPlayerItem): NowPlaying {
  return {
    trackId: item.type === 'song' && item.id !== undefined ? kodiTrackId(item.id) : null,
    title: item.title || item.label,
    artist: itemArtist(item),
    album: item.album ?? '',
    albumId: item.albumid ? kodiAlbumId(item.albumid) : null,
    artwork: toArtworkRef(item.thumbnail),
  };
}
