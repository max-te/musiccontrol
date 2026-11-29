import { describe, expect, it } from 'vitest';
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
});
