import { describe, expect, it } from 'vitest';
import { SearchIndex } from '../../../src/lib/mirror/search-index';
import type { MirrorSong } from '../../../src/lib/mirror/types';
import { mirrorAlbum, mirrorSong, sampleRecords } from '../../helpers/mirror-records';

const index = new SearchIndex(sampleRecords());
const titles = (items: { title: string }[]) => items.map((item) => item.title);

describe('SearchIndex', () => {
  it('forgives one typo in a longer word', () => {
    expect(index.search('beatels').artists.items.map((a) => a.name)).toEqual(['The Beatles']);
    expect(titles(index.search('fernado').tracks.items)).toEqual(['Fernando']);
  });

  it('ignores accents and case, and folds ß', () => {
    expect(titles(index.search('HAKSTOK').tracks.items)).toEqual(['Hakštok']);
    expect(titles(index.search('strasse').tracks.items)).toEqual(['Straße']);
  });

  it('matches the words of a name in any order', () => {
    expect(titles(index.search('come together').tracks.items)).toEqual(['Come Together']);
    expect(titles(index.search('together come').tracks.items)).toEqual(['Come Together']);
    expect(titles(index.search('road abbey').albums.items)).toEqual(['Abbey Road']);
  });

  it('matches only the name, not the artist or album', () => {
    const result = index.search('abba');
    expect(result.artists.items.map((a) => a.name)).toEqual(['ABBA']);
    expect(titles(result.albums.items)).not.toContain('Arrival');
    expect(titles(result.tracks.items)).not.toContain('Waterloo');
    expect(index.search('waterloo abba').tracks.total).toBe(0);
    expect(index.search('kuschelrock').tracks.total).toBe(0);
  });

  it('does not allow typos in short words', () => {
    expect(index.search('aba').artists.total).toBe(0);
  });

  it('still requires every word of a long query, without ranking', () => {
    expect(titles(index.search('wind of change o').tracks.items)).toEqual(['Wind of Change']);
    expect(index.search('wind of change beatles').tracks.total).toBe(0);
  });

  it('caps each group and reports the total', () => {
    const result = index.search('money', 1);
    expect(result.tracks.items).toHaveLength(1);
    expect(result.tracks.total).toBe(1);
    const many = index.search('in', 1);
    expect(many.tracks.items).toHaveLength(1);
    expect(many.tracks.total).toBe(3);
  });

  it('finds nothing for a query without letters or digits', () => {
    const result = index.search('!!');
    expect([result.artists.total, result.albums.total, result.tracks.total]).toEqual([0, 0, 0]);
  });

  it('lists unranked matches alphabetically', () => {
    const album = mirrorAlbum(1, 'Love');
    const songs: MirrorSong[] = [
      'Zebra love',
      'Alpha love',
      'Mango love',
      'Beta love',
      'Kilo love',
    ].map((title, i) => mirrorSong(100 + i, title, { album }));
    const many = new SearchIndex({ artists: [], albums: [], songs });
    // Five terms exceed RANKED_TERMS, so uFuzzy only filters.
    const result = many.search('love o e a l');
    expect(titles(result.tracks.items)).toEqual([...titles(result.tracks.items)].sort());
  });
});
