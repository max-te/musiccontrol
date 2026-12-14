import { describe, expect, it } from 'vite-plus/test';
import {
  compareKeys,
  firstByLetter,
  foldText,
  indexLetter,
  sortKey,
} from '../../../src/lib/library/sort';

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

describe('firstByLetter', () => {
  it('maps each index letter to the first item under it', () => {
    const items = [
      { id: 1, key: 'abba' },
      { id: 2, key: 'arzte' },
      { id: 3, key: '20 jahre' },
      { id: 4, key: 'beatles' },
    ];
    const anchors = firstByLetter(
      items,
      (item) => item.key,
      (item) => item.id,
    );
    expect([...anchors]).toEqual([
      ['A', 1],
      ['#', 3],
      ['B', 4],
    ]);
  });
});

describe('foldText', () => {
  it('lower-cases and removes accents', () => {
    expect(foldText('Hakštok Björk Sinéad')).toBe('hakstok bjork sinead');
  });

  it('spells out letters that have no combining accent', () => {
    expect(foldText('Straße Ærø Œuvre Łódź Đorđe')).toBe('strasse aero oeuvre lodz dorde');
  });

  it('keeps spacing and punctuation', () => {
    expect(foldText(' Money, Money ')).toBe(' money, money ');
  });
});
