import { flushSync } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vite-plus/test';
import { KodiApi } from '../../../src/lib/kodi/api/api';
import {
  MEDIA_SESSION_STORAGE_KEY,
  MediaSessionBridge,
} from '../../../src/lib/media-session/media-session.svelte';
import type { PlaybackService } from '../../../src/lib/playback/playback-service';
import { PlayerStore } from '../../../src/lib/player/player-store.svelte';
import { FakeRpc } from '../../helpers/fake-rpc';

const t = (minutes: number, seconds: number) => ({ hours: 0, minutes, seconds, milliseconds: 0 });

class FakeMediaSession {
  metadata: { title: string; artist: string; album: string; artwork: unknown[] } | null = null;
  playbackState: MediaSessionPlaybackState = 'none';
  readonly handlers = new Map<MediaSessionAction, MediaSessionActionHandler>();
  readonly setPositionState = vi.fn();

  setActionHandler(action: MediaSessionAction, handler: MediaSessionActionHandler | null): void {
    if (handler) this.handlers.set(action, handler);
    else this.handlers.delete(action);
  }

  trigger(action: MediaSessionAction, details: Partial<MediaSessionActionDetails> = {}): void {
    this.handlers.get(action)?.({ action, ...details });
  }
}

function kodiPlaying(rpc: FakeRpc, speed = 1) {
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
    speed,
    time: t(1, 0),
    totaltime: t(3, 50),
    position: 0,
    shuffled: false,
    repeat: 'off',
    playlistid: 0,
  });
}

describe('MediaSessionBridge', () => {
  let session: FakeMediaSession;
  let rpc: FakeRpc;
  let player: PlayerStore;
  let playback: Record<'togglePause' | 'next' | 'previous' | 'seek', ReturnType<typeof vi.fn>>;
  let audioPlaying: boolean;
  let play: Mock<() => Promise<void>>;
  const stops: Array<() => void> = [];

  beforeEach(() => {
    vi.useFakeTimers({ now: 1_000_000 });
    session = new FakeMediaSession();
    Object.defineProperty(navigator, 'mediaSession', { value: session, configurable: true });
    vi.stubGlobal(
      'MediaMetadata',
      class {
        constructor(init: MediaMetadataInit) {
          Object.assign(this, init);
        }
      },
    );
    audioPlaying = false;
    play = vi.fn(async () => {
      audioPlaying = true;
    });
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(play);
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {
      audioPlaying = false;
    });
    vi.spyOn(HTMLMediaElement.prototype, 'paused', 'get').mockImplementation(() => !audioPlaying);
    rpc = new FakeRpc();
    player = new PlayerStore(new KodiApi(rpc));
    stops.push(player.start());
    playback = {
      togglePause: vi.fn(async () => {}),
      next: vi.fn(async () => {}),
      previous: vi.fn(async () => {}),
      seek: vi.fn(async () => {}),
    };
  });

  afterEach(() => {
    for (const stop of stops.splice(0)) stop();
    delete (navigator as { mediaSession?: unknown }).mediaSession;
    localStorage.removeItem(MEDIA_SESSION_STORAGE_KEY);
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  function startBridge(): MediaSessionBridge {
    const bridge = new MediaSessionBridge(window, {
      player,
      playback: playback as unknown as PlaybackService,
      artwork: (item) => (item.artwork ? `/image/${item.artwork}` : undefined),
    });
    stops.push(bridge.start());
    flushSync();
    return bridge;
  }

  async function settle(): Promise<void> {
    flushSync();
    await vi.advanceTimersByTimeAsync(0);
    flushSync();
  }

  it('is unavailable and inert in a browser without the Media Session API', () => {
    delete (navigator as { mediaSession?: unknown }).mediaSession;
    const bridge = startBridge();
    bridge.setEnabled(true);
    expect(bridge.available).toBe(false);
    expect(bridge.enabled).toBe(false);
    expect(localStorage.getItem(MEDIA_SESSION_STORAGE_KEY)).toBeNull();
  });

  it('stays off until enabled', async () => {
    kodiPlaying(rpc);
    await player.resync();
    const bridge = startBridge();
    await settle();
    expect(bridge.enabled).toBe(false);
    expect(session.handlers.size).toBe(0);
    expect(session.metadata).toBeNull();
    expect(play).not.toHaveBeenCalled();
  });

  it('mirrors the playing track and plays the silent loop', async () => {
    localStorage.setItem(MEDIA_SESSION_STORAGE_KEY, '1');
    startBridge();
    kodiPlaying(rpc);
    await player.resync();
    await settle();
    expect(session.metadata).toEqual({
      title: 'Dancing Queen',
      artist: 'ABBA',
      album: 'Arrival',
      artwork: [{ src: '/image/image://cover/' }],
    });
    expect(session.playbackState).toBe('playing');
    expect(session.setPositionState).toHaveBeenLastCalledWith({
      duration: 230,
      position: 60,
      playbackRate: 1,
    });
    expect(audioPlaying).toBe(true);
  });

  it('pauses the loop when Kodi pauses and clears the session when Kodi stops', async () => {
    localStorage.setItem(MEDIA_SESSION_STORAGE_KEY, '1');
    startBridge();
    kodiPlaying(rpc);
    await player.resync();
    await settle();

    rpc.emit('Player.OnPause', { item: {}, player: { playerid: 0, speed: 0 } });
    kodiPlaying(rpc, 0);
    await settle();
    expect(session.playbackState).toBe('paused');
    expect(audioPlaying).toBe(false);

    rpc.emit('Player.OnStop', { item: {}, end: true });
    rpc.respond('Player.GetActivePlayers', []);
    await vi.advanceTimersByTimeAsync(2_000);
    await settle();
    expect(session.metadata).toBeNull();
    expect(session.playbackState).toBe('none');
  });

  it('sends media actions to Kodi', async () => {
    localStorage.setItem(MEDIA_SESSION_STORAGE_KEY, '1');
    startBridge();
    kodiPlaying(rpc);
    await player.resync();
    await settle();

    session.trigger('play');
    expect(playback.togglePause).not.toHaveBeenCalled();
    session.trigger('pause');
    expect(playback.togglePause).toHaveBeenCalledTimes(1);
    session.trigger('nexttrack');
    session.trigger('previoustrack');
    session.trigger('seekto', { seekTime: 90 });
    expect(playback.next).toHaveBeenCalledTimes(1);
    expect(playback.previous).toHaveBeenCalledTimes(1);
    expect(playback.seek).toHaveBeenCalledWith(90);
    expect(session.handlers.has('seekforward')).toBe(false);
  });

  it('clears handlers and stops the loop when disabled', async () => {
    const bridge = startBridge();
    bridge.setEnabled(true);
    kodiPlaying(rpc);
    await player.resync();
    await settle();
    expect(audioPlaying).toBe(true);

    bridge.setEnabled(false);
    await settle();
    expect(session.handlers.size).toBe(0);
    expect(session.metadata).toBeNull();
    expect(audioPlaying).toBe(false);
    expect(localStorage.getItem(MEDIA_SESSION_STORAGE_KEY)).toBeNull();
  });

  it('retries a refused start on the next tap, then stops touching audio on taps', async () => {
    localStorage.setItem(MEDIA_SESSION_STORAGE_KEY, '1');
    play.mockRejectedValueOnce(new DOMException('no gesture', 'NotAllowedError'));
    startBridge();
    kodiPlaying(rpc);
    await player.resync();
    await settle();
    expect(audioPlaying).toBe(false);

    document.body.click();
    await settle();
    expect(audioPlaying).toBe(true);

    rpc.emit('Player.OnPause', { item: {}, player: { playerid: 0, speed: 0 } });
    kodiPlaying(rpc, 0);
    await settle();
    const calls = play.mock.calls.length;
    document.body.click();
    await settle();
    expect(play.mock.calls.length).toBe(calls);
    expect(audioPlaying).toBe(false);
  });
});
