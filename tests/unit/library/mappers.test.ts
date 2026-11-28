import { describe, expect, it } from 'vitest';
import type { KodiAlbum, KodiSong } from '../../../src/lib/kodi/api/types';
import { mapAlbumDetail, mapAlbumSummary, mapTrack } from '../../../src/lib/library/mappers';

const album: KodiAlbum = {
  albumid: 8,
  label: 'Zwei Seiten',
  title: 'Zwei Seiten',
  displayartist: 'Testband',
  year: 2001,
  thumbnail: 'image://music@x/',
  compilation: false,
};

function song(
  id: number,
  title: string,
  disc: number,
  track: number,
  extra: Partial<KodiSong> = {},
): KodiSong {
  return {
    songid: id,
    label: title,
    title,
    displayartist: 'Testband',
    albumid: 8,
    album: 'Zwei Seiten',
    track,
    disc,
    duration: 60,
    thumbnail: 'image://music@x/',
    ...extra,
  };
}

describe('mappers', () => {
  it('maps an album summary with sort keys and opaque ids', () => {
    expect(mapAlbumSummary(album)).toEqual({
      id: 'k:8',
      title: 'Zwei Seiten',
      displayArtist: 'Testband',
      year: 2001,
      artwork: 'image://music@x/',
      sortTitle: 'zwei seiten',
      sortArtist: 'testband',
    });
  });

  it('treats year 0 and empty thumbnail as missing, falls back to label', () => {
    const summary = mapAlbumSummary({
      ...album,
      year: 0,
      thumbnail: '',
      title: '',
      label: 'Fallback',
    });
    expect(summary.year).toBeUndefined();
    expect(summary.artwork).toBeUndefined();
    expect(summary.title).toBe('Fallback');
  });

  it('maps a track, defaulting disc 0 to 1', () => {
    expect(mapTrack(song(3, 'Dritter Titel', 0, 3))).toEqual({
      id: 'k:3',
      title: 'Dritter Titel',
      displayArtist: 'Testband',
      albumId: 'k:8',
      disc: 1,
      trackNumber: 3,
      duration: 60,
      artwork: 'image://music@x/',
    });
  });

  it('orders tracks by disc then track number and computes totals', () => {
    const detail = mapAlbumDetail(album, [
      song(4, 'Vierter Titel', 2, 1),
      song(2, 'Zweiter Titel', 1, 2),
      song(1, 'Erster Titel', 1, 1),
    ]);
    expect(detail.tracks.map((t) => t.title)).toEqual([
      'Erster Titel',
      'Zweiter Titel',
      'Vierter Titel',
    ]);
    expect(detail.discCount).toBe(2);
    expect(detail.totalDuration).toBe(180);
    expect(detail.isCompilation).toBe(false);
  });

  it('reports discCount 1 for an album without songs', () => {
    expect(mapAlbumDetail(album, []).discCount).toBe(1);
  });
});
