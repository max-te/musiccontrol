/** Load state of one detail page (album, artist, genre, playlist). Never rejects; failures land in `error`. */
export class DetailResource<T> {
  value = $state.raw<T | null>(null);
  error = $state<Error | null>(null);
  loading = $state(false);

  readonly #load: (show: (partial: T) => void) => Promise<T>;

  /** `load` may call `show` with interim values while it runs. */
  constructor(load: (show: (partial: T) => void) => Promise<T>) {
    this.#load = load;
  }

  /** Nothing loaded, nothing loading, and no failure waiting for "Try again" or a reconnect. */
  get needsLoad(): boolean {
    return this.value === null && !this.loading && this.error === null;
  }

  async load(): Promise<void> {
    if (this.loading) return;
    this.loading = true;
    this.error = null;
    let settled = false;
    const show = (partial: T) => {
      if (!settled) this.value = partial;
    };
    try {
      this.value = await this.#load(show);
    } catch (cause) {
      this.error = cause instanceof Error ? cause : new Error(String(cause));
    } finally {
      settled = true;
      this.loading = false;
    }
  }

  /** A reconnect gives a failed load another chance. */
  clearError(): void {
    this.error = null;
  }
}
