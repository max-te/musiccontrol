import type { KodiApi } from '../kodi/api/api';
import { KodiRpcError } from '../kodi/rpc/errors';
import { kodiNumericId, type AlbumId, type ArtistId, type GenreId, type TrackId } from './ids';
import {
  mapAlbumDetail,
  mapAlbumSummary,
  mapArtistDetail,
  mapArtistRefs,
  mapArtistSummary,
  mapGenre,
  mapTrack,
} from './mappers';
import {
  AlbumNotFoundError,
  ArtistNotFoundError,
  GenreNotFoundError,
  SEARCH_LIMIT,
  type LibraryRepository,
} from './repository';
import type {
  AlbumDetail,
  AlbumSummary,
  ArtistDetail,
  ArtistRef,
  ArtistSummary,
  GenreSummary,
  SearchResults,
} from './types';

/** JSON-RPC "Invalid params": what Kodi answers for an id that is not in its database. */
const INVALID_PARAMS = -32602;

type LibraryApi = Pick<
  KodiApi,
  | 'getAlbums'
  | 'getAlbumDetails'
  | 'getAlbumSongs'
  | 'getArtists'
  | 'getArtistDetails'
  | 'getSongArtists'
  | 'getSongFile'
  | 'getAlbumsByArtist'
  | 'getSongsByArtist'
  | 'getGenres'
  | 'getAlbumsByGenre'
  | 'searchArtists'
  | 'searchAlbums'
  | 'searchSongs'
>;

export class KodiLiveRepository implements LibraryRepository {
  readonly #api: LibraryApi;

  constructor(api: LibraryApi) {
    this.#api = api;
  }

  async getAlbums(): Promise<AlbumSummary[]> {
    return (await this.#api.getAlbums()).map(mapAlbumSummary);
  }

  async getAlbum(id: AlbumId): Promise<AlbumDetail> {
    const albumid = kodiNumericId(id);
    if (albumid === null) throw new AlbumNotFoundError(id);
    const [album, songs] = await Promise.all([
      this.#api.getAlbumDetails(albumid),
      this.#api.getAlbumSongs(albumid),
    ]);
    return mapAlbumDetail(album, songs);
  }

  async getArtists(): Promise<ArtistSummary[]> {
    return (await this.#api.getArtists()).map(mapArtistSummary);
  }

  async getArtist(id: ArtistId): Promise<ArtistDetail> {
    const artistid = kodiNumericId(id);
    if (artistid === null) throw new ArtistNotFoundError(id);
    const [artist, albums, songs] = await Promise.all([
      this.#api.getArtistDetails(artistid).catch((error: unknown) => {
        if (error instanceof KodiRpcError && error.code === INVALID_PARAMS) {
          throw new ArtistNotFoundError(id);
        }
        throw error;
      }),
      this.#api.getAlbumsByArtist(artistid),
      this.#api.getSongsByArtist(artistid),
    ]);
    return mapArtistDetail(artist, albums, songs);
  }

  async getTrackArtists(id: TrackId): Promise<ArtistRef[]> {
    const songid = kodiNumericId(id);
    if (songid === null) return [];
    try {
      const details = await this.#api.getSongArtists(songid);
      return mapArtistRefs(details.artistid, details.artist);
    } catch (error) {
      if (error instanceof KodiRpcError && error.code === INVALID_PARAMS) return [];
      throw error;
    }
  }

  async getTrackFile(id: TrackId): Promise<string | null> {
    const songid = kodiNumericId(id);
    if (songid === null) return null;
    try {
      return await this.#api.getSongFile(songid);
    } catch (error) {
      if (error instanceof KodiRpcError && error.code === INVALID_PARAMS) return null;
      throw error;
    }
  }

  async getGenres(): Promise<GenreSummary[]> {
    return (await this.#api.getGenres()).map(mapGenre);
  }

  async getGenreAlbums(id: GenreId): Promise<{ genre: GenreSummary; albums: AlbumSummary[] }> {
    const genreid = kodiNumericId(id);
    if (genreid === null) throw new GenreNotFoundError(id);
    // Kodi has no GetGenreDetails, so the name comes from the full (small) genre list.
    const [genres, albums] = await Promise.all([
      this.#api.getGenres(),
      this.#api.getAlbumsByGenre(genreid),
    ]);
    const genre = genres.find((candidate) => candidate.genreid === genreid);
    if (!genre) throw new GenreNotFoundError(id);
    return { genre: mapGenre(genre), albums: albums.map(mapAlbumSummary) };
  }

  async search(query: string): Promise<SearchResults> {
    const [artists, albums, songs] = await Promise.all([
      this.#api.searchArtists(query, SEARCH_LIMIT),
      this.#api.searchAlbums(query, SEARCH_LIMIT),
      this.#api.searchSongs(query, SEARCH_LIMIT),
    ]);
    return {
      artists: { items: artists.items.map(mapArtistSummary), total: artists.total },
      albums: { items: albums.items.map(mapAlbumSummary), total: albums.total },
      tracks: { items: songs.items.map(mapTrack), total: songs.total },
    };
  }
}
