import { describe, expect, it } from 'vite-plus/test';
import { appearsOn, artistPlayOrder } from '../../../src/lib/library/artist-detail';
import type { AlbumSummary, ArtistDetail, Track } from '../../../src/lib/library/types';

const track = (
  id: string,
  albumId: string,
  albumTitle: string,
  disc: number,
  trackNumber: number,
): Track => ({ id, albumId, albumTitle, disc, trackNumber, title: id, displayArtist: '' }) as Track;

describe('artistPlayOrder', () => {
  it('orders by album (ignoring articles), then disc, then track number', () => {
    const tracks = [
      track('k:1', 'k:20', 'Zwei Seiten', 2, 1),
      track('k:2', 'k:21', 'The Arrival', 1, 2),
      track('k:3', 'k:20', 'Zwei Seiten', 1, 3),
      track('k:4', 'k:21', 'The Arrival', 1, 1),
    ];
    expect(artistPlayOrder(tracks).map((t) => t.id)).toEqual(['k:4', 'k:2', 'k:3', 'k:1']);
  });

  it('keeps two albums with the same title apart', () => {
    const tracks = [
      track('k:1', 'k:31', 'Best Of', 1, 1),
      track('k:2', 'k:30', 'Best Of', 1, 1),
      track('k:3', 'k:31', 'Best Of', 1, 2),
    ];
    expect(artistPlayOrder(tracks).map((t) => t.id)).toEqual(['k:2', 'k:1', 'k:3']);
  });
});

describe('appearsOn', () => {
  it('returns the tracks whose album is not one of the artist’s own albums', () => {
    const detail = {
      albums: [{ id: 'k:20' }] as AlbumSummary[],
      tracks: [track('k:1', 'k:20', 'Own', 1, 1), track('k:2', 'k:99', 'Sampler', 1, 4)],
    } as ArtistDetail;
    expect(appearsOn(detail).map((t) => t.id)).toEqual(['k:2']);
  });
});
