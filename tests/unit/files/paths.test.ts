import { describe, expect, it } from 'vitest';
import {
  basename,
  breadcrumbsFor,
  deriveLibraryRoots,
  directoryOf,
  displayName,
  isArchiveRoot,
  isInsideMusicSource,
  isPlaylistFile,
  parentFolder,
  sameFolderPath,
} from '../../../src/lib/files/paths';
import type { MusicSource } from '../../../src/lib/files/types';

const sources: MusicSource[] = [
  { path: 'smb://nas/music/', label: 'NAS Music' },
  { path: 'smb://nas/music/hi-res/', label: 'Hi-Res' },
  { path: '/var/music/', label: 'Local' },
  { path: 'C:\\Music\\', label: 'Windows' },
];

describe('basename', () => {
  it.each([
    ['/music/Artist/01 track.flac', '01 track.flac'],
    ['/music/Artist/', 'Artist'],
    ['C:\\Music\\Album\\02.mp3', '02.mp3'],
    ['C:\\Music\\Album\\', 'Album'],
    ['smb://nas/music/Rock/', 'Rock'],
    ['smb://nas/music/loose.mp3', 'loose.mp3'],
    ['/', '/'],
    ['bare.mp3', 'bare.mp3'],
  ])('%s -> %s', (input, expected) => {
    expect(basename(input)).toBe(expected);
  });
});

describe('directoryOf', () => {
  it.each([
    ['/music/Artist/01.flac', '/music/Artist/'],
    ['C:\\Music\\02.mp3', 'C:\\Music\\'],
    ['smb://nas/music/loose.mp3', 'smb://nas/music/'],
    ['/loose.mp3', '/'],
    ['smb://server/', null],
    ['bare.mp3', null],
    ['', null],
  ])('%s -> %s', (input, expected) => {
    expect(directoryOf(input)).toBe(expected);
  });
});

describe('sameFolderPath', () => {
  it('treats trailing slash differences as equal', () => {
    expect(sameFolderPath('smb://nas/music', 'smb://nas/music/')).toBe(true);
    expect(sameFolderPath('/music/Rock/', '/music/Rock')).toBe(true);
    expect(sameFolderPath('C:\\Music\\', 'C:\\Music')).toBe(true);
    expect(sameFolderPath('/', '/')).toBe(true);
    expect(sameFolderPath('/', '')).toBe(false);
    expect(sameFolderPath('/', '\\')).toBe(false);
    expect(sameFolderPath('/music/Rock/', '/music/Jazz/')).toBe(false);
  });
});

describe('isPlaylistFile', () => {
  it.each([
    ['/music/mix.m3u', true],
    ['/music/mix.M3U8', true],
    ['/music/mix.pls', true],
    ['/music/smart.xsp', true],
    ['/music/disc.cue', true],
    ['/music/01.mp3', false],
    ['/music/01.flac', false],
    ['/music/01.m4a', false],
    ['/music/m3u/', false],
  ])('%s -> %s', (input, expected) => {
    expect(isPlaylistFile(input)).toBe(expected);
  });
});

describe('isArchiveRoot', () => {
  it.each([
    ['zip://http%3a%2f%2felec%2fmusic%2fost.zip/', true],
    ['rar://%2fmusic%2fost.rar/', true],
    ['zip://http%3a%2f%2felec%2fmusic%2fost.zip/Disc 1/', false],
    ['/music/Arrival/', false],
  ])('%s -> %s', (input, expected) => {
    expect(isArchiveRoot(input)).toBe(expected);
  });
});

describe('isInsideMusicSource', () => {
  it('returns true for paths inside a configured source and false outside or with empty sources', () => {
    expect(isInsideMusicSource('/var/music/Rock/01.flac', sources)).toBe(true);
    expect(isInsideMusicSource('smb://nas/music/hi-res/01.flac', sources)).toBe(true);
    expect(isInsideMusicSource('/var/music2/Rock/01.flac', sources)).toBe(false);
    expect(isInsideMusicSource('/other/dir/01.flac', sources)).toBe(false);
    expect(isInsideMusicSource('/var/music/Rock/01.flac', [])).toBe(false);
  });

  it('checks the decoded archive path against music sources', () => {
    const httpSources: MusicSource[] = [{ path: 'http://elec/music/', label: 'Music Library' }];
    expect(
      isInsideMusicSource(
        'zip://http%3a%2f%2felec%2fmusic%2fUnsorted%2fost.zip/track.mp3',
        httpSources,
      ),
    ).toBe(true);
    expect(
      isInsideMusicSource('zip://http%3a%2f%2felec%2fother%2fost.zip/track.mp3', httpSources),
    ).toBe(false);
  });
});

describe('parentFolder', () => {
  it('returns the parent within a matching source', () => {
    expect(parentFolder('smb://nas/music/Rock/Album/', sources)).toBe('smb://nas/music/Rock/');
    expect(parentFolder('smb://nas/music/Rock/', sources)).toBe('smb://nas/music/');
    expect(parentFolder('C:\\Music\\Rock\\', sources)).toBe('C:\\Music\\');
  });

  it('returns null at a source root regardless of trailing slash', () => {
    expect(parentFolder('smb://nas/music/', sources)).toBeNull();
    expect(parentFolder('smb://nas/music', sources)).toBeNull();
    expect(parentFolder('smb://nas/music/hi-res/', sources)).toBeNull();
  });

  it('returns null for a path outside all known sources', () => {
    expect(parentFolder('/other/folder/sub/', sources)).toBeNull();
  });

  it('handles a POSIX root / music source', () => {
    const rootSources: MusicSource[] = [{ path: '/', label: 'Root' }];
    expect(parentFolder('/music/', rootSources)).toBe('/');
    expect(parentFolder('/', rootSources)).toBeNull();
    expect(breadcrumbsFor('/music/Rock/', rootSources, 'Folders')).toEqual([
      { label: 'Folders', path: null },
      { label: 'Root', path: '/' },
      { label: 'music', path: '/music/' },
      { label: 'Rock', path: '/music/Rock/' },
    ]);
  });

  it('unwraps archive roots and subfolders for parent navigation', () => {
    const httpSources: MusicSource[] = [{ path: 'http://elec/music/', label: 'Music Library' }];
    const zipRoot = 'zip://http%3a%2f%2felec%2fmusic%2fUnsorted%2fblackguards.zip/';
    const zipSub = `${zipRoot}Blackguards Original Soundtrack/`;
    expect(parentFolder(zipSub, httpSources)).toBe(zipRoot);
    expect(parentFolder(zipRoot, httpSources)).toBe('http://elec/music/Unsorted/');
    expect(parentFolder('zip://%2fvar%2fmusic%2fmix.zip/', sources)).toBe('/var/music/');
  });
});

describe('breadcrumbsFor', () => {
  it('builds breadcrumbs from the longest matching source', () => {
    expect(breadcrumbsFor('smb://nas/music/Rock/Live/', sources, 'Ordner')).toEqual([
      { label: 'Ordner', path: null },
      { label: 'NAS Music', path: 'smb://nas/music/' },
      { label: 'Rock', path: 'smb://nas/music/Rock/' },
      { label: 'Live', path: 'smb://nas/music/Rock/Live/' },
    ]);
    expect(breadcrumbsFor('smb://nas/music/hi-res/Vinyl/', sources, 'Ordner')).toEqual([
      { label: 'Ordner', path: null },
      { label: 'Hi-Res', path: 'smb://nas/music/hi-res/' },
      { label: 'Vinyl', path: 'smb://nas/music/hi-res/Vinyl/' },
    ]);
  });

  it('preserves Windows separators', () => {
    expect(breadcrumbsFor('C:\\Music\\Jazz\\1959\\', sources, 'Folders')).toEqual([
      { label: 'Folders', path: null },
      { label: 'Windows', path: 'C:\\Music\\' },
      { label: 'Jazz', path: 'C:\\Music\\Jazz\\' },
      { label: '1959', path: 'C:\\Music\\Jazz\\1959\\' },
    ]);
  });

  it('falls back to the raw path when outside all known sources', () => {
    expect(breadcrumbsFor('/other/music/', sources, 'Ordner')).toEqual([
      { label: '/other/music/', path: '/other/music/' },
    ]);
  });

  it('decodes HTTP breadcrumb labels while keeping encoded paths for RPCs', () => {
    const httpSources: MusicSource[] = [{ path: 'http://elec/music/', label: 'Music Library' }];
    expect(
      breadcrumbsFor(
        'http://elec/music/Amanchu%21%20Original%20Soundtrack/',
        httpSources,
        'Ordner',
      ),
    ).toEqual([
      { label: 'Ordner', path: null },
      { label: 'Music Library', path: 'http://elec/music/' },
      {
        label: 'Amanchu! Original Soundtrack',
        path: 'http://elec/music/Amanchu%21%20Original%20Soundtrack/',
      },
    ]);
  });

  it('builds breadcrumbs across archive boundaries', () => {
    const httpSources: MusicSource[] = [{ path: 'http://elec/music/', label: 'Music Library' }];
    const zipRoot = 'zip://http%3a%2f%2felec%2fmusic%2fUnsorted%2fblackguards.zip/';
    const zipSub = `${zipRoot}Blackguards Original Soundtrack/`;
    expect(breadcrumbsFor(zipSub, httpSources, 'Ordner')).toEqual([
      { label: 'Ordner', path: null },
      { label: 'Music Library', path: 'http://elec/music/' },
      { label: 'Unsorted', path: 'http://elec/music/Unsorted/' },
      { label: 'blackguards.zip', path: zipRoot },
      { label: 'Blackguards Original Soundtrack', path: zipSub },
    ]);
  });
});

describe('displayName', () => {
  it.each([
    ['http://elec/music/Ages%20Inspired%20by%20Myst/', 'Ages Inspired by Myst'],
    ['https://elec/music/Amanchu%21%20Original%20Soundtrack/', 'Amanchu! Original Soundtrack'],
    ['http://elec/music/%E7%83%8F%E4%B8%B8/', '烏丸'],
    ['dav://nas/music/01%20Track.flac', '01 Track.flac'],
    ['davs://nas/music/02%20Track.mp3', '02 Track.mp3'],
    ['http://elec/music/100% Rock/', '100% Rock'],
    ['/music/100%20Pure/', '100%20Pure'],
    ['smb://nas/music/My%20Track.mp3', 'My%20Track.mp3'],
    ['zip://http%3a%2f%2felec%2fmusic%2fUnsorted%2fblackguards_ost.zip/', 'blackguards_ost.zip'],
    ['zip://http%3a%2f%2felec%2fmusic%2fUnsorted%2fMy%2520OST.zip/', 'My OST.zip'],
    [
      'zip://http%3a%2f%2felec%2fmusic%2fUnsorted%2fblackguards_ost.zip/Blackguards Original Soundtrack/',
      'Blackguards Original Soundtrack',
    ],
  ])('%s -> %s', (input, expected) => {
    expect(displayName(input)).toBe(expected);
  });

  it('expands multipath:// library roots in isInsideMusicSource', () => {
    const multipath: MusicSource[] = [
      {
        path: 'multipath://%2fmusic%2fa%2f/%2fmusic%2fb%2f/',
        label: 'Combined',
      },
    ];
    expect(isInsideMusicSource('/music/a/01.mp3', multipath)).toBe(true);
    expect(isInsideMusicSource('/music/b/sub/02.mp3', multipath)).toBe(true);
    expect(isInsideMusicSource('/music/c/03.mp3', multipath)).toBe(false);
  });

  it('derives library roots from indexed songs, dropping empty sources and narrowing subfolders', () => {
    const configured: MusicSource[] = [
      { path: 'http://192.168.100.113/music/', label: 'Music Library' },
      { path: 'http://192.168.100.113/media/', label: 'media' },
      { path: 'dav://100.75.177.31/', label: 'media davs' },
    ];
    const songFiles = [
      'http://192.168.100.113/music/Rock/01.mp3',
      'zip://http%3a%2f%2f192.168.100.113%2fmusic%2fAlbum%2520A.zip/01.mp3',
      'http://192.168.100.113/media/Soundtracks/Game1/01.mp3',
      'http://192.168.100.113/media/Soundtracks/Game2/02.mp3',
    ];
    const roots = deriveLibraryRoots(configured, songFiles);
    expect(roots).toEqual([
      { path: 'http://192.168.100.113/music/', label: 'Music Library' },
      { path: 'http://192.168.100.113/media/Soundtracks/', label: 'media' },
    ]);
    expect(
      isInsideMusicSource(
        'dav://100.75.177.31/Audio/weeding/Myst%205%20End%20of%20Ages/01%20Descent.mp3',
        roots,
      ),
    ).toBe(false);
    expect(isInsideMusicSource('http://192.168.100.113/media/Other/01.mp3', roots)).toBe(false);
    expect(isInsideMusicSource('http://192.168.100.113/media/Soundtracks/New/01.mp3', roots)).toBe(
      true,
    );
    expect(isInsideMusicSource('http://192.168.100.113/music/New/01.mp3', roots)).toBe(true);
  });

  it('derives library roots safely on POSIX and Windows root paths', () => {
    expect(deriveLibraryRoots([{ path: '/', label: 'Root' }], ['/a/1.mp3', '/b/2.mp3'])).toEqual([
      { path: '/', label: 'Root' },
    ]);
    expect(
      deriveLibraryRoots([{ path: 'C:\\', label: 'C' }], ['C:\\a\\1.mp3', 'C:\\b\\2.mp3']),
    ).toEqual([{ path: 'C:\\', label: 'C' }]);
  });
});
