import { describe, expect, it } from 'vite-plus/test';
import abbaFixture from '../../fixtures/kodi/artist-abba.json';
import albumsFixture from '../../fixtures/kodi/albums.json';
import artistsFixture from '../../fixtures/kodi/artists.json';
import genresFixture from '../../fixtures/kodi/genres.json';
import songsFixture from '../../fixtures/kodi/songs-zwei-seiten.json';
import type { KodiAlbum, KodiArtist, KodiGenre, KodiSong } from '../../../src/lib/kodi/api/types';
import { appearsOn } from '../../../src/lib/library/artist-detail';
import {
  mapAlbumDetail,
  mapAlbumSummary,
  mapArtistDetail,
  mapArtistSummary,
  mapGenre,
} from '../../../src/lib/library/mappers';

const albums = albumsFixture.albums as unknown as KodiAlbum[];
const songs = songsFixture.songs as unknown as KodiSong[];

describe('mappers against recorded Kodi 21 responses', () => {
  it('maps every album with a title and k: id', () => {
    const mapped = albums.map(mapAlbumSummary);
    expect(mapped.length).toBeGreaterThanOrEqual(9);
    for (const album of mapped) {
      expect(album.title).not.toBe('');
      expect(album.id).toMatch(/^k:\d+$/);
    }
  });

  it('flags the properly tagged compilation', () => {
    const kuschelrock = albums.find((a) => a.title === 'Kuschelrock 5');
    expect(kuschelrock?.compilation).toBe(true);
    expect(kuschelrock?.displayartist).toBe('Various Artists');
  });

  it('has no artwork for "Ohne Cover"', () => {
    const raw = albums.find((a) => a.title === 'Ohne Cover')!;
    expect(mapAlbumSummary(raw).artwork).toBeUndefined();
  });

  it('maps the multi-disc album in disc/track order', () => {
    const raw = albums.find((a) => a.title === 'Zwei Seiten')!;
    const detail = mapAlbumDetail(raw, songs);
    expect(detail.discCount).toBe(2);
    expect(detail.tracks.map((t) => t.title)).toEqual([
      'Erster Titel',
      'Zweiter Titel',
      'Dritter Titel',
      'Vierter Titel',
      'Fünfter Titel',
    ]);
  });
});

describe('artist and genre mappers against recorded Kodi 21 responses', () => {
  it('lists song artists from samplers, not only album artists', () => {
    const names = (artistsFixture.artists as unknown as KodiArtist[])
      .map(mapArtistSummary)
      .map((a) => a.name);
    expect(names).toContain("Sinéad O'Connor");
    expect(names).toContain('Eagles');
  });

  it('splits ABBA into own albums and sampler songs', () => {
    const detail = mapArtistDetail(
      abbaFixture.artist as unknown as KodiArtist,
      abbaFixture.albums.albums as unknown as KodiAlbum[],
      abbaFixture.songs.songs as unknown as KodiSong[],
    );
    const own = detail.albums.map((a) => a.title);
    expect(own).toContain('Arrival');
    expect(own).not.toContain('Kuschelrock 5');
    expect(appearsOn(detail).map((t) => `${t.albumTitle}: ${t.title}`)).toContain(
      'Kuschelrock 5: Fernando',
    );
  });

  it('maps the sample genres', () => {
    const names = (genresFixture.genres as unknown as KodiGenre[]).map(mapGenre).map((g) => g.name);
    expect(names).toEqual(expect.arrayContaining(['Liedermacher', 'Pop', 'Punk', 'Rock']));
  });
});
