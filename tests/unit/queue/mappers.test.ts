import { describe, expect, it } from 'vitest';
import { mapQueueItems } from '../../../src/lib/queue/mappers';

describe('mapQueueItems', () => {
  it("links no album for a song without an album tag (Kodi's hidden single album)", () => {
    const [item] = mapQueueItems([
      { id: 29, type: 'song', label: 'Einzelstück', title: 'Einzelstück', album: '', albumid: 10 },
    ]);
    expect(item!.albumId).toBeNull();
  });

  it('maps playlist items with their playlist index', () => {
    expect(
      mapQueueItems([
        {
          id: 42,
          type: 'song',
          label: 'Dancing Queen',
          title: 'Dancing Queen',
          displayartist: 'ABBA',
          album: 'Arrival',
          albumid: 7,
          duration: 230,
          thumbnail: 'image://cover/',
        },
        { type: 'unknown', label: 'stream.mp3', artist: ['A', 'B'] },
      ]),
    ).toEqual([
      {
        key: 'k:42#0',
        index: 0,
        trackId: 'k:42',
        title: 'Dancing Queen',
        artist: 'ABBA',
        artists: [],
        album: 'Arrival',
        albumId: 'k:7',
        artwork: 'image://cover/',
        duration: 230,
      },
      {
        key: 'unknown:stream.mp3#0',
        index: 1,
        trackId: null,
        title: 'stream.mp3',
        artist: 'A, B',
        artists: [],
        album: '',
        albumId: null,
        artwork: undefined,
        duration: 0,
      },
    ]);
  });

  it('links the song artists', () => {
    const [item] = mapQueueItems([
      {
        id: 1,
        type: 'song',
        label: 'Waterloo',
        displayartist: 'ABBA',
        artist: ['ABBA'],
        artistid: [4],
      },
    ]);
    expect(item!.artists).toEqual([{ id: 'k:4', name: 'ABBA' }]);
  });

  it('gives duplicates distinct keys', () => {
    const song = { id: 5, type: 'song', label: 'X' };
    expect(mapQueueItems([song, song, song]).map((item) => item.key)).toEqual([
      'k:5#0',
      'k:5#1',
      'k:5#2',
    ]);
  });
});
