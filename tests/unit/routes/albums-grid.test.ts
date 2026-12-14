import { beforeEach, describe, expect, it } from 'vite-plus/test';
import { kodiAlbumId } from '../../../src/lib/library/ids';
import { sortKey } from '../../../src/lib/library/sort';
import type { AlbumSummary } from '../../../src/lib/library/types';
import {
  letterAnchors,
  loadSort,
  saveSort,
  sortAlbums,
  SORT_STORAGE_KEY,
  tileDomId,
} from '../../../src/routes/albums-grid';

function album(id: number, title: string, artist: string, year?: number): AlbumSummary {
  return {
    id: kodiAlbumId(id),
    title,
    displayArtist: artist,
    year,
    sortTitle: sortKey(title),
    sortArtist: sortKey(artist),
  };
}

const albums = [
  album(1, 'Zwei Seiten', 'Testband'),
  album(2, 'Abbey Road', 'The Beatles'),
  album(3, '20 Jahre Bravo Hits', 'Various Artists'),
  album(4, 'Über den Wolken', 'Reinhard Mey'),
  album(5, 'Arrival', 'ABBA', 1976),
  album(6, 'Voulez-Vous', 'ABBA', 1979),
];

describe('sortAlbums', () => {
  it('sorts by title key (digits first, umlauts folded)', () => {
    expect(sortAlbums(albums, 'title').map((a) => a.title)).toEqual([
      '20 Jahre Bravo Hits',
      'Abbey Road',
      'Arrival',
      'Über den Wolken',
      'Voulez-Vous',
      'Zwei Seiten',
    ]);
  });

  it('sorts by artist (articles ignored), then year, then title', () => {
    expect(sortAlbums(albums, 'artist').map((a) => a.title)).toEqual([
      'Arrival',
      'Voulez-Vous',
      'Abbey Road',
      'Über den Wolken',
      'Zwei Seiten',
      '20 Jahre Bravo Hits',
    ]);
  });

  it('does not mutate the input', () => {
    const copy = [...albums];
    sortAlbums(albums, 'title');
    expect(albums).toEqual(copy);
  });
});

describe('letterAnchors', () => {
  it('maps each letter to the first album of its group, in display order', () => {
    const sorted = sortAlbums(albums, 'title');
    expect([...letterAnchors(sorted, 'title').entries()]).toEqual([
      ['#', 'k:3'],
      ['A', 'k:2'],
      ['U', 'k:4'],
      ['V', 'k:6'],
      ['Z', 'k:1'],
    ]);
  });

  it('uses artist keys when sorted by artist', () => {
    const sorted = sortAlbums(albums, 'artist');
    expect([...letterAnchors(sorted, 'artist').keys()]).toEqual(['A', 'B', 'R', 'T', 'V']);
  });
});

describe('sort persistence', () => {
  beforeEach(() => localStorage.clear());

  it('defaults to title and round-trips', () => {
    expect(loadSort(localStorage)).toBe('title');
    saveSort(localStorage, 'artist');
    expect(loadSort(localStorage)).toBe('artist');
    localStorage.setItem(SORT_STORAGE_KEY, 'bogus');
    expect(loadSort(localStorage)).toBe('title');
  });
});

describe('tileDomId', () => {
  it('produces a valid, stable DOM id', () => {
    expect(tileDomId(kodiAlbumId(12))).toBe('album-k-12');
  });
});

describe('sort persistence with unavailable storage', () => {
  const throwingStorage = {
    getItem() {
      throw new DOMException('blocked', 'SecurityError');
    },
    setItem() {
      throw new DOMException('blocked', 'SecurityError');
    },
  } as unknown as Storage;

  it('loadSort falls back to title when reading storage throws', () => {
    expect(loadSort(throwingStorage)).toBe('title');
  });

  it('saveSort does not throw when writing storage throws', () => {
    expect(() => saveSort(throwingStorage, 'artist')).not.toThrow();
  });
});
