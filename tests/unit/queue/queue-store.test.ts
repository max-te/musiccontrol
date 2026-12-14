import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { KodiApi } from '../../../src/lib/kodi/api/api';
import {
  QUEUE_POLL_INTERVAL_MS,
  QUEUE_RELOAD_DEBOUNCE_MS,
  QueueStore,
} from '../../../src/lib/queue/queue-store.svelte';
import { FakeRpc } from '../../helpers/fake-rpc';

const songs = (...ids: number[]) =>
  ids.map((id) => ({ id, type: 'song', label: `S${id}`, title: `S${id}` }));

function kodiQueue(rpc: FakeRpc, ids: number[], position: number) {
  rpc.respond('Player.GetActivePlayers', [{ playerid: 0, playertype: 'internal', type: 'audio' }]);
  rpc.respond('Player.GetProperties', { position });
  rpc.respond('Playlist.GetItems', { items: songs(...ids) });
}

const loads = (rpc: FakeRpc) => rpc.methods().filter((m) => m === 'Playlist.GetItems').length;

describe('QueueStore', () => {
  let rpc: FakeRpc;
  let store: QueueStore;

  beforeEach(() => {
    vi.useFakeTimers();
    rpc = new FakeRpc();
    store = new QueueStore(new KodiApi(rpc));
  });

  afterEach(() => vi.useRealTimers());

  it('loads on activate and exposes the upcoming songs', async () => {
    kodiQueue(rpc, [1, 2, 3, 4], 1);
    store.activate();
    expect(store.status).toBe('loading');
    await store.reload();
    expect(store.status).toBe('ready');
    expect(store.currentIndex).toBe(1);
    expect(store.items.map((item) => item.title)).toEqual(['S1', 'S2', 'S3', 'S4']);
    expect(store.upcoming.map((item) => item.index)).toEqual([1, 2, 3]);
  });

  it('is empty when nothing plays', async () => {
    rpc.respond('Player.GetActivePlayers', []);
    store.activate();
    await store.reload();
    expect(store.status).toBe('ready');
    expect(store.items).toEqual([]);
    expect(store.upcoming).toEqual([]);
  });

  it('coalesces a burst of playlist events into one reload', async () => {
    kodiQueue(rpc, [1, 2], 0);
    store.activate();
    await store.reload();
    rpc.reset();
    for (let i = 0; i < 5; i++)
      rpc.emit('Playlist.OnAdd', { item: { type: 'song' }, playlistid: 0, position: i });
    rpc.emit('Player.OnPlay', { item: { type: 'song' }, player: { playerid: 0, speed: 1 } });
    await vi.advanceTimersByTimeAsync(QUEUE_RELOAD_DEBOUNCE_MS);
    expect(loads(rpc)).toBe(1);
  });

  it('ignores other playlists', async () => {
    kodiQueue(rpc, [1], 0);
    store.activate();
    await store.reload();
    rpc.reset();
    rpc.emit('Playlist.OnClear', { playlistid: 1 });
    await vi.advanceTimersByTimeAsync(QUEUE_RELOAD_DEBOUNCE_MS);
    expect(loads(rpc)).toBe(0);
  });

  it('stops listening and resets after the last teardown', async () => {
    kodiQueue(rpc, [1, 2], 0);
    const first = store.activate();
    const second = store.activate();
    await store.reload();
    first();
    first();
    expect(store.active).toBe(true);
    second();
    expect(store.active).toBe(false);
    expect(store.items).toEqual([]);
    expect(store.status).toBe('idle');
    rpc.reset();
    rpc.emit('Playlist.OnRemove', { playlistid: 0, position: 1 });
    await vi.advanceTimersByTimeAsync(QUEUE_RELOAD_DEBOUNCE_MS);
    expect(rpc.calls).toEqual([]);
  });

  it('drops a load that finishes after teardown', async () => {
    let release!: (value: unknown) => void;
    rpc.respond('Player.GetActivePlayers', () => new Promise((resolve) => (release = resolve)));
    rpc.respond('Player.GetProperties', { position: 0 });
    rpc.respond('Playlist.GetItems', { items: songs(1) });
    const stop = store.activate();
    const loading = store.reload();
    stop();
    release([{ playerid: 0, playertype: 'internal', type: 'audio' }]);
    await loading;
    expect(store.items).toEqual([]);
  });

  it('runs once more when asked to reload during a reload', async () => {
    kodiQueue(rpc, [1], 0);
    store.activate();
    const first = store.reload();
    const second = store.reload();
    expect(second).toBe(first);
    await first;
    expect(loads(rpc)).toBe(2);
  });

  it('reruns under the new generation when a stale pass rejects', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    let fail: (error: Error) => void = () => {};
    rpc.respond(
      'Player.GetActivePlayers',
      () =>
        new Promise((_, reject) => {
          fail = reject;
        }),
    );
    rpc.respond('Player.GetProperties', { position: 0 });
    rpc.respond('Playlist.GetItems', { items: songs(1, 2) });
    const stop = store.activate();
    stop();
    store.activate();
    rpc.respond('Player.GetActivePlayers', [
      { playerid: 0, playertype: 'internal', type: 'audio' },
    ]);
    const reloading = store.reload();
    fail(new Error('offline'));
    await reloading;
    await vi.advanceTimersByTimeAsync(0);
    expect(store.status).toBe('ready');
    expect(store.items.map((item) => item.title)).toEqual(['S1', 'S2']);
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it('polls while active when polling is enabled', async () => {
    kodiQueue(rpc, [1], 0);
    store.setPolling(true);
    const stop = store.activate();
    await store.reload();
    rpc.reset();
    await vi.advanceTimersByTimeAsync(QUEUE_POLL_INTERVAL_MS);
    expect(loads(rpc)).toBe(1);
    stop();
    rpc.reset();
    await vi.advanceTimersByTimeAsync(QUEUE_POLL_INTERVAL_MS * 2);
    expect(rpc.calls).toEqual([]);
  });

  it('reports load failures', async () => {
    rpc.respond('Player.GetActivePlayers', () => Promise.reject(new Error('offline')));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    store.activate();
    await expect(store.reload()).rejects.toThrow('offline');
    expect(store.status).toBe('error');
    expect(warn).toHaveBeenCalledWith('Queue reload failed', expect.any(Error));
    warn.mockRestore();
  });

  it('applyMove reorders locally and renumbers indexes', async () => {
    kodiQueue(rpc, [1, 2, 3, 4], 0);
    store.activate();
    await store.reload();
    store.applyMove(3, 1);
    expect(store.items.map((item) => [item.title, item.index])).toEqual([
      ['S1', 0],
      ['S4', 1],
      ['S2', 2],
      ['S3', 3],
    ]);
  });

  it('applyMove drops a reload that read Kodi before the move', async () => {
    kodiQueue(rpc, [1, 2, 3, 4], 0);
    store.activate();
    await store.reload();
    let release!: () => void;
    rpc.respond(
      'Playlist.GetItems',
      () =>
        new Promise((resolve) => {
          release = () => resolve({ items: songs(1, 2, 3, 4) });
        }),
    );
    const stale = store.reload();
    await vi.advanceTimersByTimeAsync(0);
    store.applyMove(3, 1);
    release();
    await stale;
    expect(store.items.map((item) => item.title)).toEqual(['S1', 'S4', 'S2', 'S3']);
  });

  it('applyMove cancels a reload scheduled before the move', async () => {
    kodiQueue(rpc, [1, 2, 3, 4], 0);
    store.activate();
    await store.reload();
    rpc.reset();
    store.scheduleReload();
    store.applyMove(3, 1);
    await vi.advanceTimersByTimeAsync(QUEUE_RELOAD_DEBOUNCE_MS);
    expect(loads(rpc)).toBe(0);
    expect(store.items.map((item) => item.title)).toEqual(['S1', 'S4', 'S2', 'S3']);
  });

  it('applyMove drops the rerun a notification queued during an in-flight load', async () => {
    kodiQueue(rpc, [1, 2, 3, 4], 0);
    store.activate();
    await store.reload();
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
    const inFlight = store.reload();
    await vi.advanceTimersByTimeAsync(0);
    void store.reload();
    store.applyMove(3, 1);
    release();
    await inFlight;
    await vi.advanceTimersByTimeAsync(0);
    expect(loads(rpc)).toBe(1);
    expect(store.items.map((item) => item.title)).toEqual(['S1', 'S4', 'S2', 'S3']);
  });

  it('applyMove ignores negative indexes', async () => {
    kodiQueue(rpc, [1, 2, 3], 0);
    store.activate();
    await store.reload();
    store.applyMove(-1, 1);
    store.applyMove(1, -1);
    expect(store.items.map((item) => item.title)).toEqual(['S1', 'S2', 'S3']);
  });

  it('warns once per failure streak while polling', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    let offline = true;
    rpc.respond('Player.GetActivePlayers', () =>
      offline
        ? Promise.reject(new Error('offline'))
        : Promise.resolve([{ playerid: 0, playertype: 'internal', type: 'audio' }]),
    );
    rpc.respond('Player.GetProperties', { position: 0 });
    rpc.respond('Playlist.GetItems', { items: songs(1) });
    store.setPolling(true);
    store.activate();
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
