import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { KodiApi } from '../../../src/lib/kodi/api/api';
import {
  PlayerStore,
  POLL_INTERVAL_MS,
  RESYNC_INTERVAL_MS,
} from '../../../src/lib/player/player-store.svelte';
import { positionAt } from '../../../src/lib/player/position';
import { FakeRpc } from '../../helpers/fake-rpc';

const t = (minutes: number, seconds: number) => ({ hours: 0, minutes, seconds, milliseconds: 0 });

function kodiPlaying(rpc: FakeRpc, properties: Record<string, unknown> = {}) {
  rpc.respond('Player.GetActivePlayers', [{ playerid: 0, playertype: 'internal', type: 'audio' }]);
  rpc.respond('Application.GetProperties', { volume: 80, muted: false });
  rpc.respond('Player.GetItem', {
    item: {
      id: 42,
      type: 'song',
      label: 'Dancing Queen',
      title: 'Dancing Queen',
      displayartist: 'ABBA',
      album: 'Arrival',
      albumid: 7,
      duration: 230,
      thumbnail: 'image://cover/',
    },
  });
  rpc.respond('Player.GetProperties', {
    speed: 1,
    time: t(1, 0),
    totaltime: t(3, 50),
    position: 0,
    shuffled: false,
    repeat: 'off',
    playlistid: 0,
    ...properties,
  });
}

function kodiIdle(rpc: FakeRpc) {
  rpc.respond('Player.GetActivePlayers', []);
  rpc.respond('Application.GetProperties', { volume: 80, muted: true });
}

describe('PlayerStore', () => {
  let rpc: FakeRpc;
  let store: PlayerStore;
  let stop: () => void;

  beforeEach(() => {
    vi.useFakeTimers({ now: 1_000_000 });
    rpc = new FakeRpc();
    store = new PlayerStore(new KodiApi(rpc));
    stop = store.start();
  });

  afterEach(() => {
    stop();
    vi.useRealTimers();
  });

  it('resync() populates item, state, clock and volume', async () => {
    kodiPlaying(rpc);
    await store.resync();
    expect(store.playerId).toBe(0);
    expect(store.item).toEqual({
      trackId: 'k:42',
      title: 'Dancing Queen',
      artist: 'ABBA',
      album: 'Arrival',
      albumId: 'k:7',
      artwork: 'image://cover/',
    });
    expect(store.playing).toBe(true);
    expect(store.clock).toEqual({ base: 60, at: 1_000_000, playing: true, duration: 230 });
    expect(store.volume).toBe(80);
  });

  it('resync() clears state when nothing plays', async () => {
    kodiPlaying(rpc);
    await store.resync();
    kodiIdle(rpc);
    await store.resync();
    expect(store.item).toBeNull();
    expect(store.playerId).toBeNull();
    expect(store.playing).toBe(false);
    expect(store.muted).toBe(true);
  });

  it('coalesces concurrent resyncs into at most one follow-up', async () => {
    kodiPlaying(rpc);
    await Promise.all([store.resync(), store.resync(), store.resync()]);
    expect(rpc.methods().filter((m) => m === 'Player.GetActivePlayers')).toHaveLength(2);
  });

  it('OnPause freezes the clock immediately', async () => {
    kodiPlaying(rpc);
    await store.resync();
    vi.advanceTimersByTime(5000);
    kodiPlaying(rpc, { speed: 0, time: t(1, 5) });
    rpc.emit('Player.OnPause', {
      item: { id: 42, type: 'song' },
      player: { playerid: 0, speed: 0 },
    });
    expect(store.playing).toBe(false);
    expect(positionAt(store.clock, Date.now() + 60_000)).toBe(65);
  });

  it('OnSeek moves the clock base', async () => {
    kodiPlaying(rpc);
    await store.resync();
    rpc.emit('Player.OnSeek', {
      item: { id: 42, type: 'song' },
      player: { playerid: 0, speed: 1, time: t(2, 0), seekoffset: t(1, 0) },
    });
    expect(store.clock.base).toBe(120);
    expect(store.clock.at).toBe(Date.now());
  });

  it('OnPlay triggers a resync', async () => {
    kodiPlaying(rpc);
    rpc.emit('Player.OnPlay', {
      item: { id: 42, type: 'song' },
      player: { playerid: 0, speed: 1 },
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(store.item?.title).toBe('Dancing Queen');
  });

  it('OnStop clears the item', async () => {
    kodiPlaying(rpc);
    await store.resync();
    rpc.emit('Player.OnStop', { end: true, item: { id: 42, type: 'song' } });
    expect(store.item).toBeNull();
    expect(store.playing).toBe(false);
  });

  it('OnPropertyChanged updates shuffle and repeat', () => {
    rpc.emit('Player.OnPropertyChanged', { player: { playerid: 0 }, property: { shuffled: true } });
    rpc.emit('Player.OnPropertyChanged', { player: { playerid: 0 }, property: { repeat: 'all' } });
    expect(store.shuffled).toBe(true);
    expect(store.repeat).toBe('all');
  });

  it('Application.OnVolumeChanged updates volume and mute', () => {
    rpc.emit('Application.OnVolumeChanged', { volume: 30, muted: true });
    expect(store.volume).toBe(30);
    expect(store.muted).toBe(true);
  });

  it('resyncs periodically', async () => {
    kodiIdle(rpc);
    await vi.advanceTimersByTimeAsync(RESYNC_INTERVAL_MS);
    expect(rpc.methods()).toContain('Player.GetActivePlayers');
  });

  it('polls every 2 s when polling is enabled, and stops when disabled', async () => {
    kodiIdle(rpc);
    store.setPolling(true);
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS * 3);
    const polled = rpc.methods().filter((m) => m === 'Player.GetActivePlayers').length;
    expect(polled).toBe(3);
    store.setPolling(false);
    rpc.reset();
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS * 3);
    expect(rpc.methods()).toEqual([]);
  });

  it('maps non-song items without a track id', async () => {
    kodiPlaying(rpc);
    rpc.respond('Player.GetItem', { item: { type: 'unknown', label: 'Radio Stream' } });
    await store.resync();
    expect(store.item).toMatchObject({ trackId: null, title: 'Radio Stream', albumId: null });
  });
});
