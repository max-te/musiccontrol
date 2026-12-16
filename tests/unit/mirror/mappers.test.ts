import { describe, expect, it } from 'vite-plus/test';
import type { KodiAlbum } from '../../../src/lib/kodi/api/types';
import { kodiGenreId } from '../../../src/lib/library/ids';
import { mapMirrorAlbum, mapMirrorSong } from '../../../src/lib/mirror/mappers';
import { kodiLinkedSong } from '../../helpers/mirror-records';

describe('mirror mappers', () => {
  it('maps a song with deduplicated artist and genre links', () => {
    const song = mapMirrorSong(kodiLinkedSong(10, 'Fernando', { artistid: [4, 4], genreid: [1] }));
    expect(song.id).toBe('k:10');
    expect(song.albumId).toBe('k:3');
    expect(song.title).toBe('Fernando');
    expect(song.artistIds).toEqual(['k:4']);
    expect(song.genreIds).toEqual(['k:1']);
    expect(song.file).toBe('/music/10.mp3');
  });

  it('maps an album with album artists, compilation flag and the given genres', () => {
    const album: KodiAlbum = {
      albumid: 6,
      label: 'Kuschelrock 5',
      title: 'Kuschelrock 5',
      displayartist: 'Various Artists',
      year: 0,
      thumbnail: '',
      compilation: true,
      artistid: [2, 2],
    };
    const mapped = mapMirrorAlbum(album, [kodiGenreId(1)]);
    expect(mapped.id).toBe('k:6');
    expect(mapped.isCompilation).toBe(true);
    expect(mapped.artistIds).toEqual(['k:2']);
    expect(mapped.genreIds).toEqual(['k:1']);
    expect(mapped.year).toBeUndefined();
  });

  it('treats a missing album artist list as empty', () => {
    const album: KodiAlbum = {
      albumid: 7,
      label: 'Ohne Cover',
      title: 'Ohne Cover',
      displayartist: 'Namenlos',
      year: 2001,
      thumbnail: '',
      compilation: false,
    };
    expect(mapMirrorAlbum(album, []).artistIds).toEqual([]);
  });
});
