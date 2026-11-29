import type { KodiApi } from '../kodi/api/api';
import { fromKodiTime } from '../kodi/api/types';
import type { RepeatMode } from '../playback/playback-service';
import { mapNowPlaying, type NowPlaying } from './now-playing';
import { positionAt, type PositionClock } from './position';

export const RESYNC_INTERVAL_MS = 15_000;
const MAX_RESYNC_PASSES = 3;
export const POLL_INTERVAL_MS = 2_000;

const IDLE_CLOCK: PositionClock = { base: 0, at: 0, playing: false, duration: 0 };

export class PlayerStore {
  playerId = $state<number | null>(null);
  item = $state<NowPlaying | null>(null);
  playing = $state(false);
  clock = $state<PositionClock>(IDLE_CLOCK);
  shuffled = $state(false);
  repeat = $state<RepeatMode>('off');
  partyMode = $state(false);
  muted = $state(false);
  volume = $state(100);

  readonly #api: KodiApi;
  #resyncing: Promise<void> | null = null;
  #again = false;
  #epoch = 0;
  #warned = false;
  #stopStart: (() => void) | null = null;
  #pollTimer: ReturnType<typeof setInterval> | undefined;

  constructor(api: KodiApi) {
    this.#api = api;
  }

  start(): () => void {
    if (this.#stopStart) return this.#stopStart;
    const api = this.#api;
    const unsubscribe = [
      api.on('Player.OnPlay', (data) => this.#onPlaying(data.player.playerid, data.player.speed)),
      api.on('Player.OnResume', (data) => this.#onPlaying(data.player.playerid, data.player.speed)),
      api.on('Player.OnAVStart', (data) =>
        this.#onPlaying(data.player.playerid, data.player.speed),
      ),
      api.on('Player.OnPause', (data) => this.#onPause(data.player.playerid)),
      api.on('Player.OnStop', () => {
        this.#epoch++;
        this.#clear();
      }),
      api.on('Player.OnSeek', (data) => {
        this.#epoch++;
        this.clock = { ...this.clock, base: fromKodiTime(data.player.time), at: Date.now() };
      }),
      api.on('Player.OnPropertyChanged', (data) => {
        this.#epoch++;
        if (data.property.shuffled !== undefined) this.shuffled = data.property.shuffled;
        if (data.property.repeat !== undefined) this.repeat = data.property.repeat;
        if (data.property.partymode !== undefined) this.partyMode = data.property.partymode;
      }),
      api.on('Application.OnVolumeChanged', (data) => {
        this.#epoch++;
        this.volume = data.volume;
        this.muted = data.muted;
      }),
    ];
    const interval = setInterval(() => this.#background(), RESYNC_INTERVAL_MS);
    this.#stopStart = () => {
      this.#epoch++;
      this.#stopStart = null;
      for (const off of unsubscribe) off();
      clearInterval(interval);
      this.setPolling(false);
    };
    return this.#stopStart;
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
      for (let pass = 1; ; pass++) {
        this.#again = false;
        await this.#doResync(pass >= MAX_RESYNC_PASSES);
        if (!this.#again) break;
      }
    })().finally(() => {
      this.#resyncing = null;
    });
    return this.#resyncing;
  }

  async #doResync(lastPass: boolean): Promise<void> {
    const epoch = this.#epoch;
    const stale = () => !lastPass && this.#epoch !== epoch;
    const [players, app] = await Promise.all([
      this.#api.getActivePlayers(),
      this.#api.getApplicationProperties(),
    ]);
    const audio = players.find((player) => player.type === 'audio');
    if (!audio) {
      if (stale()) {
        this.#again = true;
        return;
      }
      this.volume = app.volume;
      this.muted = app.muted;
      this.#clear();
      return;
    }
    const at = Date.now();
    const [item, properties] = await Promise.all([
      this.#api.getPlayerItem(audio.playerid),
      this.#api.getPlayerProperties(audio.playerid),
    ]);
    if (stale()) {
      this.#again = true;
      return;
    }
    const playing = properties.speed !== 0;
    this.volume = app.volume;
    this.muted = app.muted;
    this.playerId = audio.playerid;
    this.item = mapNowPlaying(item);
    this.playing = playing;
    this.shuffled = properties.shuffled;
    this.repeat = properties.repeat;
    this.partyMode = properties.partymode ?? false;
    this.clock = {
      base: fromKodiTime(properties.time),
      at,
      playing,
      duration: fromKodiTime(properties.totaltime) || item.duration || 0,
    };
  }

  #onPlaying(playerid: number, speed: number): void {
    this.#epoch++;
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
    this.#epoch++;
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
    this.partyMode = false;
    this.clock = IDLE_CLOCK;
  }

  #background(): void {
    // Warn on the first failure in a row only, so an outage does not flood the console.
    void this.resync().then(
      () => (this.#warned = false),
      (error: unknown) => {
        if (this.#warned) return;
        this.#warned = true;
        console.warn('Player resync failed', error);
      },
    );
  }
}
