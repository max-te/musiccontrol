import { describe, expect, it } from 'vite-plus/test';
import {
  kodiAlbumId,
  kodiArtistId,
  kodiGenreId,
  kodiNumericId,
  kodiTrackId,
  parseAlbumId,
  parseArtistId,
  parseGenreId,
} from '../../../src/lib/library/ids';

describe('ids', () => {
  it('encodes Kodi ids with the k: prefix', () => {
    expect(kodiAlbumId(12)).toBe('k:12');
    expect(kodiTrackId(7)).toBe('k:7');
  });

  it('extracts the Kodi number from k: ids only', () => {
    expect(kodiNumericId(kodiAlbumId(12))).toBe(12);
    expect(kodiNumericId('c:abc' as ReturnType<typeof kodiAlbumId>)).toBeNull();
  });

  it('parses album ids from route segments', () => {
    expect(parseAlbumId('k:5')).toBe('k:5');
    expect(parseAlbumId('k:')).toBeNull();
    expect(parseAlbumId('5')).toBeNull();
    expect(parseAlbumId('k:5x')).toBeNull();
  });
});

describe('artist and genre ids', () => {
  it('encodes and parses Kodi artist and genre ids', () => {
    expect(kodiArtistId(5)).toBe('k:5');
    expect(kodiGenreId(2)).toBe('k:2');
    expect(parseArtistId('k:5')).toBe('k:5');
    expect(parseGenreId('k:2')).toBe('k:2');
    expect(parseArtistId('x')).toBeNull();
    expect(parseGenreId('k:')).toBeNull();
    expect(kodiNumericId(kodiArtistId(5))).toBe(5);
    expect(kodiNumericId(kodiGenreId(2))).toBe(2);
  });
});
