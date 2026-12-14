import type { KodiApi } from '../kodi/api/api';
import type { Track } from '../library/types';
import { CommandQueue } from './command-queue';
import { startTracks } from './start-tracks';
import { DEFAULT_VOLUME_MODE, type VolumeMode } from './volume-mode';

export type RepeatMode = 'off' | 'all' | 'one';

export function nextRepeat(current: RepeatMode): RepeatMode {
  if (current === 'off') return 'all';
  if (current === 'all') return 'one';
  return 'off';
}

export class PlaybackService {
  readonly #api: KodiApi;
  readonly #activePlayerId: () => number | null;
  readonly #volumeMode: VolumeMode;
  readonly #commands: CommandQueue;

  constructor(
    api: KodiApi,
    options: {
      activePlayerId: () => number | null;
      volumeMode?: VolumeMode;
      commands?: CommandQueue;
    },
  ) {
    this.#api = api;
    this.#activePlayerId = options.activePlayerId;
    this.#volumeMode = options.volumeMode ?? DEFAULT_VOLUME_MODE;
    this.#commands = options.commands ?? new CommandQueue();
  }

  /** Overlapping calls (a double tap) run one after another, so the last call's tracks win. */
  playTracks(
    tracks: readonly Track[],
    startIndex = 0,
    options: { shuffled?: boolean } = {},
  ): Promise<void> {
    return this.#commands.run(() =>
      startTracks(this.#api, tracks, startIndex, options.shuffled ?? false),
    );
  }

  togglePause(): Promise<void> {
    return this.#withPlayer((id) => this.#api.playPause(id));
  }

  next(): Promise<void> {
    return this.#withPlayer((id) => this.#api.goTo(id, 'next'));
  }

  previous(): Promise<void> {
    return this.#withPlayer((id) => this.#api.goTo(id, 'previous'));
  }

  seek(seconds: number): Promise<void> {
    return this.#withPlayer((id) => this.#api.seek(id, seconds));
  }

  setShuffle(on: boolean): Promise<void> {
    return this.#withPlayer((id) => this.#api.setShuffle(id, on));
  }

  cycleRepeat(current: RepeatMode): Promise<void> {
    return this.#withPlayer((id) => this.#api.setRepeat(id, nextRepeat(current)));
  }

  async volumeUp(): Promise<void> {
    if (this.#volumeMode === 'action') await this.#api.executeAction('volumeup');
    else await this.#api.setVolume('increment');
  }

  async volumeDown(): Promise<void> {
    if (this.#volumeMode === 'action') await this.#api.executeAction('volumedown');
    else await this.#api.setVolume('decrement');
  }

  async setVolume(level: number): Promise<void> {
    await this.#api.setVolume(level);
  }

  async toggleMute(): Promise<void> {
    if (this.#volumeMode === 'action') await this.#api.executeAction('mute');
    else await this.#api.setMute('toggle');
  }

  async #withPlayer(command: (playerid: number) => Promise<unknown>): Promise<void> {
    let playerid = this.#activePlayerId();
    if (playerid === null) {
      const players = await this.#api.getActivePlayers();
      playerid = players.find((player) => player.type === 'audio')?.playerid ?? null;
    }
    if (playerid !== null) await command(playerid);
  }
}
