import { toArtworkRef } from '../artwork/artwork';
import type { KodiAlbum, KodiArtist, KodiGenre, KodiSong } from '../kodi/api/types';
import { artistPlayOrder } from './artist-detail';
import { kodiAlbumId, kodiArtistId, kodiGenreId, kodiTrackId } from './ids';
import { sortKey } from './sort';
import type {
  AlbumDetail,
  AlbumSummary,
  ArtistDetail,
  ArtistSummary,
  GenreSummary,
  Track,
} from './types';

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
    albumTitle: song.album ?? '',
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

export function mapArtistSummary(artist: KodiArtist): ArtistSummary {
  const name = artist.artist || artist.label;
  return {
    id: kodiArtistId(artist.artistid),
    name,
    sortName: sortKey(name),
    artwork: toArtworkRef(artist.thumbnail),
  };
}

export function mapGenre(genre: KodiGenre): GenreSummary {
  return { id: kodiGenreId(genre.genreid), name: genre.title || genre.label };
}

export function mapArtistDetail(
  artist: KodiArtist,
  albums: readonly KodiAlbum[],
  songs: readonly KodiSong[],
): ArtistDetail {
  return {
    artist: mapArtistSummary(artist),
    albums: albums
      .filter((album) => album.artistid?.includes(artist.artistid))
      .map(mapAlbumSummary),
    tracks: artistPlayOrder(songs.map(mapTrack)),
  };
}
