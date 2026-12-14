import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { SearchStore } from '../../../src/lib/library/search-store.svelte';
import type { SearchResults } from '../../../src/lib/library/types';

function results(artistTotal: number): SearchResults {
  return {
    artists: { items: [], total: artistTotal },
    albums: { items: [], total: 0 },
    tracks: { items: [], total: 0 },
  };
}

describe('SearchStore', () => {
  let connected: boolean;
  let search: ReturnType<typeof vi.fn<(query: string) => Promise<SearchResults>>>;
  let store: SearchStore;

  beforeEach(() => {
    vi.useFakeTimers();
    connected = true;
    search = vi.fn<(query: string) => Promise<SearchResults>>().mockResolvedValue(results(1));
    store = new SearchStore({ search }, { isConnected: () => connected });
  });

  afterEach(() => {
    store.dispose();
    vi.useRealTimers();
  });

  it('debounces typing and searches the trimmed query once', async () => {
    store.setQuery('ab');
    store.setQuery('abb');
    store.setQuery(' abba ');
    await vi.advanceTimersByTimeAsync(299);
    expect(search).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(search).toHaveBeenCalledExactlyOnceWith('abba');
    expect(store.query).toBe(' abba ');
    expect(store.results).toEqual(results(1));
    expect(store.loading).toBe(false);
  });

  it('ignores queries shorter than 2 characters and clears results', async () => {
    store.setQuery('ab');
    await vi.advanceTimersByTimeAsync(300);
    expect(store.results).not.toBeNull();
    store.setQuery(' a ');
    expect(store.results).toBeNull();
    await vi.advanceTimersByTimeAsync(300);
    expect(search).toHaveBeenCalledOnce();
  });

  it('drops a late answer to an older query', async () => {
    let resolveFirst!: (value: SearchResults) => void;
    search
      .mockImplementationOnce(() => new Promise((resolve) => (resolveFirst = resolve)))
      .mockResolvedValueOnce(results(2));
    store.setQuery('sin');
    await vi.advanceTimersByTimeAsync(300);
    store.setQuery('sine');
    await vi.advanceTimersByTimeAsync(300);
    resolveFirst(results(1));
    await vi.advanceTimersByTimeAsync(0);
    expect(store.results).toEqual(results(2));
    expect(store.loading).toBe(false);
  });

  it('stores errors instead of rejecting', async () => {
    search.mockRejectedValueOnce(new Error('down'));
    store.setQuery('abba', { immediate: true });
    await vi.advanceTimersByTimeAsync(0);
    expect(store.error?.message).toBe('down');
    expect(store.loading).toBe(false);
    await store.run();
    expect(store.error).toBeNull();
    expect(store.results).toEqual(results(1));
  });

  it('immediate queries skip the debounce', async () => {
    store.setQuery('abba', { immediate: true });
    await vi.advanceTimersByTimeAsync(0);
    expect(search).toHaveBeenCalledWith('abba');
  });

  it('sends nothing while disconnected; run() catches up after reconnecting', async () => {
    connected = false;
    store.setQuery('abba');
    await vi.advanceTimersByTimeAsync(300);
    expect(search).not.toHaveBeenCalled();
    connected = true;
    await store.run();
    expect(search).toHaveBeenCalledWith('abba');
  });

  it('clears a previous error when a new run starts', async () => {
    search.mockRejectedValueOnce(new Error('boom'));
    store.setQuery('abba', { immediate: true });
    await vi.advanceTimersByTimeAsync(0);
    expect(store.error).not.toBeNull();
    let resolvePending!: (value: SearchResults) => void;
    search.mockImplementationOnce(() => new Promise((resolve) => (resolvePending = resolve)));
    const pending = store.run();
    expect(store.error).toBeNull();
    expect(store.loading).toBe(true);
    resolvePending(results(3));
    await pending;
    expect(store.results).toEqual(results(3));
    expect(store.loading).toBe(false);
  });

  it('remembers which query the results belong to', async () => {
    store.setQuery('abba', { immediate: true });
    await vi.advanceTimersByTimeAsync(0);
    expect(store.resultsQuery).toBe('abba');
    store.setQuery('a');
    expect(store.resultsQuery).toBe('');
  });

  it('searches immediately when the delay is zero', () => {
    const instant = new SearchStore({ search }, { isConnected: () => true, delayMs: () => 0 });
    instant.setQuery('abba');
    expect(search).toHaveBeenCalledExactlyOnceWith('abba');
    instant.dispose();
  });

  it('reads the delay on every keystroke', async () => {
    let delay = 300;
    const switching = new SearchStore(
      { search },
      { isConnected: () => true, delayMs: () => delay },
    );
    switching.setQuery('abb');
    expect(search).not.toHaveBeenCalled();
    delay = 0;
    switching.setQuery('abba');
    expect(search).toHaveBeenCalledExactlyOnceWith('abba');
    await vi.advanceTimersByTimeAsync(300);
    expect(search).toHaveBeenCalledOnce();
    switching.dispose();
  });
});
