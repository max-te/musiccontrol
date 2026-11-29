import type { LibraryRepository } from './repository';
import type { SearchResults } from './types';

export const SEARCH_MIN_LENGTH = 2;
export const SEARCH_DELAY_MS = 300;

/** Debounced live search. Never rejects; failures land in `error`. Late answers to older queries are dropped. */
export class SearchStore {
  /** Exactly what the user typed (the field's value); searches use it trimmed. */
  query = $state('');
  results = $state.raw<SearchResults | null>(null);
  /** The trimmed query `results` answers; may lag behind `query` while typing. */
  resultsQuery = $state('');
  error = $state<Error | null>(null);
  loading = $state(false);

  readonly #repo: Pick<LibraryRepository, 'search'>;
  readonly #isConnected: () => boolean;
  #timer: ReturnType<typeof setTimeout> | undefined;
  #sequence = 0;

  constructor(repo: Pick<LibraryRepository, 'search'>, options: { isConnected: () => boolean }) {
    this.#repo = repo;
    this.#isConnected = options.isConnected;
  }

  setQuery(value: string, options: { immediate?: boolean } = {}): void {
    this.query = value;
    clearTimeout(this.#timer);
    if (value.trim().length < SEARCH_MIN_LENGTH) {
      this.#sequence++;
      this.results = null;
      this.resultsQuery = '';
      this.error = null;
      this.loading = false;
      return;
    }
    if (options.immediate) void this.run();
    else this.#timer = setTimeout(() => void this.run(), SEARCH_DELAY_MS);
  }

  /** Runs the current query now: "Try again", after reconnecting, or when the debounce fires. */
  async run(): Promise<void> {
    clearTimeout(this.#timer);
    const query = this.query.trim();
    if (query.length < SEARCH_MIN_LENGTH || !this.#isConnected()) return;
    const sequence = ++this.#sequence;
    this.error = null;
    this.loading = true;
    try {
      const results = await this.#repo.search(query);
      if (sequence !== this.#sequence) return;
      this.results = results;
      this.resultsQuery = query;
      this.error = null;
    } catch (cause) {
      if (sequence !== this.#sequence) return;
      this.error = cause instanceof Error ? cause : new Error(String(cause));
    } finally {
      if (sequence === this.#sequence) this.loading = false;
    }
  }

  dispose(): void {
    clearTimeout(this.#timer);
    this.#sequence++;
  }
}
