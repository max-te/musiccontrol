import { describe, expect, it } from 'vitest';
import { SearchIndex } from '../../../src/lib/mirror/search-index';
import { mirrorAlbum, mirrorSong } from '../../helpers/mirror-records';

// A wall-clock budget, so this file runs alone after the parallel tests (see vite.config.ts).
describe('SearchIndex', () => {
  it('answers a 20,000-song library quickly', () => {
    const words =
      'love night heart time dance song baby fire rain sun moon blue river road home'.split(' ');
    let seed = 1;
    const pick = () => words[(seed = (seed * 16807) % 2147483647) % words.length]!;
    const albums = Array.from({ length: 1500 }, (_, i) =>
      mirrorAlbum(i + 1, `Album ${i} ${pick()}`, { artist: `Artist ${i % 3000}` }),
    );
    const songs = Array.from({ length: 20_000 }, (_, i) =>
      mirrorSong(i + 1, `${pick()} ${pick()} ${pick()}`, {
        album: albums[i % albums.length]!,
        artist: `Artist ${i % 3000} ${pick()}`,
      }),
    );
    const big = new SearchIndex({ artists: [], albums, songs });
    big.search('warm up');
    for (const query of ['lo', 'love', 'love nigth', 'night love', 'artist 12', 'dnace river']) {
      const started = performance.now();
      big.search(query);
      expect(performance.now() - started).toBeLessThan(50);
    }
  });
});
