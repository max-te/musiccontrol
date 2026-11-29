import { toArtworkRef } from '../artwork/artwork';
import type { KodiAlbum, KodiSong } from '../kodi/api/types';
import { kodiAlbumId, kodiTrackId } from './ids';
import { sortKey } from './sort';
import type { AlbumDetail, AlbumSummary, Track } from './types';

export function mapAlbumSummary(album: KodiAlbum): AlbumSummary {
  const title = album.title || album.label;
  const artist = album.displayartist ?? '';
  return {
    id: kodiAlbumId(album.albumid),
    title,
    displayArtist: artist,
    year: album.year > 0 ? album.year : undefined,
    artwork: toArtworkRef(album.thumbnail),
    sortTitle: sortKey(title),
    sortArtist: sortKey(artist),
  };
}

export function mapTrack(song: KodiSong): Track {
  return {
    id: kodiTrackId(song.songid),
    title: song.title || song.label,
    displayArtist: song.displayartist ?? '',
    albumId: kodiAlbumId(song.albumid),
    disc: song.disc > 0 ? song.disc : 1,
    trackNumber: song.track,
    duration: song.duration,
    artwork: toArtworkRef(song.thumbnail),
  };
}

export function mapAlbumDetail(album: KodiAlbum, songs: readonly KodiSong[]): AlbumDetail {
  const tracks = songs
    .map(mapTrack)
    .sort(
      (a, b) =>
        a.disc - b.disc || a.trackNumber - b.trackNumber || a.title.localeCompare(b.title, 'de'),
    );
  return {
    ...mapAlbumSummary(album),
    isCompilation: album.compilation,
    tracks,
    totalDuration: tracks.reduce((sum, track) => sum + track.duration, 0),
    discCount: tracks.reduce((max, track) => Math.max(max, track.disc), 1),
  };
}
