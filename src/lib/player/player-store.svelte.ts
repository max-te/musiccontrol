import type { KodiApi } from '../kodi/api/api';
import { fromKodiTime } from '../kodi/api/types';
import type { RepeatMode } from '../playback/playback-service';
import { mapNowPlaying, type NowPlaying } from './now-playing';
import { positionAt, type PositionClock } from './position';

export const RESYNC_INTERVAL_MS = 15_000;
export const POLL_INTERVAL_MS = 2_000;

const IDLE_CLOCK: PositionClock = { base: 0, at: 0, playing: false, duration: 0 };

function logBackground(error: unknown): void {
  console.warn('Player resync failed', error);
}

export class PlayerStore {
  playerId = $state<number | null>(null);
  item = $state<NowPlaying | null>(null);
  playing = $state(false);
  clock = $state<PositionClock>(IDLE_CLOCK);
  shuffled = $state(false);
  repeat = $state<RepeatMode>('off');
  muted = $state(false);
  volume = $state(100);

  readonly #api: KodiApi;
  #resyncing: Promise<void> | null = null;
  #again = false;
  #pollTimer: ReturnType<typeof setInterval> | undefined;

  constructor(api: KodiApi) {
    this.#api = api;
  }

  start(): () => void {
    const api = this.#api;
    const unsubscribe = [
      api.on('Player.OnPlay', (data) => this.#onPlaying(data.player.playerid, data.player.speed)),
      api.on('Player.OnResume', (data) => this.#onPlaying(data.player.playerid, data.player.speed)),
      api.on('Player.OnAVStart', (data) =>
        this.#onPlaying(data.player.playerid, data.player.speed),
      ),
      api.on('Player.OnPause', (data) => this.#onPause(data.player.playerid)),
      api.on('Player.OnStop', () => this.#clear()),
      api.on('Player.OnSeek', (data) => {
        this.clock = { ...this.clock, base: fromKodiTime(data.player.time), at: Date.now() };
      }),
      api.on('Player.OnPropertyChanged', (data) => {
        if (data.property.shuffled !== undefined) this.shuffled = data.property.shuffled;
        if (data.property.repeat !== undefined) this.repeat = data.property.repeat;
      }),
      api.on('Application.OnVolumeChanged', (data) => {
        this.volume = data.volume;
        this.muted = data.muted;
      }),
    ];
    const interval = setInterval(() => this.#background(), RESYNC_INTERVAL_MS);
    return () => {
      for (const off of unsubscribe) off();
      clearInterval(interval);
      this.setPolling(false);
    };
  }

  setPolling(enabled: boolean): void {
    clearInterval(this.#pollTimer);
    this.#pollTimer = undefined;
    if (!enabled) return;
    this.#pollTimer = setInterval(() => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') {
        this.#background();
      }
    }, POLL_INTERVAL_MS);
  }

  resync(): Promise<void> {
    if (this.#resyncing) {
      this.#again = true;
      return this.#resyncing;
    }
    this.#resyncing = (async () => {
      do {
        this.#again = false;
        await this.#doResync();
      } while (this.#again);
    })().finally(() => {
      this.#resyncing = null;
    });
    return this.#resyncing;
  }

  async #doResync(): Promise<void> {
    const [players, app] = await Promise.all([
      this.#api.getActivePlayers(),
      this.#api.getApplicationProperties(),
    ]);
    this.volume = app.volume;
    this.muted = app.muted;
    const audio = players.find((player) => player.type === 'audio');
    if (!audio) {
      this.#clear();
      return;
    }
    const [item, properties] = await Promise.all([
      this.#api.getPlayerItem(audio.playerid),
      this.#api.getPlayerProperties(audio.playerid),
    ]);
    const playing = properties.speed !== 0;
    this.playerId = audio.playerid;
    this.item = mapNowPlaying(item);
    this.playing = playing;
    this.shuffled = properties.shuffled;
    this.repeat = properties.repeat;
    this.clock = {
      base: fromKodiTime(properties.time),
      at: Date.now(),
      playing,
      duration: fromKodiTime(properties.totaltime) || item.duration || 0,
    };
  }

  #onPlaying(playerid: number, speed: number): void {
    const now = Date.now();
    this.playerId = playerid;
    this.playing = speed !== 0;
    this.clock = {
      ...this.clock,
      base: positionAt(this.clock, now),
      at: now,
      playing: this.playing,
    };
    this.#background();
  }

  #onPause(playerid: number): void {
    const now = Date.now();
    this.playerId = playerid;
    this.playing = false;
    this.clock = { ...this.clock, base: positionAt(this.clock, now), at: now, playing: false };
    this.#background();
  }

  #clear(): void {
    this.playerId = null;
    this.item = null;
    this.playing = false;
    this.clock = IDLE_CLOCK;
  }

  #background(): void {
    void this.resync().catch(logBackground);
  }
}
