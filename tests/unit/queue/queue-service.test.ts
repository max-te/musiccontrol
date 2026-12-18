import { describe, expect, it, vi } from 'vite-plus/test';
import { KodiApi } from '../../../src/lib/kodi/api/api';
import { kodiAlbumId, kodiTrackId } from '../../../src/lib/library/ids';
import type { Track } from '../../../src/lib/library/types';
import { CommandQueue } from '../../../src/lib/playback/command-queue';
import { QueueCommandError, QueueService } from '../../../src/lib/queue/queue-service';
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

function setup(options: { playing?: boolean; position?: number; size?: number } = {}) {
  const playing = options.playing ?? true;
  const rpc = new FakeRpc();
  for (const method of [
    'Playlist.Clear',
    'Playlist.Add',
    'Playlist.Insert',
    'Playlist.Remove',
    'Playlist.Swap',
    'Player.Open',
    'Player.GoTo',
    'Player.Stop',
    'Player.SetPartymode',
  ]) {
    rpc.respond(method, 'OK');
  }
  rpc.respond(
    'Player.GetActivePlayers',
    playing ? [{ playerid: 0, playertype: 'internal', type: 'audio' }] : [],
  );
  rpc.respond('Player.GetProperties', { position: options.position ?? 2 });
  rpc.respond('Playlist.GetProperties', { size: options.size ?? 6 });
  const onChanged = vi.fn();
  const commands = new CommandQueue();
  const service = new QueueService(new KodiApi(rpc), {
    commands,
    activePlayerId: () => null,
    onChanged,
  });
  return { rpc, service, onChanged, commands };
}

const editCalls = (rpc: FakeRpc) =>
  rpc.calls.filter(
    (call) =>
      !['Player.GetActivePlayers', 'Player.GetProperties', 'Playlist.GetProperties'].includes(
        call.method,
      ),
  );

describe('QueueService.playNext / addToQueue', () => {
  it('inserts right after the current song', async () => {
    const { rpc, service } = setup({ position: 2 });
    await service.playNext([track(7), track(8)]);
    expect(editCalls(rpc)).toEqual([
      {
        method: 'Playlist.Insert',
        params: { playlistid: 0, position: 3, item: [{ songid: 7 }, { songid: 8 }] },
      },
    ]);
  });

  it('appends to the end', async () => {
    const { rpc, service } = setup();
    await service.addToQueue([track(7)]);
    expect(editCalls(rpc)).toEqual([
      { method: 'Playlist.Add', params: { playlistid: 0, item: [{ songid: 7 }] } },
    ]);
  });

  it.each(['playNext', 'addToQueue'] as const)(
    '%s starts playback when nothing plays',
    async (name) => {
      const { rpc, service } = setup({ playing: false });
      await service[name]([track(7), track(8)]);
      expect(editCalls(rpc).map((call) => call.method)).toEqual([
        'Playlist.Clear',
        'Playlist.Add',
        'Player.Open',
      ]);
      expect(rpc.calls.at(-1)).toEqual({
        method: 'Player.Open',
        params: { item: { playlistid: 0, position: 0 }, options: { shuffled: false } },
      });
    },
  );

  it('does nothing for no tracks', async () => {
    const { rpc, service } = setup();
    await service.playNext([]);
    expect(rpc.calls).toEqual([]);
  });

  it('uses the known player id without asking Kodi', async () => {
    const rpc = new FakeRpc()
      .respond('Player.GetProperties', { position: 0 })
      .respond('Playlist.Insert', 'OK');
    const service = new QueueService(new KodiApi(rpc), {
      commands: new CommandQueue(),
      activePlayerId: () => 4,
    });
    await service.playNext([track(1)]);
    expect(rpc.methods()).toEqual(['Player.GetProperties', 'Playlist.Insert']);
    expect(rpc.calls[0]!.params).toMatchObject({ playerid: 4 });
  });
});

describe('QueueService.jumpTo / remove', () => {
  it('jumps to a playlist index', async () => {
    const { rpc, service } = setup();
    await service.jumpTo(5);
    expect(editCalls(rpc)).toEqual([{ method: 'Player.GoTo', params: { playerid: 0, to: 5 } }]);
  });

  it('removes an upcoming song', async () => {
    const { rpc, service } = setup({ position: 2 });
    await service.remove(4);
    expect(editCalls(rpc)).toEqual([
      { method: 'Playlist.Remove', params: { playlistid: 0, position: 4 } },
    ]);
  });

  it('refuses to remove the playing song', async () => {
    const { rpc, service } = setup({ position: 2 });
    await expect(service.remove(2)).rejects.toBeInstanceOf(QueueCommandError);
    expect(editCalls(rpc)).toEqual([]);
  });
});

describe('QueueService.clearUpcoming / clear', () => {
  it('removes the songs after the playing one, last first', async () => {
    const { rpc, service } = setup({ position: 2, size: 5 });
    await service.clearUpcoming();
    expect(editCalls(rpc)).toEqual([
      { method: 'Playlist.Remove', params: { playlistid: 0, position: 4 } },
      { method: 'Playlist.Remove', params: { playlistid: 0, position: 3 } },
    ]);
  });

  it('keeps the songs before the playing one', async () => {
    const { rpc, service } = setup({ position: 4, size: 5 });
    await service.clearUpcoming();
    expect(editCalls(rpc)).toEqual([]);
  });

  it('leaves the queue alone when nothing plays', async () => {
    const { rpc, service } = setup({ playing: false });
    await service.clearUpcoming();
    expect(editCalls(rpc)).toEqual([]);
  });

  it('stops the player before clearing the whole queue', async () => {
    const { rpc, service } = setup();
    await service.clear();
    expect(editCalls(rpc)).toEqual([
      { method: 'Player.Stop', params: { playerid: 0 } },
      { method: 'Playlist.Clear', params: { playlistid: 0 } },
    ]);
  });

  it('clears the queue without a player to stop', async () => {
    const { rpc, service } = setup({ playing: false });
    await service.clear();
    expect(editCalls(rpc)).toEqual([{ method: 'Playlist.Clear', params: { playlistid: 0 } }]);
  });
});

describe('QueueService.move', () => {
  it('swaps neighbours', async () => {
    const { rpc, service } = setup({ position: 0 });
    await service.move(3, 4, kodiTrackId(9));
    expect(editCalls(rpc)).toEqual([
      { method: 'Playlist.Swap', params: { playlistid: 0, position1: 3, position2: 4 } },
    ]);
  });

  it('removes and re-inserts for longer moves', async () => {
    const { rpc, service } = setup({ position: 0 });
    await service.move(5, 2, kodiTrackId(9));
    expect(editCalls(rpc)).toEqual([
      { method: 'Playlist.Remove', params: { playlistid: 0, position: 5 } },
      { method: 'Playlist.Insert', params: { playlistid: 0, position: 2, item: [{ songid: 9 }] } },
    ]);
  });

  it('chains swaps for non-library items', async () => {
    const { rpc, service } = setup({ position: 0 });
    await service.move(1, 4, null);
    expect(editCalls(rpc).map((call) => call.params)).toEqual([
      { playlistid: 0, position1: 1, position2: 2 },
      { playlistid: 0, position1: 2, position2: 3 },
      { playlistid: 0, position1: 3, position2: 4 },
    ]);
  });

  it.each([
    [2, 4],
    [4, 2],
    [4, 1],
  ])('refuses %i → %i around the playing song at 2', async (from, to) => {
    const { rpc, service } = setup({ position: 2 });
    await expect(service.move(from, to, kodiTrackId(9))).rejects.toBeInstanceOf(QueueCommandError);
    expect(editCalls(rpc)).toEqual([]);
  });

  it('ignores a move onto itself', async () => {
    const { rpc, service } = setup();
    await service.move(4, 4, kodiTrackId(9));
    expect(rpc.calls).toEqual([]);
  });
});

describe('QueueService party mode', () => {
  it('starts party mode', async () => {
    const { rpc, service } = setup();
    await service.startPartyMode();
    expect(rpc.calls).toEqual([
      { method: 'Player.Open', params: { item: { partymode: 'music' } } },
    ]);
  });

  it('stops party mode on the active player', async () => {
    const { rpc, service } = setup();
    await service.stopPartyMode();
    expect(editCalls(rpc)).toEqual([
      { method: 'Player.SetPartymode', params: { playerid: 0, partymode: false } },
    ]);
  });
});

describe('QueueService plumbing', () => {
  it('reports every settled command via onChanged, also on failure', async () => {
    const { service, onChanged } = setup({ position: 2 });
    await service.jumpTo(3);
    await service.remove(2).catch(() => {});
    expect(onChanged).toHaveBeenCalledTimes(2);
  });

  it('runs behind commands already on the shared queue', async () => {
    const { rpc, service, commands } = setup();
    let release!: () => void;
    const other = commands.run(() => new Promise<void>((resolve) => (release = resolve)));
    const jump = service.jumpTo(1);
    await Promise.resolve();
    expect(rpc.calls).toEqual([]);
    release();
    await Promise.all([other, jump]);
    expect(rpc.methods()).toContain('Player.GoTo');
  });
});
