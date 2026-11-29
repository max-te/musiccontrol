import { describe, expect, it, vi } from 'vitest';
import { KodiApi } from '../../../../src/lib/kodi/api/api';
import { fromKodiTime, toKodiTime } from '../../../../src/lib/kodi/api/types';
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
      'openPlaylist',
      (a) => a.openPlaylist(2, false),
      'Player.Open',
      { item: { playlistid: 0, position: 2 } },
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
    ['setMute', (a) => a.setMute('toggle'), 'Application.SetMute', { mute: 'toggle' }],
    [
      'executeAction',
      (a) => a.executeAction('volumeup'),
      'Input.ExecuteAction',
      { action: 'volumeup' },
    ],
    ['clean', (a) => a.cleanAudioLibrary(), 'AudioLibrary.Clean', { showdialogs: false }],
  ];

  it.each(cases)('%s', async (_name, invoke, method, params) => {
    const rpc = new FakeRpc().respond(method, 'OK');
    await invoke(new KodiApi(rpc));
    expect(rpc.calls).toEqual([{ method, params }]);
  });
});

describe('KodiApi.scanAudioLibrary', () => {
  // Without `directory` Kodi only rescans paths already in its database and misses new folders.
  it('scans every music source by its path', async () => {
    const rpc = new FakeRpc()
      .respond('Files.GetSources', {
        sources: [
          { file: '/music/', label: 'Musik' },
          { file: 'smb://nas/hoerbuch/', label: 'Hörbuch' },
        ],
      })
      .respond('AudioLibrary.Scan', 'OK');
    await new KodiApi(rpc).scanAudioLibrary();
    expect(rpc.calls).toEqual([
      { method: 'Files.GetSources', params: { media: 'music' } },
      { method: 'AudioLibrary.Scan', params: { directory: '/music/', showdialogs: false } },
      {
        method: 'AudioLibrary.Scan',
        params: { directory: 'smb://nas/hoerbuch/', showdialogs: false },
      },
    ]);
  });

  it('falls back to a plain scan when no sources are configured', async () => {
    const rpc = new FakeRpc()
      .respond('Files.GetSources', { limits: { total: 0 } })
      .respond('AudioLibrary.Scan', 'OK');
    await new KodiApi(rpc).scanAudioLibrary();
    expect(rpc.calls.at(-1)).toEqual({
      method: 'AudioLibrary.Scan',
      params: { showdialogs: false },
    });
  });
});

describe('KodiApi responses', () => {
  it('getAlbums requests grid properties sorted by title and unwraps the list', async () => {
    const rpc = new FakeRpc().respond('AudioLibrary.GetAlbums', { albums: [{ albumid: 1 }] });
    await expect(new KodiApi(rpc).getAlbums()).resolves.toEqual([{ albumid: 1 }]);
    expect(rpc.calls[0]!.params).toEqual({
      properties: ['title', 'displayartist', 'year', 'thumbnail', 'compilation'],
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
    expect(handler).toHaveBeenCalledWith({ volume: 50, muted: false });
  });
});
