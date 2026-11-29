/** Session cache of a whole library list (albums, artists, genres). Never rejects; failures land in `error`. */
export class CachedList<T> {
  items = $state.raw<T[] | null>(null);
  error = $state<Error | null>(null);
  loading = $state(false);

  readonly #load: () => Promise<T[]>;
  #inflight: Promise<void> | null = null;

  constructor(load: () => Promise<T[]>) {
    this.#load = load;
  }

  ensureLoaded(): Promise<void> {
    if (this.#inflight) return this.#inflight;
    if (this.items) return Promise.resolve();
    return this.refresh();
  }

  refresh(): Promise<void> {
    if (this.#inflight) return this.#inflight;
    this.loading = true;
    this.#inflight = this.#load()
      .then(
        (items) => {
          this.items = items;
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

  /** After a library scan/clean: reload what was shown, leave unopened lists for later. */
  refreshIfLoaded(): Promise<void> {
    return this.items ? this.refresh() : Promise.resolve();
  }
}
