import { SEARCH_MIN_LENGTH } from '../lib/library/search-store.svelte';
import type { SearchResults } from '../lib/library/types';

export type SearchView =
  | { kind: 'genres' }
  | { kind: 'error' }
  | { kind: 'empty'; query: string }
  | { kind: 'results' }
  | { kind: 'loading' }
  | { kind: 'idle' };

/** What the search page shows. The branch order matters: it decides which state wins. */
export function searchView(state: {
  query: string;
  results: SearchResults | null;
  resultsQuery: string;
  error: Error | null;
  loading: boolean;
}): SearchView {
  if (state.query.trim().length < SEARCH_MIN_LENGTH) return { kind: 'genres' };
  if (state.error) return { kind: 'error' };
  const { results } = state;
  if (results) {
    const total = results.artists.total + results.albums.total + results.tracks.total;
    if (total === 0) return { kind: 'empty', query: state.resultsQuery };
    return { kind: 'results' };
  }
  if (state.loading) return { kind: 'loading' };
  return { kind: 'idle' };
}

/** How many matches a group holds beyond the ones shown; never negative. */
export function moreCount(group: { items: unknown[]; total: number }): number {
  return Math.max(0, group.total - group.items.length);
}
