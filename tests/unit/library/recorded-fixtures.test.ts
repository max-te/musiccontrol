import { describe, expect, it } from 'vitest';
import albumsFixture from '../../fixtures/kodi/albums.json';
import songsFixture from '../../fixtures/kodi/songs-zwei-seiten.json';
import type { KodiAlbum, KodiSong } from '../../../src/lib/kodi/api/types';
import { mapAlbumDetail, mapAlbumSummary } from '../../../src/lib/library/mappers';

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
