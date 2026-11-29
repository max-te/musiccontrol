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

/** No album page for a song without an album tag: Kodi files it under a hidden, untitled "single" album. */
export function itemAlbumId(item: { album?: string; albumid?: number }): AlbumId | null {
  return item.albumid && item.album ? kodiAlbumId(item.albumid) : null;
}

export function mapNowPlaying(item: KodiPlayerItem): NowPlaying {
  return {
    trackId: item.type === 'song' && item.id !== undefined ? kodiTrackId(item.id) : null,
    title: item.title || item.label,
    artist: itemArtist(item),
    album: item.album ?? '',
    albumId: itemAlbumId(item),
    artwork: toArtworkRef(item.thumbnail),
  };
}
