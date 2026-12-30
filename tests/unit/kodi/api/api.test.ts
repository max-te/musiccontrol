import { describe, expect, it, vi } from 'vitest';
import { KodiApi, FOLDER_FILE_PROPERTIES, LIBRARY_STAMPS } from '../../../../src/lib/kodi/api/api';
import { fromKodiTime, toKodiTime } from '../../../../src/lib/kodi/api/types';
import { KodiRpcError } from '../../../../src/lib/kodi/rpc/errors';
import { FakeRpc } from '../../../helpers/fake-rpc';

describe('Kodi time conversion', () => {
  it('round-trips seconds', () => {
    expect(toKodiTime(3723.5)).toEqual({ hours: 1, minutes: 2, seconds: 3, milliseconds: 500 });
    expect(fromKodiTime({ hours: 1, minutes: 2, seconds: 3, milliseconds: 500 })).toBe(3723.5);
    expect(toKodiTime(-5)).toEqual({ hours: 0, minutes: 0, seconds: 0, milliseconds: 0 });
  });
});

describe('KodiApi requests', () => {
  const cases: Array<[string, (api: KodiApi) => Promise<unknown>, string, unknown]> = [
    ['playPause', (a) => a.playPause(0), 'Player.PlayPause', { playerid: 0 }],
    ['goTo next', (a) => a.goTo(0, 'next'), 'Player.GoTo', { playerid: 0, to: 'next' }],
    [
      'seek',
      (a) => a.seek(0, 75),
      'Player.Seek',
      { playerid: 0, value: { time: { hours: 0, minutes: 1, seconds: 15, milliseconds: 0 } } },
    ],
    [
      'setShuffle',
      (a) => a.setShuffle(0, true),
      'Player.SetShuffle',
      { playerid: 0, shuffle: true },
    ],
    ['setRepeat', (a) => a.setRepeat(0, 'all'), 'Player.SetRepeat', { playerid: 0, repeat: 'all' }],
    ['playlistClear', (a) => a.playlistClear(), 'Playlist.Clear', { playlistid: 0 }],
    [
      'playlistAddSongs',
      (a) => a.playlistAddSongs([3, 4]),
      'Playlist.Add',
      { playlistid: 0, item: [{ songid: 3 }, { songid: 4 }] },
    ],
    [
      'playlistAddItems',
      (a) => a.playlistAddItems([{ songid: 1 }, { file: '/music/a.mp3' }]),
      'Playlist.Add',
      { playlistid: 0, item: [{ songid: 1 }, { file: '/music/a.mp3' }] },
    ],
    [
      'openPlaylist',
      (a) => a.openPlaylist(2, false),
      'Player.Open',
      // Kodi keeps the previous shuffle state unless told otherwise.
      { item: { playlistid: 0, position: 2 }, options: { shuffled: false } },
    ],
    [
      'openPlaylist shuffled',
      (a) => a.openPlaylist(1, true),
      'Player.Open',
      { item: { playlistid: 0, position: 1 }, options: { shuffled: true } },
    ],
    [
      'setVolume',
      (a) => a.setVolume('increment'),
      'Application.SetVolume',
      { volume: 'increment' },
    ],
    ['setVolume level', (a) => a.setVolume(42), 'Application.SetVolume', { volume: 42 }],
    ['setMute', (a) => a.setMute('toggle'), 'Application.SetMute', { mute: 'toggle' }],
    [
      'executeAction',
      (a) => a.executeAction('volumeup'),
      'Input.ExecuteAction',
      { action: 'volumeup' },
    ],
    [
      'playlistInsert',
      (a) => a.playlistInsert(3, [7, 8]),
      'Playlist.Insert',
      { playlistid: 0, position: 3, item: [{ songid: 7 }, { songid: 8 }] },
    ],
    [
      'playlistInsertItems',
      (a) => a.playlistInsertItems(2, [{ file: '/music/a.mp3' }]),
      'Playlist.Insert',
      { playlistid: 0, position: 2, item: [{ file: '/music/a.mp3' }] },
    ],
    [
      'playlistRemove',
      (a) => a.playlistRemove(4),
      'Playlist.Remove',
      { playlistid: 0, position: 4 },
    ],
    [
      'playlistSwap',
      (a) => a.playlistSwap(2, 3),
      'Playlist.Swap',
      { playlistid: 0, position1: 2, position2: 3 },
    ],
    ['goToIndex', (a) => a.goToIndex(0, 5), 'Player.GoTo', { playerid: 0, to: 5 }],
    ['stop', (a) => a.stop(0), 'Player.Stop', { playerid: 0 }],
    ['startPartyMode', (a) => a.startPartyMode(), 'Player.Open', { item: { partymode: 'music' } }],
    [
      'setPartyMode',
      (a) => a.setPartyMode(0, false),
      'Player.SetPartymode',
      { playerid: 0, partymode: false },
    ],
    [
      'executeAddon',
      (a) => a.executeAddon('webinterface.musiccontrol', ['read', 'r1', 'X']),
      'Addons.ExecuteAddon',
      { addonid: 'webinterface.musiccontrol', params: ['read', 'r1', 'X'] },
    ],
    [
      'getPlaylistFiles',
      (a) => a.getPlaylistFiles(),
      'Files.GetDirectory',
      { directory: 'special://profile/playlists/music/', media: 'music' },
    ],
    ['scan', (a) => a.scanAudioLibrary(), 'AudioLibrary.Scan', { showdialogs: false }],
    ['clean', (a) => a.cleanAudioLibrary(), 'AudioLibrary.Clean', { showdialogs: false }],
  ];

  it.each(cases)('%s', async (_name, invoke, method, params) => {
    const rpc = new FakeRpc().respond(method, 'OK');
    await invoke(new KodiApi(rpc));
    expect(rpc.calls).toEqual([{ method, params }]);
  });
});

describe('KodiApi.getAudioPlayerId', () => {
  it('returns the audio player id when mixed players are active', async () => {
    const rpc = new FakeRpc().respond('Player.GetActivePlayers', [
      { playerid: 1, playertype: 'internal', type: 'video' },
      { playerid: 0, playertype: 'internal', type: 'audio' },
    ]);
    expect(await new KodiApi(rpc).getAudioPlayerId()).toBe(0);
    expect(rpc.calls).toEqual([{ method: 'Player.GetActivePlayers' }]);
  });

  it('returns null when no audio player is active', async () => {
    const empty = new FakeRpc().respond('Player.GetActivePlayers', []);
    expect(await new KodiApi(empty).getAudioPlayerId()).toBeNull();

    const videoOnly = new FakeRpc().respond('Player.GetActivePlayers', [
      { playerid: 1, playertype: 'internal', type: 'video' },
    ]);
    expect(await new KodiApi(videoOnly).getAudioPlayerId()).toBeNull();
  });
});

describe('KodiApi.playlistSize', () => {
  it('reads the size of the music playlist', async () => {
    const rpc = new FakeRpc().respond('Playlist.GetProperties', { size: 7 });
    expect(await new KodiApi(rpc).playlistSize()).toBe(7);
    expect(rpc.calls).toEqual([
      { method: 'Playlist.GetProperties', params: { playlistid: 0, properties: ['size'] } },
    ]);
  });
});

describe('KodiApi responses', () => {
  it('playlistGetItems requests the music playlist with item properties and unwraps items', async () => {
    const rpc = new FakeRpc().respond('Playlist.GetItems', {
      items: [{ id: 1, type: 'song', label: 'A' }],
      limits: { total: 1 },
    });
    await expect(new KodiApi(rpc).playlistGetItems()).resolves.toEqual([
      { id: 1, type: 'song', label: 'A' },
    ]);
    expect(rpc.calls[0]).toEqual({
      method: 'Playlist.GetItems',
      params: {
        playlistid: 0,
        properties: [
          'title',
          'displayartist',
          'artist',
          'artistid',
          'album',
          'albumid',
          'duration',
          'thumbnail',
          'file',
        ],
      },
    });
  });

  it('playlistGetItems returns [] for an empty playlist (Kodi omits the key)', async () => {
    const rpc = new FakeRpc().respond('Playlist.GetItems', { limits: { total: 0 } });
    await expect(new KodiApi(rpc).playlistGetItems()).resolves.toEqual([]);
  });

  it('getPlayerProperties asks for party mode', async () => {
    const rpc = new FakeRpc().respond('Player.GetProperties', {});
    await new KodiApi(rpc).getPlayerProperties(0);
    expect(rpc.calls[0]!.params).toEqual({
      playerid: 0,
      properties: [
        'speed',
        'time',
        'totaltime',
        'position',
        'shuffled',
        'repeat',
        'playlistid',
        'partymode',
      ],
    });
  });

  it('getAlbums requests grid properties sorted by title and unwraps the list', async () => {
    const rpc = new FakeRpc().respond('AudioLibrary.GetAlbums', { albums: [{ albumid: 1 }] });
    await expect(new KodiApi(rpc).getAlbums()).resolves.toEqual([{ albumid: 1 }]);
    expect(rpc.calls[0]!.params).toEqual({
      properties: ['title', 'displayartist', 'year', 'thumbnail', 'compilation', 'artistid'],
      sort: { method: 'title', ignorearticle: true },
    });
  });

  it('getAlbums returns [] for an empty library (Kodi omits the key)', async () => {
    const rpc = new FakeRpc().respond('AudioLibrary.GetAlbums', { limits: { total: 0 } });
    await expect(new KodiApi(rpc).getAlbums()).resolves.toEqual([]);
  });

  it('getAlbumDetails unwraps albumdetails', async () => {
    const rpc = new FakeRpc().respond('AudioLibrary.GetAlbumDetails', {
      albumdetails: { albumid: 7 },
    });
    await expect(new KodiApi(rpc).getAlbumDetails(7)).resolves.toEqual({ albumid: 7 });
    expect(rpc.calls[0]!.params).toMatchObject({ albumid: 7 });
  });

  it('getAlbumSongs filters by album', async () => {
    const rpc = new FakeRpc().respond('AudioLibrary.GetSongs', { songs: [{ songid: 1 }] });
    await expect(new KodiApi(rpc).getAlbumSongs(7)).resolves.toEqual([{ songid: 1 }]);
    expect(rpc.calls[0]!.params).toEqual({
      filter: { albumid: 7 },
      properties: [
        'title',
        'displayartist',
        'albumid',
        'album',
        'track',
        'disc',
        'duration',
        'thumbnail',
      ],
      sort: { method: 'track' },
    });
  });

  it('getSongArtists asks for the song artists and unwraps songdetails', async () => {
    const rpc = new FakeRpc().respond('AudioLibrary.GetSongDetails', {
      songdetails: { artist: ['ABBA'], artistid: [4] },
    });
    await expect(new KodiApi(rpc).getSongArtists(7)).resolves.toEqual({
      artist: ['ABBA'],
      artistid: [4],
    });
    expect(rpc.calls[0]).toEqual({
      method: 'AudioLibrary.GetSongDetails',
      params: { songid: 7, properties: ['artist', 'artistid'] },
    });
  });

  it('getSongFile asks for the song file and returns null when empty', async () => {
    const rpc = new FakeRpc().respond('AudioLibrary.GetSongDetails', {
      songdetails: { file: '/music/a.flac' },
    });
    await expect(new KodiApi(rpc).getSongFile(42)).resolves.toBe('/music/a.flac');
    expect(rpc.calls[0]).toEqual({
      method: 'AudioLibrary.GetSongDetails',
      params: { songid: 42, properties: ['file'] },
    });
    const empty = new FakeRpc().respond('AudioLibrary.GetSongDetails', { songdetails: {} });
    await expect(new KodiApi(empty).getSongFile(42)).resolves.toBeNull();
  });

  it('getPlayerItem unwraps item', async () => {
    const rpc = new FakeRpc().respond('Player.GetItem', {
      item: { id: 1, type: 'song', label: 'x' },
    });
    await expect(new KodiApi(rpc).getPlayerItem(0)).resolves.toEqual({
      id: 1,
      type: 'song',
      label: 'x',
    });
  });

  it('isScanningMusic reads the Library.IsScanningMusic info boolean', async () => {
    const rpc = new FakeRpc().respond('XBMC.GetInfoBooleans', { 'Library.IsScanningMusic': true });
    await expect(new KodiApi(rpc).isScanningMusic()).resolves.toBe(true);
    expect(rpc.calls[0]).toEqual({
      method: 'XBMC.GetInfoBooleans',
      params: { booleans: ['Library.IsScanningMusic'] },
    });
  });

  it('on() subscribes to typed notifications', () => {
    const rpc = new FakeRpc();
    const handler = vi.fn();
    new KodiApi(rpc).on('Application.OnVolumeChanged', handler);
    rpc.emit('Application.OnVolumeChanged', { volume: 50, muted: false });
    expect(handler).toHaveBeenCalledWith({ volume: 50, muted: false }, 'xbmc');
  });
});

const ALBUM_PROPS = ['title', 'displayartist', 'year', 'thumbnail', 'compilation', 'artistid'];
const SONG_PROPS = [
  'title',
  'displayartist',
  'albumid',
  'album',
  'track',
  'disc',
  'duration',
  'thumbnail',
];
const ARTIST_SORT = { method: 'artist', ignorearticle: true };

describe('KodiApi shelves', () => {
  const ALBUM_FIELDS = ['title', 'displayartist', 'year', 'thumbnail', 'compilation', 'artistid'];
  const LIMITS = { start: 0, end: 12 };
  const cases: Array<[string, (api: KodiApi) => Promise<unknown>, string, unknown]> = [
    [
      'getRecentlyPlayedAlbums',
      (a) => a.getRecentlyPlayedAlbums(12),
      'AudioLibrary.GetRecentlyPlayedAlbums',
      { properties: [...ALBUM_FIELDS, 'lastplayed'], limits: LIMITS },
    ],
    [
      'getRecentlyAddedAlbums',
      (a) => a.getRecentlyAddedAlbums(12),
      'AudioLibrary.GetRecentlyAddedAlbums',
      { properties: ALBUM_FIELDS, limits: LIMITS },
    ],
    [
      'getMostPlayedAlbums',
      (a) => a.getMostPlayedAlbums(12),
      'AudioLibrary.GetAlbums',
      {
        properties: [...ALBUM_FIELDS, 'playcount'],
        sort: { method: 'playcount', order: 'descending' },
        limits: LIMITS,
      },
    ],
    [
      'getRandomAlbums',
      (a) => a.getRandomAlbums(12),
      'AudioLibrary.GetAlbums',
      { properties: ALBUM_FIELDS, sort: { method: 'random' }, limits: LIMITS },
    ],
  ];

  it.each(cases)(
    '%s asks Kodi for the shelf and unwraps the albums',
    async (_, run, method, params) => {
      const rpc = new FakeRpc().respond(method, { albums: [{ albumid: 1 }] });
      await expect(run(new KodiApi(rpc))).resolves.toEqual([{ albumid: 1 }]);
      expect(rpc.calls[0]).toEqual({ method, params });
    },
  );

  it('getRandomAlbums returns [] for an empty library (Kodi omits the key)', async () => {
    const rpc = new FakeRpc().respond('AudioLibrary.GetAlbums', {});
    await expect(new KodiApi(rpc).getRandomAlbums(12)).resolves.toEqual([]);
  });
});

describe('KodiApi artists and genres', () => {
  it('getArtists lists song artists too, sorted ignoring articles', async () => {
    const rpc = new FakeRpc().respond('AudioLibrary.GetArtists', { artists: [{ artistid: 1 }] });
    await expect(new KodiApi(rpc).getArtists()).resolves.toEqual([{ artistid: 1 }]);
    expect(rpc.calls[0]).toEqual({
      method: 'AudioLibrary.GetArtists',
      params: { albumartistsonly: false, properties: ['thumbnail'], sort: ARTIST_SORT },
    });
  });

  it('getArtists returns [] when Kodi omits the key', async () => {
    const rpc = new FakeRpc().respond('AudioLibrary.GetArtists', { limits: { total: 0 } });
    await expect(new KodiApi(rpc).getArtists()).resolves.toEqual([]);
  });

  it('getArtistDetails unwraps artistdetails', async () => {
    const rpc = new FakeRpc().respond('AudioLibrary.GetArtistDetails', {
      artistdetails: { artistid: 5, artist: 'ABBA' },
    });
    await expect(new KodiApi(rpc).getArtistDetails(5)).resolves.toEqual({
      artistid: 5,
      artist: 'ABBA',
    });
    expect(rpc.calls[0]!.params).toEqual({ artistid: 5, properties: ['thumbnail'] });
  });

  it('getAlbumsByArtist and getSongsByArtist filter by artistid', async () => {
    const rpc = new FakeRpc()
      .respond('AudioLibrary.GetAlbums', { albums: [{ albumid: 3 }] })
      .respond('AudioLibrary.GetSongs', {});
    const api = new KodiApi(rpc);
    await expect(api.getAlbumsByArtist(5)).resolves.toEqual([{ albumid: 3 }]);
    await expect(api.getSongsByArtist(5)).resolves.toEqual([]);
    expect(rpc.calls.map((c) => c.params)).toEqual([
      { filter: { artistid: 5 }, properties: [...ALBUM_PROPS, 'releasetype'] },
      { filter: { artistid: 5 }, properties: SONG_PROPS },
    ]);
  });

  it('getAlbumsByArtist leaves out singles like the other album queries', async () => {
    const rpc = new FakeRpc().respond('AudioLibrary.GetAlbums', {
      albums: [
        { albumid: 7, title: '', releasetype: 'single' },
        { albumid: 10, title: 'Zwei Seiten', releasetype: 'album' },
      ],
    });
    await expect(new KodiApi(rpc).getAlbumsByArtist(10)).resolves.toEqual([
      { albumid: 10, title: 'Zwei Seiten', releasetype: 'album' },
    ]);
  });

  it('getGenres sorts by title; getAlbumsByGenre filters by genreid', async () => {
    const rpc = new FakeRpc()
      .respond('AudioLibrary.GetGenres', { genres: [{ genreid: 2 }] })
      .respond('AudioLibrary.GetAlbums', {});
    const api = new KodiApi(rpc);
    await expect(api.getGenres()).resolves.toEqual([{ genreid: 2 }]);
    await expect(api.getAlbumsByGenre(2)).resolves.toEqual([]);
    expect(rpc.calls.map((c) => c.params)).toEqual([
      { properties: ['title'], sort: { method: 'title' } },
      {
        filter: { genreid: 2 },
        properties: ALBUM_PROPS,
        sort: { method: 'title', ignorearticle: true },
      },
    ]);
  });
});

describe('KodiApi search', () => {
  const contains = (field: string) => ({ field, operator: 'contains', value: 'abba' });
  const limits = { start: 0, end: 50 };

  it('searchArtists filters by name and reports the total', async () => {
    const rpc = new FakeRpc().respond('AudioLibrary.GetArtists', {
      artists: [{ artistid: 1 }],
      limits: { start: 0, end: 1, total: 7 },
    });
    await expect(new KodiApi(rpc).searchArtists('abba', 50)).resolves.toEqual({
      items: [{ artistid: 1 }],
      total: 7,
    });
    expect(rpc.calls[0]!.params).toEqual({
      albumartistsonly: false,
      properties: ['thumbnail'],
      sort: ARTIST_SORT,
      filter: contains('artist'),
      limits,
    });
  });

  it('searchAlbums matches the album title only', async () => {
    const rpc = new FakeRpc().respond('AudioLibrary.GetAlbums', { limits: { total: 0 } });
    await expect(new KodiApi(rpc).searchAlbums('abba', 50)).resolves.toEqual({
      items: [],
      total: 0,
    });
    expect(rpc.calls[0]!.params).toEqual({
      properties: ALBUM_PROPS,
      sort: { method: 'title', ignorearticle: true },
      filter: contains('album'),
      limits,
    });
  });

  it('searchSongs matches the song title', async () => {
    const rpc = new FakeRpc().respond('AudioLibrary.GetSongs', {
      songs: [{ songid: 9 }],
      limits: { total: 1 },
    });
    await expect(new KodiApi(rpc).searchSongs('abba', 50)).resolves.toEqual({
      items: [{ songid: 9 }],
      total: 1,
    });
    expect(rpc.calls[0]!.params).toEqual({
      properties: SONG_PROPS,
      sort: { method: 'title', ignorearticle: true },
      filter: contains('title'),
      limits,
    });
  });

  it('falls back to the item count when Kodi omits limits', async () => {
    const rpc = new FakeRpc().respond('AudioLibrary.GetSongs', { songs: [{ songid: 9 }] });
    await expect(new KodiApi(rpc).searchSongs('abba', 50)).resolves.toEqual({
      items: [{ songid: 9 }],
      total: 1,
    });
  });
});

describe('KodiApi mirror downloads', () => {
  it('reads every library change stamp, missing ones as empty strings', async () => {
    const rpc = new FakeRpc().respond('AudioLibrary.GetProperties', {
      librarylastupdated: '2026-11-29 15:24:34',
      artistlinksupdated: '',
      albumsmodified: '2026-11-29 16:54:18',
    });
    const stamps = await new KodiApi(rpc).getLibraryStamps();
    expect(rpc.calls[0]!.params).toEqual({ properties: [...LIBRARY_STAMPS] });
    expect(Object.keys(stamps).sort()).toEqual([...LIBRARY_STAMPS].sort());
    expect(stamps.librarylastupdated).toBe('2026-11-29 15:24:34');
    expect(stamps.albumsmodified).toBe('2026-11-29 16:54:18');
    expect(stamps.librarylastcleaned).toBe('');
  });

  it('does not use songsmodified, which playback moves', () => {
    expect(LIBRARY_STAMPS).not.toContain('songsmodified');
  });

  it('counts songs, albums and artists with one-item pages', async () => {
    const rpc = new FakeRpc()
      .respond('AudioLibrary.GetSongs', { limits: { start: 0, end: 1, total: 28 }, songs: [] })
      .respond('AudioLibrary.GetAlbums', { limits: { start: 0, end: 1, total: 9 }, albums: [] })
      .respond('AudioLibrary.GetArtists', { limits: { start: 0, end: 1, total: 11 }, artists: [] });
    expect(await new KodiApi(rpc).countLibrary()).toEqual({ songs: 28, albums: 9, artists: 11 });
    expect(rpc.calls.map((call) => call.params)).toEqual([
      { limits: { start: 0, end: 1 } },
      { limits: { start: 0, end: 1 } },
      { albumartistsonly: false, limits: { start: 0, end: 1 } },
    ]);
  });

  it('counts an empty library as zero', async () => {
    const rpc = new FakeRpc()
      .respond('AudioLibrary.GetSongs', {})
      .respond('AudioLibrary.GetAlbums', {})
      .respond('AudioLibrary.GetArtists', {});
    expect(await new KodiApi(rpc).countLibrary()).toEqual({ songs: 0, albums: 0, artists: 0 });
  });

  it('fetches one page of songs with artist and genre links in id order', async () => {
    const rpc = new FakeRpc().respond('AudioLibrary.GetSongs', {
      limits: { start: 2000, end: 4000, total: 4500 },
      songs: [{ songid: 2001 }],
    });
    const result = await new KodiApi(rpc).getSongsPage(2000, 4000);
    expect(result.total).toBe(4500);
    expect(result.items).toHaveLength(1);
    expect(rpc.calls[0]!.params).toEqual({
      properties: [
        'title',
        'displayartist',
        'albumid',
        'album',
        'track',
        'disc',
        'duration',
        'thumbnail',
        'file',
        'artistid',
        'genreid',
      ],
      sort: { method: 'none' },
      limits: { start: 2000, end: 4000 },
    });
  });
});

describe('KodiApi.getPlaylistFiles', () => {
  const directory = 'special://profile/playlists/music/';

  it('keeps .m3u files of both filetypes', async () => {
    const rpc = new FakeRpc().respond('Files.GetDirectory', {
      files: [
        { file: `${directory}A.m3u`, filetype: 'directory', label: 'A' },
        { file: `${directory}B.M3U`, filetype: 'file', label: 'B' },
        { file: `${directory}notes.txt`, filetype: 'file', label: 'notes' },
      ],
    });
    const files = await new KodiApi(rpc).getPlaylistFiles();
    expect(files.map((f) => f.label)).toEqual(['A', 'B']);
  });

  it('treats a missing folder as empty', async () => {
    const rpc = new FakeRpc().respond('Files.GetDirectory', () => {
      throw new KodiRpcError('Files.GetDirectory', -32602, 'Invalid params.');
    });
    expect(await new KodiApi(rpc).getPlaylistFiles()).toEqual([]);
  });

  it('rethrows other errors', async () => {
    const rpc = new FakeRpc().respond('Files.GetDirectory', () => {
      throw new KodiRpcError('Files.GetDirectory', -32603, 'Internal error.');
    });
    await expect(new KodiApi(rpc).getPlaylistFiles()).rejects.toThrow(KodiRpcError);
  });
});

describe('KodiApi folder browsing', () => {
  it('getMusicSources calls Files.GetSources with media music', async () => {
    const rpc = new FakeRpc().respond('Files.GetSources', {
      sources: [{ file: 'smb://nas/music/', label: 'Music' }],
    });
    await expect(new KodiApi(rpc).getMusicSources()).resolves.toEqual([
      { file: 'smb://nas/music/', label: 'Music' },
    ]);
    expect(rpc.calls[0]).toEqual({ method: 'Files.GetSources', params: { media: 'music' } });
    const empty = new FakeRpc().respond('Files.GetSources', {});
    await expect(new KodiApi(empty).getMusicSources()).resolves.toEqual([]);
  });

  it('getSongFiles calls AudioLibrary.GetSongs with file property', async () => {
    const rpc = new FakeRpc().respond('AudioLibrary.GetSongs', {
      songs: [{ file: '/music/a.mp3' }, { file: '/music/b.flac' }],
    });
    await expect(new KodiApi(rpc).getSongFiles()).resolves.toEqual([
      '/music/a.mp3',
      '/music/b.flac',
    ]);
    expect(rpc.calls[0]).toEqual({
      method: 'AudioLibrary.GetSongs',
      params: { properties: ['file'] },
    });
    const empty = new FakeRpc().respond('AudioLibrary.GetSongs', {});
    await expect(new KodiApi(empty).getSongFiles()).resolves.toEqual([]);
  });

  it('getDirectory calls Files.GetDirectory with folder properties', async () => {
    const rpc = new FakeRpc().respond('Files.GetDirectory', {
      files: [{ file: '/music/a.flac', filetype: 'file', label: 'a' }],
    });
    await expect(new KodiApi(rpc).getDirectory('/music/')).resolves.toEqual([
      { file: '/music/a.flac', filetype: 'file', label: 'a' },
    ]);
    expect(rpc.calls[0]).toEqual({
      method: 'Files.GetDirectory',
      params: {
        directory: '/music/',
        media: 'music',
        properties: [...FOLDER_FILE_PROPERTIES],
      },
    });
  });

  it('getDirectory rethrows -32602 unchanged', async () => {
    const rpc = new FakeRpc().respond('Files.GetDirectory', () => {
      throw new KodiRpcError('Files.GetDirectory', -32602, 'Invalid params.');
    });
    await expect(new KodiApi(rpc).getDirectory('/missing/')).rejects.toMatchObject({
      code: -32602,
    });
  });
});
