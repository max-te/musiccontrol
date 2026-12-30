import type { AlbumId, ArtistId, GenreId, TrackId } from './ids';
import type {
  AlbumDetail,
  AlbumSummary,
  ArtistDetail,
  ArtistRef,
  ArtistSummary,
  GenreSummary,
  SearchResults,
} from './types';

/** Maximum results per search group. */
export const SEARCH_LIMIT = 50;

/** The seam between UI and library data. Phase 1: KodiLiveRepository; later: a local mirror. */
export interface LibraryRepository {
  getAlbums(): Promise<AlbumSummary[]>;
  getAlbum(id: AlbumId): Promise<AlbumDetail>;
  getArtists(): Promise<ArtistSummary[]>;
  /** @throws ArtistNotFoundError */
  getArtist(id: ArtistId): Promise<ArtistDetail>;
  /** Song artists for a track; used for playlist items, which lack artist ids. */
  getTrackArtists(id: TrackId): Promise<ArtistRef[]>;
  /** Kodi file path for a library track; used to open its containing folder. */
  getTrackFile(id: TrackId): Promise<string | null>;
  getGenres(): Promise<GenreSummary[]>;
  /** @throws GenreNotFoundError */
  getGenreAlbums(id: GenreId): Promise<{ genre: GenreSummary; albums: AlbumSummary[] }>;
  search(query: string): Promise<SearchResults>;
}

export class AlbumNotFoundError extends Error {
  constructor(id: string) {
    super(`Album not found: ${id}`);
    this.name = 'AlbumNotFoundError';
  }
}

export class ArtistNotFoundError extends Error {
  constructor(id: string) {
    super(`Artist not found: ${id}`);
    this.name = 'ArtistNotFoundError';
  }
}

export class GenreNotFoundError extends Error {
  constructor(id: string) {
    super(`Genre not found: ${id}`);
    this.name = 'GenreNotFoundError';
  }
}
