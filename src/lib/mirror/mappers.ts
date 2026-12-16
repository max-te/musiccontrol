import type { KodiAlbum, KodiLinkedSong } from '../kodi/api/types';
import { kodiArtistId, kodiGenreId, type GenreId } from '../library/ids';
import { mapAlbumSummary, mapTrack } from '../library/mappers';
import type { MirrorAlbum, MirrorSong } from './types';

/** Kodi repeats ids in some link lists (e.g. albumartistid [2, 2]). */
function unique(ids: readonly number[]): number[] {
  return [...new Set(ids)];
}

export function mapMirrorSong(song: KodiLinkedSong): MirrorSong {
  return {
    ...mapTrack(song),
    file: song.file,
    artistIds: unique(song.artistid ?? []).map(kodiArtistId),
    genreIds: unique(song.genreid ?? []).map(kodiGenreId),
  };
}

/** Kodi has no album genre ids; the caller passes the genres of the album's songs. */
export function mapMirrorAlbum(album: KodiAlbum, genreIds: GenreId[]): MirrorAlbum {
  return {
    ...mapAlbumSummary(album),
    isCompilation: album.compilation,
    artistIds: unique(album.artistid ?? []).map(kodiArtistId),
    genreIds,
  };
}
