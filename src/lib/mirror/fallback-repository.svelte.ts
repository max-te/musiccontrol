import type { AlbumId, ArtistId, GenreId, TrackId } from '../library/ids';
import type { LibraryRepository } from '../library/repository';
import type {
  AlbumDetail,
  AlbumSummary,
  ArtistDetail,
  ArtistRef,
  ArtistSummary,
  GenreSummary,
  SearchResults,
  Track,
} from '../library/types';
import type { TrackFiles } from './types';

export type LibrarySource = 'live' | 'mirror';

/** Resolves once `promise` settles or `ms` have passed, whichever comes first. Never rejects. */
export function settleWithin(promise: Promise<unknown>, ms: number): Promise<void> {
  return new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, ms);
    promise.then(
      () => {
        clearTimeout(timer);
        resolve();
      },
      () => {
        clearTimeout(timer);
        resolve();
      },
    );
  });
}

/** What the UI talks to: the mirror once there is one, Kodi live before that (spec §5.3). */
export class FallbackRepository implements LibraryRepository {
  source = $state<LibrarySource>('live');

  readonly #live: LibraryRepository;
  readonly #ready: Promise<unknown>;
  #mirror: (LibraryRepository & TrackFiles) | null = null;
  // eslint-disable-next-line svelte/prefer-svelte-reactivity -- not rendered state
  readonly #listeners = new Set<() => void>();

  constructor(live: LibraryRepository, options: { ready?: Promise<unknown> } = {}) {
    this.#live = live;
    this.#ready = options.ready ?? Promise.resolve();
  }

  useMirror(mirror: LibraryRepository & TrackFiles): void {
    this.#mirror = mirror;
    this.source = 'mirror';
    for (const listener of this.#listeners) {
      try {
        listener();
      } catch (error) {
        console.error('Library snapshot listener failed', error);
      }
    }
  }

  onSnapshotChanged(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  }

  async #repo(): Promise<LibraryRepository> {
    await this.#ready;
    return this.#mirror ?? this.#live;
  }

  async getAlbums(): Promise<AlbumSummary[]> {
    return (await this.#repo()).getAlbums();
  }

  async getAlbum(id: AlbumId): Promise<AlbumDetail> {
    return (await this.#repo()).getAlbum(id);
  }

  async getArtists(): Promise<ArtistSummary[]> {
    return (await this.#repo()).getArtists();
  }

  async getArtist(id: ArtistId): Promise<ArtistDetail> {
    return (await this.#repo()).getArtist(id);
  }

  async getTrackArtists(id: TrackId): Promise<ArtistRef[]> {
    return (await this.#repo()).getTrackArtists(id);
  }

  async getTrackFile(id: TrackId): Promise<string | null> {
    return (await this.#repo()).getTrackFile(id);
  }

  async getGenres(): Promise<GenreSummary[]> {
    return (await this.#repo()).getGenres();
  }

  async getGenreAlbums(id: GenreId): Promise<{ genre: GenreSummary; albums: AlbumSummary[] }> {
    return (await this.#repo()).getGenreAlbums(id);
  }

  async search(query: string): Promise<SearchResults> {
    return (await this.#repo()).search(query);
  }

  /** Null while answering live. */
  async tracksByFile(): Promise<ReadonlyMap<string, Track> | null> {
    await this.#ready;
    return this.#mirror?.tracksByFile() ?? null;
  }
}
