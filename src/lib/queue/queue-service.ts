import type { KodiApi } from '../kodi/api/api';
import { kodiNumericId, type TrackId } from '../library/ids';
import type { Track } from '../library/types';
import type { CommandQueue } from '../playback/command-queue';
import { songIdsOf, startTracks } from '../playback/start-tracks';

/** A queue edit the app refuses (e.g. touching the playing song). */
export class QueueCommandError extends Error {}

type Options = {
  commands: CommandQueue;
  activePlayerId: () => number | null;
  /** Called once each command settles, so the queue view can reload. */
  onChanged?: () => void;
};

export class QueueService {
  readonly #api: KodiApi;
  readonly #commands: CommandQueue;
  readonly #activePlayerId: () => number | null;
  readonly #onChanged: (() => void) | undefined;

  constructor(api: KodiApi, options: Options) {
    this.#api = api;
    this.#commands = options.commands;
    this.#activePlayerId = options.activePlayerId;
    this.#onChanged = options.onChanged;
  }

  /** Inserts after the playing song; starts playback when nothing plays. */
  playNext(tracks: readonly Track[]): Promise<void> {
    if (tracks.length === 0) return Promise.resolve();
    return this.#run(async () => {
      const songids = songIdsOf(tracks);
      const playerid = await this.#audioPlayer();
      if (playerid === null) return startTracks(this.#api, tracks);
      const { position } = await this.#api.getPlayerProperties(playerid);
      await this.#api.playlistInsert(Math.max(position, -1) + 1, songids);
    });
  }

  /** Appends to the queue; starts playback when nothing plays. */
  addToQueue(tracks: readonly Track[]): Promise<void> {
    if (tracks.length === 0) return Promise.resolve();
    return this.#run(async () => {
      const songids = songIdsOf(tracks);
      const playerid = await this.#audioPlayer();
      if (playerid === null) return startTracks(this.#api, tracks);
      await this.#api.playlistAddSongs(songids);
    });
  }

  jumpTo(index: number): Promise<void> {
    return this.#run(async () => {
      const playerid = await this.#audioPlayer();
      if (playerid !== null) await this.#api.goToIndex(playerid, index);
    });
  }

  remove(index: number): Promise<void> {
    return this.#run(async () => {
      const playerid = await this.#audioPlayer();
      if (playerid === null) return;
      const { position } = await this.#api.getPlayerProperties(playerid);
      if (index === position) throw new QueueCommandError('The playing song cannot be removed');
      await this.#api.playlistRemove(index);
    });
  }

  /** Removes the songs after the playing one and keeps the songs before it. */
  clearUpcoming(): Promise<void> {
    return this.#run(async () => {
      const playerid = await this.#audioPlayer();
      if (playerid === null) return;
      const [{ position }, size] = await Promise.all([
        this.#api.getPlayerProperties(playerid),
        this.#api.playlistSize(),
      ]);
      // Removing the last song first keeps the remaining indices valid.
      for (let index = size - 1; index > position; index--) {
        await this.#api.playlistRemove(index);
      }
    });
  }

  /** Stops playback and empties the queue, the current song included. */
  clear(): Promise<void> {
    return this.#run(async () => {
      // Playlist.Clear alone leaves the current song loaded in the player.
      const playerid = await this.#audioPlayer();
      if (playerid !== null) await this.#api.stop(playerid);
      await this.#api.playlistClear();
    });
  }

  /** Moves an upcoming song so it ends up at playlist index `to`. */
  move(from: number, to: number, trackId: TrackId | null): Promise<void> {
    if (from === to) return Promise.resolve();
    return this.#run(async () => {
      const playerid = await this.#audioPlayer();
      if (playerid === null) return;
      const { position } = await this.#api.getPlayerProperties(playerid);
      if (from <= position || to <= position) {
        throw new QueueCommandError('Only upcoming songs can be moved');
      }
      const songid = trackId === null ? null : kodiNumericId(trackId);
      if (Math.abs(from - to) === 1 || songid === null) {
        const step = to > from ? 1 : -1;
        for (let index = from; index !== to; index += step) {
          await this.#api.playlistSwap(index, index + step);
        }
        return;
      }
      await this.#api.playlistRemove(from);
      await this.#api.playlistInsert(to, [songid]);
    });
  }

  startPartyMode(): Promise<void> {
    return this.#run(async () => {
      await this.#api.startPartyMode();
    });
  }

  stopPartyMode(): Promise<void> {
    return this.#run(async () => {
      const playerid = await this.#audioPlayer();
      if (playerid !== null) await this.#api.setPartyMode(playerid, false);
    });
  }

  #run(command: () => Promise<void>): Promise<void> {
    return this.#commands.run(command).finally(() => this.#onChanged?.());
  }

  async #audioPlayer(): Promise<number | null> {
    const known = this.#activePlayerId();
    if (known !== null) return known;
    const players = await this.#api.getActivePlayers();
    return players.find((player) => player.type === 'audio')?.playerid ?? null;
  }
}
