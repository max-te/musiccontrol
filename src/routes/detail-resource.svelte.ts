/** Load state of one detail page (album, artist, genre). Never rejects; failures land in `error`. */
export class DetailResource<T> {
  value = $state.raw<T | null>(null);
  error = $state<Error | null>(null);
  loading = $state(false);

  readonly #load: () => Promise<T>;

  constructor(load: () => Promise<T>) {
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
    try {
      this.value = await this.#load();
    } catch (cause) {
      this.error = cause instanceof Error ? cause : new Error(String(cause));
    } finally {
      this.loading = false;
    }
  }

  /** A reconnect gives a failed load another chance. */
  clearError(): void {
    this.error = null;
  }
}
