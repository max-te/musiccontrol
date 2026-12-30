import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { KodiApi } from '../../../src/lib/kodi/api/api';
import { kodiAlbumId, kodiArtistId, kodiTrackId, type TrackId } from '../../../src/lib/library/ids';
import type { ArtistRef, Track } from '../../../src/lib/library/types';
import { CommandQueue } from '../../../src/lib/playback/command-queue';
import {
  QUEUE_POLL_INTERVAL_MS,
  QUEUE_RELOAD_DEBOUNCE_MS,
  Queue,
  QueueCommandError,
} from '../../../src/lib/queue/queue.svelte';
import { FakeRpc } from '../../helpers/fake-rpc';

const songs = (...ids: number[]) =>
  ids.map((id) => ({ id, type: 'song', label: `S${id}`, title: `S${id}` }));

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

function respondOk(rpc: FakeRpc) {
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
}

function kodiQueue(rpc: FakeRpc, ids: number[], position: number, size = ids.length) {
  rpc.respond('Player.GetActivePlayers', [{ playerid: 0, playertype: 'internal', type: 'audio' }]);
  rpc.respond('Player.GetProperties', { position });
  rpc.respond('Playlist.GetItems', { items: songs(...ids) });
  rpc.respond('Playlist.GetProperties', { size });
}

function setup(
  options: {
    playing?: boolean;
    position?: number;
    size?: number;
    items?: Array<Record<string, unknown>>;
    activePlayerId?: number | null;
    trackArtists?: (id: TrackId) => Promise<ArtistRef[]>;
  } = {},
) {
  const playing = options.playing ?? true;
  const rpc = new FakeRpc();
  respondOk(rpc);
  rpc.respond(
    'Player.GetActivePlayers',
    playing ? [{ playerid: 0, playertype: 'internal', type: 'audio' }] : [],
  );
  rpc.respond('Player.GetProperties', { position: options.position ?? 2 });
  rpc.respond('Playlist.GetProperties', { size: options.size ?? 6 });
  rpc.respond('Playlist.GetItems', { items: options.items ?? songs(1, 2, 3, 4, 5, 6) });
  const onPlayerChanged = vi.fn();
  const commands = new CommandQueue();
  const queue = new Queue(new KodiApi(rpc), {
    commands,
    activePlayerId: () => options.activePlayerId ?? null,
    onPlayerChanged,
    trackArtists: options.trackArtists,
  });
  return { rpc, queue, onPlayerChanged, commands };
}

const loads = (rpc: FakeRpc) => rpc.methods().filter((m) => m === 'Playlist.GetItems').length;

const editCalls = (rpc: FakeRpc) =>
  rpc.calls.filter(
    (call) =>
      ![
        'Player.GetActivePlayers',
        'Player.GetProperties',
        'Playlist.GetProperties',
        'Playlist.GetItems',
      ].includes(call.method),
  );

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('Queue mirroring and lifecycle', () => {
  it('loads on activate and exposes the upcoming songs', async () => {
    const { rpc, queue } = setup();
    kodiQueue(rpc, [1, 2, 3, 4], 1);
    queue.activate();
    expect(queue.status).toBe('loading');
    await queue.reload();
    expect(queue.status).toBe('ready');
    expect(queue.currentIndex).toBe(1);
    expect(queue.items.map((item) => item.title)).toEqual(['S1', 'S2', 'S3', 'S4']);
    expect(queue.upcoming.map((item) => item.index)).toEqual([1, 2, 3]);
  });

  it('is empty when nothing plays', async () => {
    const { queue } = setup({ playing: false });
    queue.activate();
    await queue.reload();
    expect(queue.status).toBe('ready');
    expect(queue.items).toEqual([]);
    expect(queue.upcoming).toEqual([]);
  });

  it('fills artist ids missing from playlist items from the library and caches them', async () => {
    const item = {
      id: 1,
      type: 'song',
      label: 'Waterloo',
      title: 'Waterloo',
      displayartist: 'ABBA',
      artist: ['ABBA'],
    };
    const trackArtists = vi.fn(async () => [{ id: kodiArtistId(4), name: 'ABBA' }]);
    const { rpc, queue } = setup({ position: 0, items: [item], trackArtists });
    queue.activate();
    await queue.reload();
    expect(trackArtists).toHaveBeenCalledExactlyOnceWith(kodiTrackId(1));
    expect(queue.items[0]!.artists).toEqual([{ id: 'k:4', name: 'ABBA' }]);

    rpc.reset();
    await queue.reload();
    expect(trackArtists).toHaveBeenCalledOnce();
    expect(queue.items[0]!.artists).toEqual([{ id: 'k:4', name: 'ABBA' }]);
  });

  it('coalesces a burst of playlist events into one reload', async () => {
    const { rpc, queue } = setup({ position: 0, items: songs(1, 2) });
    queue.activate();
    await queue.reload();
    rpc.reset();
    for (let i = 0; i < 5; i++) {
      rpc.emit('Playlist.OnAdd', { item: { type: 'song' }, playlistid: 0, position: i });
    }
    rpc.emit('Player.OnPlay', { item: { type: 'song' }, player: { playerid: 0, speed: 1 } });
    await vi.advanceTimersByTimeAsync(QUEUE_RELOAD_DEBOUNCE_MS);
    expect(loads(rpc)).toBe(1);
  });

  it('ignores other playlists', async () => {
    const { rpc, queue } = setup({ position: 0, items: songs(1) });
    queue.activate();
    await queue.reload();
    rpc.reset();
    rpc.emit('Playlist.OnClear', { playlistid: 1 });
    await vi.advanceTimersByTimeAsync(QUEUE_RELOAD_DEBOUNCE_MS);
    expect(loads(rpc)).toBe(0);
  });

  it('stops listening and resets after the last teardown', async () => {
    const { rpc, queue } = setup({ position: 0, items: songs(1, 2) });
    const first = queue.activate();
    const second = queue.activate();
    await queue.reload();
    first();
    first();
    expect(queue.active).toBe(true);
    second();
    expect(queue.active).toBe(false);
    expect(queue.items).toEqual([]);
    expect(queue.status).toBe('idle');
    rpc.reset();
    rpc.emit('Playlist.OnRemove', { playlistid: 0, position: 1 });
    await vi.advanceTimersByTimeAsync(QUEUE_RELOAD_DEBOUNCE_MS);
    expect(rpc.calls).toEqual([]);
  });

  it('drops a load that finishes after teardown', async () => {
    const { rpc, queue } = setup({ position: 0, items: songs(1) });
    let release!: (value: unknown) => void;
    rpc.respond('Player.GetActivePlayers', () => new Promise((resolve) => (release = resolve)));
    const stop = queue.activate();
    const loading = queue.reload();
    stop();
    release([{ playerid: 0, playertype: 'internal', type: 'audio' }]);
    await loading;
    expect(queue.items).toEqual([]);
  });

  it('runs once more when asked to reload during a reload', async () => {
    const { rpc, queue } = setup({ position: 0, items: songs(1) });
    queue.activate();
    const first = queue.reload();
    const second = queue.reload();
    expect(second).toBe(first);
    await first;
    expect(loads(rpc)).toBe(2);
  });

  it('reruns under the new generation when a stale pass rejects', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { rpc, queue } = setup({ position: 0, items: songs(1, 2) });
    let fail: (error: Error) => void = () => {};
    rpc.respond(
      'Player.GetActivePlayers',
      () =>
        new Promise((_, reject) => {
          fail = reject;
        }),
    );
    const stop = queue.activate();
    stop();
    queue.activate();
    rpc.respond('Player.GetActivePlayers', [
      { playerid: 0, playertype: 'internal', type: 'audio' },
    ]);
    const reloading = queue.reload();
    fail(new Error('offline'));
    await reloading;
    await vi.advanceTimersByTimeAsync(0);
    expect(queue.status).toBe('ready');
    expect(queue.items.map((item) => item.title)).toEqual(['S1', 'S2']);
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it('polls while active when polling is enabled', async () => {
    const { rpc, queue } = setup({ position: 0, items: songs(1) });
    queue.setPolling(true);
    const stop = queue.activate();
    await queue.reload();
    rpc.reset();
    await vi.advanceTimersByTimeAsync(QUEUE_POLL_INTERVAL_MS);
    expect(loads(rpc)).toBe(1);
    stop();
    rpc.reset();
    await vi.advanceTimersByTimeAsync(QUEUE_POLL_INTERVAL_MS * 2);
    expect(rpc.calls).toEqual([]);
  });

  it('skips polling while the document is hidden', async () => {
    const { rpc, queue } = setup({ position: 0, items: songs(1) });
    queue.setPolling(true);
    const stop = queue.activate();
    await queue.reload();
    rpc.reset();
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
    try {
      await vi.advanceTimersByTimeAsync(QUEUE_POLL_INTERVAL_MS * 2);
      expect(rpc.calls).toEqual([]);
    } finally {
      Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
    }
    await vi.advanceTimersByTimeAsync(QUEUE_POLL_INTERVAL_MS);
    expect(loads(rpc)).toBe(1);
    stop();
  });

  it('reports load failures', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { rpc, queue } = setup();
    rpc.respond('Player.GetActivePlayers', () => Promise.reject(new Error('offline')));
    queue.activate();
    await expect(queue.reload()).rejects.toThrow('offline');
    expect(queue.status).toBe('error');
    expect(warn).toHaveBeenCalledWith('Queue reload failed', expect.any(Error));
    warn.mockRestore();
  });

  it('warns once per failure streak while polling', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { rpc, queue } = setup({ position: 0, items: songs(1) });
    let offline = true;
    rpc.respond('Player.GetActivePlayers', () =>
      offline
        ? Promise.reject(new Error('offline'))
        : Promise.resolve([{ playerid: 0, playertype: 'internal', type: 'audio' }]),
    );
    queue.setPolling(true);
    queue.activate();
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(QUEUE_POLL_INTERVAL_MS);
    expect(warn).toHaveBeenCalledTimes(1);
    offline = false;
    await vi.advanceTimersByTimeAsync(QUEUE_POLL_INTERVAL_MS);
    offline = true;
    await vi.advanceTimersByTimeAsync(QUEUE_POLL_INTERVAL_MS);
    expect(warn).toHaveBeenCalledTimes(2);
    warn.mockRestore();
  });
});

describe('Queue.playNext / append', () => {
  it('inserts right after the current song', async () => {
    const { rpc, queue } = setup({ position: 2 });
    await queue.playNext([track(7), track(8)]);
    expect(editCalls(rpc)).toEqual([
      {
        method: 'Playlist.Insert',
        params: { playlistid: 0, position: 3, item: [{ songid: 7 }, { songid: 8 }] },
      },
    ]);
  });

  it('appends to the end', async () => {
    const { rpc, queue } = setup();
    await queue.append([track(7)]);
    expect(editCalls(rpc)).toEqual([
      { method: 'Playlist.Add', params: { playlistid: 0, item: [{ songid: 7 }] } },
    ]);
  });

  it.each(['playNext', 'append'] as const)(
    '%s starts playback when nothing plays',
    async (name) => {
      const { rpc, queue } = setup({ playing: false });
      await queue[name]([track(7), track(8)]);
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
    const { rpc, queue } = setup();
    await queue.playNext([]);
    await queue.append([]);
    expect(rpc.calls).toEqual([]);
  });

  it('uses the known player id without asking Kodi', async () => {
    const { rpc, queue } = setup({ position: 0, activePlayerId: 4 });
    await queue.playNext([track(1)]);
    expect(rpc.methods()).toEqual(['Player.GetProperties', 'Playlist.Insert']);
    expect(rpc.calls[0]!.params).toMatchObject({ playerid: 4 });
  });
});

describe('Queue.playNextItems / appendItems', () => {
  it('inserts mixed items after the current song', async () => {
    const { rpc, queue } = setup({ position: 2 });
    await queue.playNextItems([{ file: '/music/a.mp3' }, { songid: 7 }]);
    expect(editCalls(rpc)).toEqual([
      {
        method: 'Playlist.Insert',
        params: { playlistid: 0, position: 3, item: [{ file: '/music/a.mp3' }, { songid: 7 }] },
      },
    ]);
  });

  it('appends mixed items to the end', async () => {
    const { rpc, queue } = setup();
    await queue.appendItems([{ file: '/music/a.mp3' }, { songid: 7 }]);
    expect(editCalls(rpc)).toEqual([
      {
        method: 'Playlist.Add',
        params: { playlistid: 0, item: [{ file: '/music/a.mp3' }, { songid: 7 }] },
      },
    ]);
  });

  it.each(['playNextItems', 'appendItems'] as const)(
    '%s starts playback when nothing plays',
    async (name) => {
      const { rpc, queue } = setup({ playing: false });
      await queue[name]([{ file: '/music/a.mp3' }, { songid: 7 }]);
      expect(editCalls(rpc)).toEqual([
        { method: 'Playlist.Clear', params: { playlistid: 0 } },
        {
          method: 'Playlist.Add',
          params: { playlistid: 0, item: [{ file: '/music/a.mp3' }, { songid: 7 }] },
        },
        {
          method: 'Player.Open',
          params: { item: { playlistid: 0, position: 0 }, options: { shuffled: false } },
        },
      ]);
    },
  );

  it('does nothing for no items', async () => {
    const { rpc, queue } = setup();
    await queue.playNextItems([]);
    await queue.appendItems([]);
    expect(rpc.calls).toEqual([]);
  });
});

describe('Queue.jumpTo / remove', () => {
  it('jumps to a playlist index', async () => {
    const { rpc, queue } = setup();
    await queue.jumpTo(5);
    expect(editCalls(rpc)).toEqual([{ method: 'Player.GoTo', params: { playerid: 0, to: 5 } }]);
  });

  it('removes an upcoming song', async () => {
    const { rpc, queue } = setup({ position: 2 });
    await queue.remove(4);
    expect(editCalls(rpc)).toEqual([
      { method: 'Playlist.Remove', params: { playlistid: 0, position: 4 } },
    ]);
  });

  it('refuses to remove the playing song', async () => {
    const { rpc, queue } = setup({ position: 2 });
    await expect(queue.remove(2)).rejects.toBeInstanceOf(QueueCommandError);
    expect(editCalls(rpc)).toEqual([]);
  });
});

describe('Queue.clearUpcoming / clear', () => {
  it('removes the songs after the playing one, last first', async () => {
    const { rpc, queue } = setup({ position: 2, size: 5 });
    await queue.clearUpcoming();
    expect(editCalls(rpc)).toEqual([
      { method: 'Playlist.Remove', params: { playlistid: 0, position: 4 } },
      { method: 'Playlist.Remove', params: { playlistid: 0, position: 3 } },
    ]);
  });

  it('keeps the songs before the playing one', async () => {
    const { rpc, queue } = setup({ position: 4, size: 5 });
    await queue.clearUpcoming();
    expect(editCalls(rpc)).toEqual([]);
  });

  it('leaves the queue alone when nothing plays', async () => {
    const { rpc, queue } = setup({ playing: false });
    await queue.clearUpcoming();
    expect(editCalls(rpc)).toEqual([]);
  });

  it('stops the player before clearing the whole queue', async () => {
    const { rpc, queue } = setup();
    await queue.clear();
    expect(editCalls(rpc)).toEqual([
      { method: 'Player.Stop', params: { playerid: 0 } },
      { method: 'Playlist.Clear', params: { playlistid: 0 } },
    ]);
  });

  it('clears the queue without a player to stop', async () => {
    const { rpc, queue } = setup({ playing: false });
    await queue.clear();
    expect(editCalls(rpc)).toEqual([{ method: 'Playlist.Clear', params: { playlistid: 0 } }]);
  });
});

describe('Queue.move', () => {
  it('reorders locally and renumbers indexes immediately, then reloads after debounce', async () => {
    const { rpc, queue } = setup({ position: 0, items: songs(1, 2, 3, 4) });
    queue.activate();
    await queue.reload();
    rpc.reset();
    let release!: () => void;
    rpc.respond('Playlist.Insert', () => new Promise((resolve) => (release = () => resolve('OK'))));

    const moving = queue.move(3, 1);
    expect(queue.items.map((item) => [item.title, item.index])).toEqual([
      ['S1', 0],
      ['S4', 1],
      ['S2', 2],
      ['S3', 3],
    ]);
    await vi.advanceTimersByTimeAsync(0);
    release();
    await moving;
    expect(loads(rpc)).toBe(0);

    await vi.advanceTimersByTimeAsync(QUEUE_RELOAD_DEBOUNCE_MS);
    expect(loads(rpc)).toBe(1);
  });

  it('swaps neighbours', async () => {
    const { rpc, queue } = setup({ position: 0, items: songs(1, 2, 3, 4, 5) });
    queue.activate();
    await queue.reload();
    rpc.reset();
    await queue.move(3, 4);
    expect(editCalls(rpc)).toEqual([
      { method: 'Playlist.Swap', params: { playlistid: 0, position1: 3, position2: 4 } },
    ]);
  });

  it('removes and re-inserts for longer moves using the loaded track id', async () => {
    const { rpc, queue } = setup({ position: 0, items: songs(1, 2, 3, 4, 5, 9) });
    queue.activate();
    await queue.reload();
    rpc.reset();
    await queue.move(5, 2);
    expect(editCalls(rpc)).toEqual([
      { method: 'Playlist.Remove', params: { playlistid: 0, position: 5 } },
      { method: 'Playlist.Insert', params: { playlistid: 0, position: 2, item: [{ songid: 9 }] } },
    ]);
  });

  it('chains swaps for non-library items', async () => {
    const { rpc, queue } = setup({
      position: 0,
      items: [
        { id: 1, type: 'song', label: 'S1', title: 'S1' },
        { type: 'unknown', label: 'Stream' },
        { id: 3, type: 'song', label: 'S3', title: 'S3' },
        { id: 4, type: 'song', label: 'S4', title: 'S4' },
        { id: 5, type: 'song', label: 'S5', title: 'S5' },
      ],
    });
    queue.activate();
    await queue.reload();
    rpc.reset();
    await queue.move(1, 4);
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
  ])('refuses %i -> %i around the playing song at 2 without patching locally', async (from, to) => {
    const { rpc, queue } = setup({ position: 2, items: songs(1, 2, 3, 4, 5) });
    queue.activate();
    await queue.reload();
    rpc.reset();
    await expect(queue.move(from, to)).rejects.toBeInstanceOf(QueueCommandError);
    expect(queue.items.map((item) => item.title)).toEqual(['S1', 'S2', 'S3', 'S4', 'S5']);
    expect(editCalls(rpc)).toEqual([]);
  });

  it('ignores negative indexes locally and rejects from Kodi', async () => {
    const { rpc, queue } = setup({ position: 0, items: songs(1, 2, 3) });
    queue.activate();
    await queue.reload();
    rpc.reset();
    await expect(queue.move(-1, 1)).rejects.toBeInstanceOf(QueueCommandError);
    expect(queue.items.map((item) => item.title)).toEqual(['S1', 'S2', 'S3']);
  });

  it('ignores a move onto itself', async () => {
    const { rpc, queue } = setup();
    await queue.move(4, 4);
    expect(rpc.calls).toEqual([]);
  });

  it('drops a reload that read Kodi before the move', async () => {
    const { rpc, queue } = setup({ position: 0, items: songs(1, 2, 3, 4) });
    queue.activate();
    await queue.reload();
    let release!: () => void;
    rpc.respond(
      'Playlist.GetItems',
      () =>
        new Promise((resolve) => {
          release = () => resolve({ items: songs(1, 2, 3, 4) });
        }),
    );
    const stale = queue.reload();
    await vi.advanceTimersByTimeAsync(0);
    const moving = queue.move(3, 1);
    release();
    await stale;
    await moving;
    expect(queue.items.map((item) => item.title)).toEqual(['S1', 'S4', 'S2', 'S3']);
  });

  it('cancels a reload scheduled before the move', async () => {
    const { rpc, queue } = setup({ position: 0, items: songs(1, 2, 3, 4) });
    queue.activate();
    await queue.reload();
    rpc.reset();
    rpc.emit('Playlist.OnAdd', { item: { type: 'song' }, playlistid: 0, position: 0 });
    let release!: () => void;
    rpc.respond('Playlist.Insert', () => new Promise((resolve) => (release = () => resolve('OK'))));
    const moving = queue.move(3, 1);
    await vi.advanceTimersByTimeAsync(QUEUE_RELOAD_DEBOUNCE_MS);
    expect(loads(rpc)).toBe(0);
    expect(queue.items.map((item) => item.title)).toEqual(['S1', 'S4', 'S2', 'S3']);
    release();
    await moving;
  });

  it('drops the rerun a notification queued during an in-flight load', async () => {
    const { rpc, queue } = setup({ position: 0, items: songs(1, 2, 3, 4) });
    queue.activate();
    await queue.reload();
    rpc.reset();
    let release!: () => void;
    let first = true;
    rpc.respond('Playlist.GetItems', () => {
      if (!first) return Promise.resolve({ items: songs(1, 2, 3, 4) });
      first = false;
      return new Promise((resolve) => {
        release = () => resolve({ items: songs(1, 2, 3, 4) });
      });
    });
    const inFlight = queue.reload();
    await vi.advanceTimersByTimeAsync(0);
    void queue.reload();
    const moving = queue.move(3, 1);
    release();
    await inFlight;
    await moving;
    await vi.advanceTimersByTimeAsync(0);
    expect(loads(rpc)).toBe(1);
    expect(queue.items.map((item) => item.title)).toEqual(['S1', 'S4', 'S2', 'S3']);
  });

  it('reverts the optimistic order via reload when the move fails', async () => {
    const { rpc, queue } = setup({ position: 0, items: songs(1, 2, 3, 4) });
    queue.activate();
    await queue.reload();
    rpc.reset();
    rpc.respond('Playlist.Insert', () => Promise.reject(new Error('offline')));

    await expect(queue.move(3, 1)).rejects.toThrow('offline');
    await vi.advanceTimersByTimeAsync(QUEUE_RELOAD_DEBOUNCE_MS);
    expect(loads(rpc)).toBe(1);
    expect(queue.items.map((item) => item.title)).toEqual(['S1', 'S2', 'S3', 'S4']);
  });
});

describe('Queue party mode', () => {
  it('starts party mode', async () => {
    const { rpc, queue } = setup();
    await queue.startPartyMode();
    expect(rpc.calls).toEqual([
      { method: 'Player.Open', params: { item: { partymode: 'music' } } },
    ]);
  });

  it('stops party mode on the active player', async () => {
    const { rpc, queue } = setup();
    await queue.stopPartyMode();
    expect(editCalls(rpc)).toEqual([
      { method: 'Player.SetPartymode', params: { playerid: 0, partymode: false } },
    ]);
  });
});

describe('Queue command coordination and onPlayerChanged', () => {
  it('runs behind commands already on the shared queue', async () => {
    const { rpc, queue, commands } = setup();
    let release!: () => void;
    const other = commands.run(() => new Promise<void>((resolve) => (release = resolve)));
    const jump = queue.jumpTo(1);
    await Promise.resolve();
    expect(rpc.calls).toEqual([]);
    release();
    await Promise.all([other, jump]);
    expect(rpc.methods()).toContain('Player.GoTo');
  });

  it('notifies onPlayerChanged for player-affecting commands, including failures', async () => {
    const { rpc, queue, onPlayerChanged } = setup({ position: 2 });
    await queue.jumpTo(3);
    await queue.clear();
    await queue.startPartyMode();
    await queue.stopPartyMode();
    rpc.respond('Player.GoTo', () => Promise.reject(new Error('offline')));
    await queue.jumpTo(4).catch(() => {});
    expect(onPlayerChanged).toHaveBeenCalledTimes(5);
  });

  it('notifies onPlayerChanged when playNext or append starts from idle', async () => {
    const { queue, onPlayerChanged } = setup({ playing: false });
    await queue.playNext([track(1)]);
    await queue.append([track(2)]);
    expect(onPlayerChanged).toHaveBeenCalledTimes(2);
  });

  it('does not notify onPlayerChanged for queue-only edits or playing enqueues', async () => {
    const { queue, onPlayerChanged } = setup({ position: 2, items: songs(1, 2, 3, 4, 5) });
    queue.activate();
    await queue.reload();
    await queue.playNext([track(7)]);
    await queue.append([track(8)]);
    await queue.remove(4);
    await queue.remove(2).catch(() => {});
    await queue.move(3, 4);
    await queue.clearUpcoming();
    expect(onPlayerChanged).not.toHaveBeenCalled();
  });

  it('defers a mid-move Playlist.OnRemove reload until the move settles', async () => {
    const { rpc, queue } = setup({ position: 0, items: songs(1, 2, 3, 4, 5) });
    queue.activate();
    await queue.reload();
    rpc.reset();

    let releaseInsert!: () => void;
    rpc.respond(
      'Playlist.Insert',
      () => new Promise((resolve) => (releaseInsert = () => resolve('OK'))),
    );

    const moving = queue.move(4, 1);
    await vi.advanceTimersByTimeAsync(0);
    // Kodi emits Playlist.OnRemove between Remove and Insert on non-adjacent moves.
    rpc.emit('Playlist.OnRemove', { playlistid: 0, position: 4 });
    await vi.advanceTimersByTimeAsync(QUEUE_RELOAD_DEBOUNCE_MS);
    expect(loads(rpc)).toBe(0);

    releaseInsert();
    await moving;
    await vi.advanceTimersByTimeAsync(QUEUE_RELOAD_DEBOUNCE_MS);
    expect(loads(rpc)).toBe(1);
  });

  it('defers reload until the last command of a rapid double drag settles', async () => {
    const { rpc, queue } = setup({ position: 0, items: songs(1, 2, 3, 4) });
    queue.activate();
    await queue.reload();
    rpc.reset();

    const releases: Array<() => void> = [];
    rpc.respond(
      'Playlist.Insert',
      () => new Promise((resolve) => releases.push(() => resolve('OK'))),
    );
    rpc.respond(
      'Playlist.Swap',
      () => new Promise((resolve) => releases.push(() => resolve('OK'))),
    );

    const first = queue.move(3, 1);
    const second = queue.move(3, 2);
    await vi.advanceTimersByTimeAsync(0);
    expect(releases).toHaveLength(1);

    releases[0]!();
    await first;
    await vi.advanceTimersByTimeAsync(QUEUE_RELOAD_DEBOUNCE_MS);
    expect(loads(rpc)).toBe(0);
    expect(queue.items.map((item) => item.title)).toEqual(['S1', 'S4', 'S3', 'S2']);

    releases[1]!();
    await second;
    await vi.advanceTimersByTimeAsync(QUEUE_RELOAD_DEBOUNCE_MS);
    expect(loads(rpc)).toBe(1);
  });

  it('skips polling reloads while a command is in flight', async () => {
    const { rpc, queue } = setup({ position: 0, items: songs(1, 2, 3) });
    queue.setPolling(true);
    queue.activate();
    await queue.reload();
    rpc.reset();

    let release!: () => void;
    rpc.respond('Playlist.Remove', () => new Promise((resolve) => (release = () => resolve('OK'))));

    const removing = queue.remove(2);
    await vi.advanceTimersByTimeAsync(QUEUE_POLL_INTERVAL_MS);
    expect(loads(rpc)).toBe(0);

    release();
    await removing;
    await vi.advanceTimersByTimeAsync(QUEUE_RELOAD_DEBOUNCE_MS);
    expect(loads(rpc)).toBe(1);
  });

  it('resumes reloading after a held command rejects', async () => {
    const { rpc, queue } = setup({ position: 0, items: songs(1, 2, 3, 4) });
    queue.activate();
    await queue.reload();
    rpc.reset();

    let fail!: (error: Error) => void;
    rpc.respond('Playlist.Insert', () => new Promise((_, reject) => (fail = reject)));

    const moving = queue.move(3, 1);
    const expectation = expect(moving).rejects.toThrow('offline');
    await vi.advanceTimersByTimeAsync(0);
    fail(new Error('offline'));
    await expectation;
    await vi.advanceTimersByTimeAsync(QUEUE_RELOAD_DEBOUNCE_MS);
    expect(loads(rpc)).toBe(1);
    expect(queue.items.map((item) => item.title)).toEqual(['S1', 'S2', 'S3', 'S4']);
  });
});
