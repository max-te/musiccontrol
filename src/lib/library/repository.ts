import type { AlbumId } from './ids';
import type { AlbumDetail, AlbumSummary } from './types';

/** The seam between UI and library data. Phase 1: KodiLiveRepository; later: a local mirror. */
export interface LibraryRepository {
  getAlbums(): Promise<AlbumSummary[]>;
  getAlbum(id: AlbumId): Promise<AlbumDetail>;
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
