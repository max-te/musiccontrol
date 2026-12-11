import type { PlaybackService } from '../playback/playback-service';
import type { NowPlaying } from '../player/now-playing';
import type { PlayerStore } from '../player/player-store.svelte';
import { positionAt } from '../player/position';
import silenceUrl from './silence.mp3';

export const MEDIA_SESSION_STORAGE_KEY = 'mc.mediaSession';

/** Events that count as a user gesture, so audio may start in their handlers. */
const GESTURES = ['click', 'touchend', 'keydown'] as const;

/**
 * Lets media keys, headset buttons and the lock screen control Kodi.
 *
 * Browsers route these controls only to a page that plays media itself. The audio comes out of
 * Kodi, so the bridge plays a silent loop on this device while Kodi plays.
 */
export class MediaSessionBridge {
  readonly available: boolean;
  enabled = $state(false);

  readonly #win: Window;
  readonly #player: PlayerStore;
  readonly #playback: PlaybackService;
  readonly #artwork: (item: NowPlaying) => string | undefined;
  #audio: HTMLAudioElement | null = null;
  #wantsAudio = false;
  #unlocked = false;

  constructor(
    win: Window,
    options: {
      player: PlayerStore;
      playback: PlaybackService;
      artwork: (item: NowPlaying) => string | undefined;
    },
  ) {
    this.#win = win;
    this.#player = options.player;
    this.#playback = options.playback;
    this.#artwork = options.artwork;
    this.available = 'mediaSession' in win.navigator;
    this.enabled = this.available && win.localStorage.getItem(MEDIA_SESSION_STORAGE_KEY) === '1';
  }

  /** Call from the input handler: iOS allows audio to start only during a user gesture. */
  setEnabled(on: boolean): void {
    if (!this.available) return;
    this.enabled = on;
    if (on) {
      this.#win.localStorage.setItem(MEDIA_SESSION_STORAGE_KEY, '1');
      this.#unlockAudio();
    } else {
      this.#win.localStorage.removeItem(MEDIA_SESSION_STORAGE_KEY);
    }
  }

  start(): () => void {
    if (!this.available) return () => {};
    const document = this.#win.document;
    const onGesture = () => this.#unlockAudio();
    for (const type of GESTURES) document.addEventListener(type, onGesture, true);
    const stopEffects = $effect.root(() => {
      $effect(() => {
        if (!this.enabled) return;
        this.#registerHandlers();
        return () => this.#reset();
      });
      $effect(() => {
        if (this.enabled) this.#mirror();
      });
    });
    return () => {
      for (const type of GESTURES) document.removeEventListener(type, onGesture, true);
      stopEffects();
    };
  }

  get #session(): MediaSession {
    return this.#win.navigator.mediaSession;
  }

  #registerHandlers(): void {
    const session = this.#session;
    const handle = (
      action: MediaSessionAction,
      command: (details: MediaSessionActionDetails) => Promise<void>,
    ) => {
      session.setActionHandler(action, (details) => {
        command(details).catch((error: unknown) =>
          console.warn(`Media session ${action} failed`, error),
        );
      });
    };
    const player = this.#player;
    const playback = this.#playback;
    handle('play', async () => {
      if (!player.playing) await playback.togglePause();
    });
    handle('pause', async () => {
      if (player.playing) await playback.togglePause();
    });
    handle('nexttrack', () => playback.next());
    handle('previoustrack', () => playback.previous());
    // No seekbackward/seekforward, because iOS would show them in place of the track buttons.
    handle('seekto', async ({ seekTime }) => {
      if (seekTime !== undefined) await playback.seek(seekTime);
    });
  }

  #mirror(): void {
    const { item, playing, clock } = this.#player;
    const session = this.#session;
    this.#setAudio(item !== null && playing);
    if (item === null) {
      session.metadata = null;
      session.playbackState = 'none';
      session.setPositionState?.();
      return;
    }
    const artwork = this.#artwork(item);
    session.metadata = new MediaMetadata({
      title: item.title,
      artist: item.artist,
      album: item.album,
      artwork: artwork ? [{ src: artwork }] : [],
    });
    session.playbackState = playing ? 'playing' : 'paused';
    if (clock.duration > 0) {
      session.setPositionState?.({
        duration: clock.duration,
        position: positionAt(clock, Date.now()),
        playbackRate: 1,
      });
    } else {
      session.setPositionState?.();
    }
  }

  #reset(): void {
    const session = this.#session;
    for (const action of ['play', 'pause', 'nexttrack', 'previoustrack', 'seekto'] as const) {
      session.setActionHandler(action, null);
    }
    session.metadata = null;
    session.playbackState = 'none';
    this.#setAudio(false);
  }

  #setAudio(playing: boolean): void {
    this.#wantsAudio = playing;
    if (playing) void this.#play();
    else this.#audio?.pause();
  }

  /**
   * Starts the loop during a gesture, and stops it again if Kodi is not playing. iOS then allows
   * later play() calls without a gesture. Each start pauses other apps' audio on iOS, so this
   * runs only until the first success, or when an earlier play() was refused.
   */
  #unlockAudio(): void {
    if (!this.enabled) return;
    const refused = this.#wantsAudio && this.#audio?.paused === true;
    if (!this.#unlocked || refused) void this.#play();
  }

  async #play(): Promise<void> {
    const audio = this.#loop();
    try {
      await audio.play();
    } catch {
      // Without a user gesture play() is refused; the next tap or key press retries.
      return;
    }
    this.#unlocked = true;
    if (!this.#wantsAudio) audio.pause();
  }

  #loop(): HTMLAudioElement {
    if (!this.#audio) {
      this.#audio = this.#win.document.createElement('audio');
      this.#audio.src = silenceUrl;
      this.#audio.loop = true;
    }
    return this.#audio;
  }
}
