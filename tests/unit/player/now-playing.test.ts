import { describe, expect, it } from 'vite-plus/test';
import { mapNowPlaying } from '../../../src/lib/player/now-playing';

describe('mapNowPlaying', () => {
  it('links the album of a song', () => {
    const item = mapNowPlaying({
      id: 1,
      type: 'song',
      label: 'Waterloo',
      album: 'Arrival',
      albumid: 7,
    });
    expect(item.albumId).toBe('k:7');
  });

  it("links no album for a song without an album tag (Kodi's hidden single album)", () => {
    const item = mapNowPlaying({
      id: 29,
      type: 'song',
      label: 'Einzelstück',
      album: '',
      albumid: 10,
    });
    expect(item.albumId).toBeNull();
  });

  it('links the song artists', () => {
    const item = mapNowPlaying({
      id: 1,
      type: 'song',
      label: 'Waterloo',
      displayartist: 'ABBA',
      artist: ['ABBA'],
      artistid: [4],
    });
    expect(item.artists).toEqual([{ id: 'k:4', name: 'ABBA' }]);
  });

  it('links no artist for an item outside the library', () => {
    const item = mapNowPlaying({ type: 'unknown', label: 'Radio Stream', artist: ['Sender'] });
    expect(item.artists).toEqual([]);
  });
});
