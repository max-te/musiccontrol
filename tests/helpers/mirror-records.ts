import type { KodiLinkedSong } from '../../src/lib/kodi/api/types';
import { kodiAlbumId, kodiArtistId, kodiGenreId, kodiTrackId } from '../../src/lib/library/ids';
import { sortKey } from '../../src/lib/library/sort';
import type { ArtistSummary, GenreSummary } from '../../src/lib/library/types';
import type { MirrorAlbum, MirrorRecords, MirrorSong } from '../../src/lib/mirror/types';

export function mirrorArtist(id: number, name: string): ArtistSummary {
  return { id: kodiArtistId(id), name, sortName: sortKey(name), artwork: undefined };
}

export function mirrorGenre(id: number, name: string): GenreSummary {
  return { id: kodiGenreId(id), name };
}

export function mirrorAlbum(
  id: number,
  title: string,
  options: {
    artist?: string;
    artistIds?: number[];
    genreIds?: number[];
    year?: number;
    compilation?: boolean;
  } = {},
): MirrorAlbum {
  const artist = options.artist ?? '';
  return {
    id: kodiAlbumId(id),
    title,
    displayArtist: artist,
    year: options.year,
    artwork: undefined,
    sortTitle: sortKey(title),
    sortArtist: sortKey(artist),
    isCompilation: options.compilation ?? false,
    artistIds: (options.artistIds ?? []).map(kodiArtistId),
    genreIds: (options.genreIds ?? []).map(kodiGenreId),
  };
}

export function mirrorSong(
  id: number,
  title: string,
  options: {
    album: MirrorAlbum;
    artist?: string;
    artistIds?: number[];
    genreIds?: number[];
    track?: number;
    disc?: number;
    duration?: number;
  },
): MirrorSong {
  return {
    id: kodiTrackId(id),
    title,
    displayArtist: options.artist ?? options.album.displayArtist,
    albumId: options.album.id,
    albumTitle: options.album.title,
    disc: options.disc ?? 1,
    trackNumber: options.track ?? 1,
    duration: options.duration ?? 180,
    artwork: undefined,
    file: `/music/${id}.mp3`,
    artistIds: (options.artistIds ?? []).map(kodiArtistId),
    genreIds: (options.genreIds ?? []).map(kodiGenreId),
  };
}

/** A small library shaped like the dockerized sample: own albums, a sampler, accents, two discs. */
export function sampleRecords(): MirrorRecords {
  const arrival = mirrorAlbum(3, 'Arrival', {
    artist: 'ABBA',
    artistIds: [4],
    genreIds: [1],
    year: 1976,
  });
  const abbeyRoad = mirrorAlbum(2, 'Abbey Road', {
    artist: 'The Beatles',
    artistIds: [5],
    genreIds: [2],
  });
  const kuschelrock = mirrorAlbum(6, 'Kuschelrock 5', {
    artist: 'Various Artists',
    artistIds: [2],
    genreIds: [1],
    compilation: true,
  });
  const zweiSeiten = mirrorAlbum(9, 'Zwei Seiten', {
    artist: 'Testband',
    artistIds: [6],
    genreIds: [2],
  });
  return {
    genres: [mirrorGenre(1, 'Pop'), mirrorGenre(2, 'Rock'), mirrorGenre(3, 'Liedermacher')],
    artists: [
      mirrorArtist(2, 'Various Artists'),
      mirrorArtist(4, 'ABBA'),
      mirrorArtist(5, 'The Beatles'),
      mirrorArtist(6, 'Testband'),
      mirrorArtist(7, 'Scorpions'),
    ],
    albums: [arrival, abbeyRoad, kuschelrock, zweiSeiten],
    songs: [
      mirrorSong(10, 'Dancing Queen', { album: arrival, artistIds: [4], genreIds: [1], track: 1 }),
      mirrorSong(11, 'Money, Money, Money', {
        album: arrival,
        artistIds: [4],
        genreIds: [1],
        track: 2,
      }),
      mirrorSong(18, 'Waterloo', { album: arrival, artistIds: [4], genreIds: [1], track: 3 }),
      mirrorSong(12, 'Something', { album: abbeyRoad, artistIds: [5], genreIds: [2], track: 2 }),
      mirrorSong(13, 'Come Together', {
        album: abbeyRoad,
        artistIds: [5],
        genreIds: [2],
        track: 1,
      }),
      mirrorSong(14, 'Fernando', {
        album: kuschelrock,
        artist: 'ABBA',
        artistIds: [4],
        genreIds: [1],
        track: 1,
      }),
      mirrorSong(15, 'Wind of Change', {
        album: kuschelrock,
        artist: 'Scorpions',
        artistIds: [7],
        genreIds: [1],
        track: 2,
      }),
      mirrorSong(16, 'Hakštok', {
        album: zweiSeiten,
        artistIds: [6],
        genreIds: [2],
        disc: 2,
        track: 1,
      }),
      mirrorSong(17, 'Straße', {
        album: zweiSeiten,
        artistIds: [6],
        genreIds: [2],
        disc: 1,
        track: 1,
      }),
    ],
  };
}

export function kodiLinkedSong(
  songid: number,
  title: string,
  options: { albumid?: number; artistid?: number[]; genreid?: number[] } = {},
): KodiLinkedSong {
  return {
    songid,
    label: title,
    title,
    displayartist: 'ABBA',
    albumid: options.albumid ?? 3,
    album: 'Arrival',
    track: songid,
    disc: 1,
    duration: 200,
    thumbnail: '',
    file: `/music/${songid}.mp3`,
    artistid: options.artistid ?? [4],
    genreid: options.genreid ?? [],
  };
}
