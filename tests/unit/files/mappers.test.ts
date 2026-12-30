import { describe, expect, it } from 'vitest';
import { toArtworkRef } from '../../../src/lib/artwork/artwork';
import { mapDirectory, mapSources } from '../../../src/lib/files/mappers';
import { kodiAlbumId, kodiArtistId, kodiTrackId } from '../../../src/lib/library/ids';
import type { Track } from '../../../src/lib/library/types';

function makeTrack(overrides: Partial<Track> = {}): Track {
  return {
    id: kodiTrackId(42),
    title: 'Library Title',
    displayArtist: 'Library Artist',
    albumId: kodiAlbumId(7),
    albumTitle: 'Library Album',
    disc: 1,
    trackNumber: 1,
    duration: 210,
    artwork: toArtworkRef('image://cover.jpg/'),
    ...overrides,
  };
}

describe('mapSources', () => {
  it('sorts sources by label using compareKeys', () => {
    expect(
      mapSources([
        { file: '/music/z/', label: 'Zebra' },
        { file: '/music/a/', label: 'alpha' },
      ]),
    ).toEqual([
      { path: '/music/a/', label: 'alpha' },
      { path: '/music/z/', label: 'Zebra' },
    ]);
  });
});

describe('mapDirectory', () => {
  it('separates dirs and files, skips playlist files, and sorts each group', () => {
    const result = mapDirectory(
      '/music/',
      [
        { file: '/music/z.flac', filetype: 'file', label: 'z' },
        { file: '/music/mix.m3u', filetype: 'directory', label: 'mix' },
        { file: '/music/list.M3U8', filetype: 'file', label: 'list' },
        { file: '/music/Beta/', filetype: 'directory', label: 'Beta' },
        { file: '/music/Ohne Album/', filetype: 'directory', label: 'Singles' },
        { file: '/music/alpha/', filetype: 'directory', label: 'alpha' },
        { file: '/music/a.mp3', filetype: 'file', label: 'a' },
      ],
      null,
    );
    expect(result.path).toBe('/music/');
    expect(result.dirs).toEqual([
      { path: '/music/alpha/', name: 'alpha' },
      { path: '/music/Beta/', name: 'Beta' },
      { path: '/music/Ohne Album/', name: 'Ohne Album' },
    ]);
    expect(result.files.map((f) => f.filename)).toEqual(['a.mp3', 'z.flac']);
  });

  it('enriches files from tracksByFile when the mirror has them', () => {
    const track = makeTrack();
    const map = new Map<string, Track>([['/music/01.flac', track]]);
    const result = mapDirectory(
      '/music/',
      [{ file: '/music/01.flac', filetype: 'file', label: '01' }],
      map,
    );
    expect(result.files[0]).toEqual({
      path: '/music/01.flac',
      filename: '01.flac',
      duration: 210,
      artwork: toArtworkRef('image://cover.jpg/'),
      tagTitle: 'Library Title',
      tagArtist: 'Library Artist',
      tagAlbum: 'Library Album',
      track,
      songId: 42,
      albumId: kodiAlbumId(7),
      artists: [],
    });
  });

  it('falls back to Kodi song fields when mirror lacks the file or is absent', () => {
    const result = mapDirectory(
      '/music/',
      [
        {
          file: '/music/02.flac',
          filetype: 'file',
          label: 'Kodi Label',
          type: 'song',
          id: 99,
          title: 'Song Two',
          displayartist: 'Artist Two',
          artist: ['Artist Two'],
          artistid: [5],
          album: 'Album Two',
          albumid: 12,
          duration: 185,
          thumbnail: 'image://thumb.jpg/',
        },
      ],
      null,
    );
    expect(result.files[0]).toEqual({
      path: '/music/02.flac',
      filename: '02.flac',
      duration: 185,
      artwork: toArtworkRef('image://thumb.jpg/'),
      tagTitle: 'Song Two',
      tagArtist: 'Artist Two',
      tagAlbum: 'Album Two',
      track: null,
      songId: 99,
      albumId: kodiAlbumId(12),
      artists: [{ id: kodiArtistId(5), name: 'Artist Two' }],
    });
  });

  it('marks unscanned files with songId null while keeping header tag metadata', () => {
    const result = mapDirectory(
      '/music/',
      [
        {
          file: '/music/untagged.mp3',
          filetype: 'file',
          label: 'untagged.mp3',
          artist: ['Rough Artist'],
          title: 'Demo',
          duration: 90,
        },
      ],
      new Map(),
    );
    expect(result.files[0]).toEqual({
      path: '/music/untagged.mp3',
      filename: 'untagged.mp3',
      duration: 90,
      artwork: undefined,
      tagTitle: 'Demo',
      tagArtist: 'Rough Artist',
      tagAlbum: '',
      track: null,
      songId: null,
      albumId: null,
      artists: [],
    });
  });

  it('decodes HTTP directory and file display names while preserving raw paths', () => {
    const result = mapDirectory(
      'http://elec/music/',
      [
        {
          file: 'http://elec/music/%E7%83%8F%E4%B8%B8/',
          filetype: 'directory',
          label: 'Ignored Tag',
        },
        {
          file: 'http://elec/music/Ages%20Inspired%20by%20Myst/',
          filetype: 'directory',
          label: 'Ages Inspired by Myst',
        },
        {
          file: 'http://elec/music/01%20Space%20Cruise.flac',
          filetype: 'file',
          label: 'Space Cruise',
        },
      ],
      null,
    );
    expect(result.dirs).toEqual([
      {
        path: 'http://elec/music/Ages%20Inspired%20by%20Myst/',
        name: 'Ages Inspired by Myst',
      },
      {
        path: 'http://elec/music/%E7%83%8F%E4%B8%B8/',
        name: '烏丸',
      },
    ]);
    expect(result.files[0]?.path).toBe('http://elec/music/01%20Space%20Cruise.flac');
    expect(result.files[0]?.filename).toBe('01 Space Cruise.flac');
  });

  it('unwraps and sorts zip archive directory entries in their parent listing', () => {
    const result = mapDirectory(
      'http://elec/music/Unsorted/',
      [
        {
          file: 'http://elec/music/Unsorted/Koi%20no%20Uta/',
          filetype: 'directory',
          label: 'Koi no Uta',
        },
        {
          file: 'zip://http%3a%2f%2felec%2fmusic%2fUnsorted%2fblackguards_ost.zip/',
          filetype: 'directory',
          label: 'blackguards_ost.zip',
        },
        {
          file: 'http://elec/music/Unsorted/Hinamatsuri/',
          filetype: 'directory',
          label: 'Hinamatsuri',
        },
      ],
      null,
    );
    expect(result.dirs).toEqual([
      {
        path: 'zip://http%3a%2f%2felec%2fmusic%2fUnsorted%2fblackguards_ost.zip/',
        name: 'blackguards_ost.zip',
      },
      {
        path: 'http://elec/music/Unsorted/Hinamatsuri/',
        name: 'Hinamatsuri',
      },
      {
        path: 'http://elec/music/Unsorted/Koi%20no%20Uta/',
        name: 'Koi no Uta',
      },
    ]);
  });
});
