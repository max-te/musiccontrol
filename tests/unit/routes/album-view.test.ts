import { describe, expect, it } from 'vite-plus/test';
import { kodiAlbumId, kodiTrackId } from '../../../src/lib/library/ids';
import type { AlbumDetail, Track } from '../../../src/lib/library/types';
import { groupByDisc, randomStartIndex, trackArtistLabel } from '../../../src/routes/album-view';

function track(id: number, disc: number, artist = 'Testband'): Track {
  return {
    id: kodiTrackId(id),
    title: `T${id}`,
    displayArtist: artist,
    albumId: kodiAlbumId(1),
    albumTitle: '',
    disc,
    trackNumber: id,
    duration: 60,
  };
}

const album = { displayArtist: 'Testband' } as AlbumDetail;

describe('groupByDisc', () => {
  it('groups consecutive tracks by disc, preserving order', () => {
    const groups = groupByDisc([track(1, 1), track(2, 1), track(3, 2)]);
    expect(groups.map((g) => [g.disc, g.tracks.map((t) => t.title)])).toEqual([
      [1, ['T1', 'T2']],
      [2, ['T3']],
    ]);
  });

  it('returns no groups for no tracks', () => {
    expect(groupByDisc([])).toEqual([]);
  });
});

describe('trackArtistLabel', () => {
  it('hides the artist when it matches the album artist', () => {
    expect(trackArtistLabel(track(1, 1), album)).toBeUndefined();
  });

  it('shows the artist on compilations', () => {
    const compilation = { displayArtist: 'Various Artists' } as AlbumDetail;
    expect(trackArtistLabel(track(1, 1, 'ABBA'), compilation)).toBe('ABBA');
  });

  it('hides empty artists', () => {
    expect(trackArtistLabel(track(1, 1, ''), album)).toBeUndefined();
  });
});

describe('randomStartIndex', () => {
  it('stays in range', () => {
    expect(randomStartIndex(5, () => 0)).toBe(0);
    expect(randomStartIndex(5, () => 0.999)).toBe(4);
    expect(randomStartIndex(0, () => 0.5)).toBe(0);
  });
});
