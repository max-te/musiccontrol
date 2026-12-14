import { describe, expect, it } from 'vite-plus/test';
import type { SearchResults } from '../../../src/lib/library/types';
import { moreCount, searchView } from '../../../src/routes/search-view';

const group = (n: number, total = n) => ({ items: Array.from({ length: n }, (_, i) => i), total });
const results = (a: number, b: number, c: number) =>
  ({ artists: group(a), albums: group(b), tracks: group(c) }) as unknown as SearchResults;

const base = { query: 'abba', results: null, resultsQuery: '', error: null, loading: false };

describe('searchView', () => {
  it.each(['', 'a', ' a ', '  '])('shows genres for %j', (query) => {
    expect(searchView({ ...base, query })).toEqual({ kind: 'genres' });
  });

  it('genres beat an error', () => {
    expect(searchView({ ...base, query: 'a', error: new Error('x') })).toEqual({ kind: 'genres' });
  });

  it('error beats results', () => {
    expect(searchView({ ...base, results: results(1, 0, 0), error: new Error('x') })).toEqual({
      kind: 'error',
    });
  });

  it('empty uses resultsQuery, not the current query', () => {
    expect(
      searchView({ ...base, query: 'abbaa', results: results(0, 0, 0), resultsQuery: 'abba' }),
    ).toEqual({ kind: 'empty', query: 'abba' });
  });

  it('shows results', () => {
    expect(searchView({ ...base, results: results(0, 0, 1), resultsQuery: 'abba' })).toEqual({
      kind: 'results',
    });
  });

  it('results beat loading', () => {
    expect(searchView({ ...base, results: results(1, 0, 0), loading: true })).toEqual({
      kind: 'results',
    });
  });

  it('loading without results', () => {
    expect(searchView({ ...base, loading: true })).toEqual({ kind: 'loading' });
  });

  it('idle otherwise', () => {
    expect(searchView(base)).toEqual({ kind: 'idle' });
  });
});

describe('moreCount', () => {
  it('is positive for a truncated group', () => {
    expect(moreCount(group(5, 12))).toBe(7);
  });
  it('is 0 for an exact group', () => {
    expect(moreCount(group(5, 5))).toBe(0);
  });
  it('never goes negative', () => {
    expect(moreCount(group(5, 3))).toBe(0);
  });
});
