import { describe, expect, it } from 'vite-plus/test';
import type { KodiAlbum, KodiArtist, KodiSong } from '../../../src/lib/kodi/api/types';
import {
  mapAlbumDetail,
  mapAlbumSummary,
  mapArtistDetail,
  mapArtistRefs,
  mapArtistSummary,
  mapGenre,
  mapTrack,
} from '../../../src/lib/library/mappers';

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
      albumTitle: 'Zwei Seiten',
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

  it('pairs album artist ids with their names', () => {
    const detail = mapAlbumDetail(
      { ...album, artistid: [3, 4], artist: ['Testband', 'Gastband'] },
      [],
    );
    expect(detail.albumArtists).toEqual([
      { id: 'k:3', name: 'Testband' },
      { id: 'k:4', name: 'Gastband' },
    ]);
  });

  it('drops an artist id without a name', () => {
    expect(mapArtistRefs([3, 4], ['Testband'])).toEqual([{ id: 'k:3', name: 'Testband' }]);
    expect(mapArtistRefs(undefined, undefined)).toEqual([]);
  });

  it('reports discCount 1 for an album without songs', () => {
    expect(mapAlbumDetail(album, []).discCount).toBe(1);
  });

  describe('artist and genre mappers', () => {
    const kodiArtist: KodiArtist = {
      artistid: 5,
      artist: 'Die Ärzte',
      label: 'Die Ärzte',
      thumbnail: '',
    };
    const artistAlbum = (albumid: number, title: string, artistid: number[]): KodiAlbum => ({
      albumid,
      label: title,
      title,
      displayartist: '',
      year: 0,
      thumbnail: '',
      compilation: false,
      artistid,
    });
    const artistSong = (
      songid: number,
      albumid: number,
      album: string,
      track: number,
    ): KodiSong => ({
      songid,
      label: `Song ${songid}`,
      title: `Song ${songid}`,
      displayartist: 'Die Ärzte',
      albumid,
      album,
      track,
      disc: 1,
      duration: 100,
      thumbnail: '',
    });

    it('maps an artist with an article-free sort name and no empty artwork', () => {
      expect(mapArtistSummary(kodiArtist)).toEqual({
        id: 'k:5',
        name: 'Die Ärzte',
        sortName: 'arzte',
        artwork: undefined,
      });
    });

    it('falls back to the label when the artist name is empty', () => {
      expect(mapArtistSummary({ ...kodiArtist, artist: '' }).name).toBe('Die Ärzte');
    });

    it('maps a genre', () => {
      expect(mapGenre({ genreid: 2, label: 'Rock', title: 'Rock' })).toEqual({
        id: 'k:2',
        name: 'Rock',
      });
    });

    it('keeps only albums the artist is album artist of, tracks in play order', () => {
      const detail = mapArtistDetail(
        kodiArtist,
        [artistAlbum(3, 'Zwei', [5]), artistAlbum(4, 'Sampler', [9])],
        [
          artistSong(11, 4, 'Sampler', 1),
          artistSong(10, 3, 'Zwei', 2),
          artistSong(12, 3, 'Zwei', 1),
        ],
      );
      expect(detail.artist.id).toBe('k:5');
      expect(detail.albums.map((a) => a.id)).toEqual(['k:3']);
      expect(detail.tracks.map((t) => t.id)).toEqual(['k:11', 'k:12', 'k:10']);
    });
  });
});
