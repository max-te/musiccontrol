import { describe, expect, it } from 'vitest';
import { compareKeys, indexLetter, sortKey } from '../../../src/lib/library/sort';

describe('sortKey', () => {
  it('lowercases, folds diacritics and ß', () => {
    expect(sortKey('Über den Wolken')).toBe('uber den wolken');
    expect(sortKey('Straße')).toBe('strasse');
    expect(sortKey("Sinéad O'Connor")).toBe("sinead o'connor");
  });

  it('strips one leading article (en + de)', () => {
    expect(sortKey('The Beatles')).toBe('beatles');
    expect(sortKey('Die Ärzte')).toBe('arzte');
    expect(sortKey('Der Plan')).toBe('plan');
    expect(sortKey('Das Boot')).toBe('boot');
    expect(sortKey('Theater')).toBe('theater');
    expect(sortKey('The')).toBe('the');
  });
});

describe('indexLetter', () => {
  it('returns A–Z or # for anything else', () => {
    expect(indexLetter('abba')).toBe('A');
    expect(indexLetter('20 jahre')).toBe('#');
    expect(indexLetter('')).toBe('#');
    expect(indexLetter('(what')).toBe('#');
  });
});

describe('compareKeys', () => {
  it('orders digits before letters', () => {
    expect(['beatles', '20 jahre', 'abba'].sort(compareKeys)).toEqual([
      '20 jahre',
      'abba',
      'beatles',
    ]);
  });
});
