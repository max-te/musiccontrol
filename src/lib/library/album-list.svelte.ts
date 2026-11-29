import type { LibraryRepository } from './repository';
import type { AlbumSummary } from './types';

/** Session cache of all albums for the grid. Never rejects; failures land in `error`. */
export class AlbumList {
  items = $state.raw<AlbumSummary[] | null>(null);
  error = $state<Error | null>(null);
  loading = $state(false);

  readonly #repo: LibraryRepository;
  #inflight: Promise<void> | null = null;

  constructor(repo: LibraryRepository) {
    this.#repo = repo;
  }

  ensureLoaded(): Promise<void> {
    if (this.#inflight) return this.#inflight;
    if (this.items) return Promise.resolve();
    return this.refresh();
  }

  refresh(): Promise<void> {
    if (this.#inflight) return this.#inflight;
    this.loading = true;
    this.#inflight = this.#repo
      .getAlbums()
      .then(
        (albums) => {
          this.items = albums;
          this.error = null;
        },
        (error: unknown) => {
          this.error = error instanceof Error ? error : new Error(String(error));
        },
      )
      .finally(() => {
        this.loading = false;
        this.#inflight = null;
      });
    return this.#inflight;
  }
}
