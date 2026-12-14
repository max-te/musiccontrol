import { describe, expect, it } from 'vite-plus/test';
import type { ArtistSummary } from '../../../src/lib/library/types';
import { artistDomId, artistLetterAnchors, sortArtists } from '../../../src/routes/artists-list';

const artist = (id: string, sortName: string) =>
  ({ id, name: sortName, sortName }) as ArtistSummary;

describe('artists list', () => {
  it('sorts by sort name with German collation', () => {
    const sorted = sortArtists([
      artist('k:1', 'zz top'),
      artist('k:2', 'arzte'),
      artist('k:3', 'abba'),
    ]);
    expect(sorted.map((a) => a.id)).toEqual(['k:3', 'k:2', 'k:1']);
  });

  it('anchors the first artist per letter', () => {
    const anchors = artistLetterAnchors([
      artist('k:3', 'abba'),
      artist('k:2', 'arzte'),
      artist('k:1', 'zz top'),
    ]);
    expect([...anchors]).toEqual([
      ['A', 'k:3'],
      ['Z', 'k:1'],
    ]);
  });

  it('builds DOM-safe ids', () => {
    expect(artistDomId(artist('k:12', 'x').id)).toBe('artist-k-12');
  });
});
