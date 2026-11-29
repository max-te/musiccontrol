import { describe, expect, it } from 'vitest';
import {
  kodiAlbumId,
  kodiNumericId,
  kodiTrackId,
  parseAlbumId,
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
