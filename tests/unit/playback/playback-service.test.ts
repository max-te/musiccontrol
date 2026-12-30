import { describe, expect, it } from 'vitest';
import { KodiApi } from '../../../src/lib/kodi/api/api';
import { kodiAlbumId, kodiTrackId, type TrackId } from '../../../src/lib/library/ids';
import type { Track } from '../../../src/lib/library/types';
import { CommandQueue } from '../../../src/lib/playback/command-queue';
import { nextRepeat, PlaybackService } from '../../../src/lib/playback/playback-service';
import { FakeRpc } from '../../helpers/fake-rpc';

function track(songid: number): Track {
  return {
    id: kodiTrackId(songid),
    title: `T${songid}`,
    displayArtist: 'X',
    albumId: kodiAlbumId(1),
    albumTitle: '',
    disc: 1,
    trackNumber: songid,
    duration: 60,
  };
}

function setup(
  activePlayerId: number | null = 0,
  volumeMode: 'setvolume' | 'action' = 'setvolume',
) {
  const rpc = new FakeRpc();
  for (const method of [
    'Playlist.Clear',
    'Playlist.Add',
    'Player.Open',
    'Player.PlayPause',
    'Player.GoTo',
    'Player.Seek',
    'Player.SetShuffle',
    'Player.SetRepeat',
    'Application.SetVolume',
    'Application.SetMute',
    'Input.ExecuteAction',
  ]) {
    rpc.respond(method, 'OK');
  }
  rpc.respond('Player.GetActivePlayers', [{ playerid: 5, playertype: 'internal', type: 'audio' }]);
  const service = new PlaybackService(new KodiApi(rpc), {
    activePlayerId: () => activePlayerId,
    volumeMode,
  });
  return { rpc, service };
}

describe('PlaybackService.playTracks', () => {
  it('clears the audio playlist, adds songs by songid and opens at the start index', async () => {
    const { rpc, service } = setup();
    await service.playTracks([track(1), track(2), track(3)], 2);
    expect(rpc.calls).toEqual([
      { method: 'Playlist.Clear', params: { playlistid: 0 } },
      {
        method: 'Playlist.Add',
        params: { playlistid: 0, item: [{ songid: 1 }, { songid: 2 }, { songid: 3 }] },
      },
      {
        method: 'Player.Open',
        params: { item: { playlistid: 0, position: 2 }, options: { shuffled: false } },
      },
    ]);
  });

  it('opens shuffled when asked', async () => {
    const { rpc, service } = setup();
    await service.playTracks([track(1)], 0, { shuffled: true });
    expect(rpc.calls.at(-1)).toEqual({
      method: 'Player.Open',
      params: { item: { playlistid: 0, position: 0 }, options: { shuffled: true } },
    });
  });

  it('clamps the start index', async () => {
    const { rpc, service } = setup();
    await service.playTracks([track(1), track(2)], 9);
    expect(rpc.calls.at(-1)!.params).toEqual({
      item: { playlistid: 0, position: 1 },
      options: { shuffled: false },
    });
  });

  it('does nothing for an empty list', async () => {
    const { rpc, service } = setup();
    await service.playTracks([]);
    expect(rpc.calls).toEqual([]);
  });

  it('refuses tracks that are not Kodi songs', async () => {
    const { rpc, service } = setup();
    const foreign = { ...track(1), id: 'c:x' as TrackId };
    await expect(service.playTracks([foreign])).rejects.toThrow(/not playable/);
    expect(rpc.calls).toEqual([]);
  });
});

describe('PlaybackService.playItems', () => {
  it('clears the audio playlist, adds mixed items and opens at the start index', async () => {
    const { rpc, service } = setup();
    await service.playItems([{ songid: 1 }, { file: '/music/unscanned.flac' }], 1, {
      shuffled: true,
    });
    expect(rpc.calls).toEqual([
      { method: 'Playlist.Clear', params: { playlistid: 0 } },
      {
        method: 'Playlist.Add',
        params: { playlistid: 0, item: [{ songid: 1 }, { file: '/music/unscanned.flac' }] },
      },
      {
        method: 'Player.Open',
        params: { item: { playlistid: 0, position: 1 }, options: { shuffled: true } },
      },
    ]);
  });

  it('does nothing for an empty list', async () => {
    const { rpc, service } = setup();
    await service.playItems([]);
    expect(rpc.calls).toEqual([]);
  });
});

describe('PlaybackService player commands', () => {
  it('uses the cached active player id', async () => {
    const { rpc, service } = setup(0);
    await service.togglePause();
    await service.next();
    await service.previous();
    await service.seek(90);
    await service.setShuffle(true);
    expect(rpc.methods()).toEqual([
      'Player.PlayPause',
      'Player.GoTo',
      'Player.GoTo',
      'Player.Seek',
      'Player.SetShuffle',
    ]);
    expect(rpc.calls[1]!.params).toEqual({ playerid: 0, to: 'next' });
    expect(rpc.calls[2]!.params).toEqual({ playerid: 0, to: 'previous' });
  });

  it('asks Kodi for the active player when none is cached', async () => {
    const { rpc, service } = setup(null);
    await service.togglePause();
    expect(rpc.calls).toEqual([
      { method: 'Player.GetActivePlayers' },
      { method: 'Player.PlayPause', params: { playerid: 5 } },
    ]);
  });

  it('is a no-op when no audio player is active', async () => {
    const { rpc, service } = setup(null);
    rpc.respond('Player.GetActivePlayers', []);
    await service.togglePause();
    expect(rpc.methods()).toEqual(['Player.GetActivePlayers']);
  });

  it('cycles repeat off → all → one → off', async () => {
    expect([nextRepeat('off'), nextRepeat('all'), nextRepeat('one')]).toEqual([
      'all',
      'one',
      'off',
    ]);
    const { rpc, service } = setup(0);
    await service.cycleRepeat('all');
    expect(rpc.calls[0]).toEqual({
      method: 'Player.SetRepeat',
      params: { playerid: 0, repeat: 'one' },
    });
  });
});

describe('PlaybackService volume', () => {
  it('uses Application.SetVolume/SetMute in setvolume mode', async () => {
    const { rpc, service } = setup(0, 'setvolume');
    await service.volumeUp();
    await service.volumeDown();
    await service.toggleMute();
    expect(rpc.calls).toEqual([
      { method: 'Application.SetVolume', params: { volume: 'increment' } },
      { method: 'Application.SetVolume', params: { volume: 'decrement' } },
      { method: 'Application.SetMute', params: { mute: 'toggle' } },
    ]);
  });

  it('sets an absolute level with Application.SetVolume in both modes', async () => {
    for (const mode of ['setvolume', 'action'] as const) {
      const { rpc, service } = setup(0, mode);
      await service.setVolume(42);
      expect(rpc.calls).toEqual([{ method: 'Application.SetVolume', params: { volume: 42 } }]);
    }
  });

  it('uses Input.ExecuteAction in action mode (CEC fallback)', async () => {
    const { rpc, service } = setup(0, 'action');
    await service.volumeUp();
    await service.volumeDown();
    await service.toggleMute();
    expect(rpc.calls.map((c) => c.params)).toEqual([
      { action: 'volumeup' },
      { action: 'volumedown' },
      { action: 'mute' },
    ]);
  });
});

describe('PlaybackService.playTracks concurrency', () => {
  it('serializes overlapping calls so the last call wins', async () => {
    const { rpc, service } = setup();
    for (const method of ['Playlist.Clear', 'Playlist.Add', 'Player.Open']) {
      rpc.respond(method, () => new Promise((resolve) => setTimeout(() => resolve('OK'), 5)));
    }
    const first = service.playTracks([track(1), track(2)], 0);
    const second = service.playTracks([track(3), track(4)], 1);
    await Promise.all([first, second]);
    expect(rpc.calls).toEqual([
      { method: 'Playlist.Clear', params: { playlistid: 0 } },
      { method: 'Playlist.Add', params: { playlistid: 0, item: [{ songid: 1 }, { songid: 2 }] } },
      {
        method: 'Player.Open',
        params: { item: { playlistid: 0, position: 0 }, options: { shuffled: false } },
      },
      { method: 'Playlist.Clear', params: { playlistid: 0 } },
      { method: 'Playlist.Add', params: { playlistid: 0, item: [{ songid: 3 }, { songid: 4 }] } },
      {
        method: 'Player.Open',
        params: { item: { playlistid: 0, position: 1 }, options: { shuffled: false } },
      },
    ]);
  });

  it('keeps the chain alive after a failed call', async () => {
    const { rpc, service } = setup();
    let failNext = true;
    rpc.respond('Playlist.Clear', () => {
      if (failNext) {
        failNext = false;
        throw new Error('boom');
      }
      return 'OK';
    });
    const first = service.playTracks([track(1)]);
    const second = service.playTracks([track(2)]);
    await expect(first).rejects.toThrow('boom');
    await expect(second).resolves.toBeUndefined();
    expect(rpc.methods().slice(-3)).toEqual(['Playlist.Clear', 'Playlist.Add', 'Player.Open']);
  });
});

describe('PlaybackService with a shared CommandQueue', () => {
  it('waits for commands queued earlier by others', async () => {
    const rpc = new FakeRpc();
    for (const method of ['Playlist.Clear', 'Playlist.Add', 'Player.Open'])
      rpc.respond(method, 'OK');
    const commands = new CommandQueue();
    const service = new PlaybackService(new KodiApi(rpc), { activePlayerId: () => 0, commands });
    let release!: () => void;
    const other = commands.run(() => new Promise<void>((resolve) => (release = resolve)));
    const play = service.playTracks([track(1)]);
    await Promise.resolve();
    expect(rpc.calls).toEqual([]);
    release();
    await Promise.all([other, play]);
    expect(rpc.methods()).toEqual(['Playlist.Clear', 'Playlist.Add', 'Player.Open']);
  });
});
