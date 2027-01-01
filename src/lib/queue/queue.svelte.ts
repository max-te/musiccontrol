import type { KodiApi } from '../kodi/api/api';
import { AUDIO_PLAYLIST_ID } from '../kodi/api/types';
import { kodiNumericId, type TrackId } from '../library/ids';
import type { ArtistRef, Track } from '../library/types';
import type { CommandQueue } from '../playback/command-queue';
import { playableItemsOf, startItems, type PlayableItem } from '../playback/start-tracks';
import { mapQueueItems } from './mappers';
import type { QueueItem } from './types';

export const QUEUE_RELOAD_DEBOUNCE_MS = 150;
export const QUEUE_POLL_INTERVAL_MS = 3_000;

export type QueueStatus = 'idle' | 'loading' | 'ready' | 'error';

/** A queue edit the app refuses (e.g. touching the playing song). */
export class QueueCommandError extends Error {}

type Options = {
  commands: CommandQueue;
  activePlayerId: () => number | null;
  /** Called when a command that can change player state settles, so PlayerStore can resync. */
  onPlayerChanged?: () => void;
  /** Resolves artists for library songs, whose playlist entries lack artist ids. */
  trackArtists?: (trackId: TrackId) => Promise<ArtistRef[]>;
};

/**
 * Mirrors Kodi's music playlist while at least one view is active and runs serialized edits
 * against it. Kodi stays the source of truth: every notification and settled command triggers a
 * debounced reload.
 */
export class Queue {
  items = $state.raw<QueueItem[]>([]);
  currentIndex = $state<number | null>(null);
  status = $state<QueueStatus>('idle');

  readonly #api: KodiApi;
  readonly #commands: CommandQueue;
  readonly #activePlayerId: () => number | null;
  readonly #onPlayerChanged: (() => void) | undefined;
  readonly #trackArtists: ((trackId: TrackId) => Promise<ArtistRef[]>) | undefined;
  // eslint-disable-next-line svelte/prefer-svelte-reactivity -- cache, not rendered state
  readonly #artistsByTrack = new Map<TrackId, ArtistRef[]>();
  #activations = 0;
  #generation = 0;
  #pendingCommands = 0;
  #unsubscribe: Array<() => void> = [];
  #debounce: ReturnType<typeof setTimeout> | undefined;
  #pollTimer: ReturnType<typeof setInterval> | undefined;
  #polling = false;
  #reloading: Promise<void> | null = null;
  #again = false;
  #warned = false;

  constructor(api: KodiApi, options: Options) {
    this.#api = api;
    this.#commands = options.commands;
    this.#activePlayerId = options.activePlayerId;
    this.#onPlayerChanged = options.onPlayerChanged;
    this.#trackArtists = options.trackArtists;
  }

  get upcoming(): QueueItem[] {
    return this.currentIndex === null ? [] : this.items.slice(this.currentIndex);
  }

  get active(): boolean {
    return this.#activations > 0;
  }

  activate(): () => void {
    this.#activations++;
    if (this.#activations === 1) this.#start();
    let done = false;
    return () => {
      if (done) return;
      done = true;
      this.#activations--;
      if (this.#activations === 0) this.#stop();
    };
  }

  setPolling(enabled: boolean): void {
    this.#polling = enabled;
    this.#syncPolling();
  }

  reload(): Promise<void> {
    if (!this.active || this.#pendingCommands > 0) return Promise.resolve();
    if (this.#reloading) {
      this.#again = true;
      return this.#reloading;
    }
    this.#reloading = (async () => {
      do {
        this.#again = false;
        await this.#load();
      } while (this.#again && this.active && this.#pendingCommands === 0);
    })().finally(() => {
      this.#reloading = null;
    });
    return this.#reloading;
  }

  /** Inserts after the playing song; starts playback when nothing plays. */
  playNextItems(items: readonly PlayableItem[]): Promise<void> {
    return this.#enqueueItems(items, async (playerid) => {
      const { position } = await this.#api.getPlayerProperties(playerid);
      await this.#api.playlistInsertItems(Math.max(position, -1) + 1, items);
    });
  }

  /** Inserts after the playing song; starts playback when nothing plays. */
  playNext(tracks: readonly Track[]): Promise<void> {
    return this.#enqueueTracks(tracks, (items) => this.playNextItems(items));
  }

  /** Appends to the queue; starts playback when nothing plays. */
  appendItems(items: readonly PlayableItem[]): Promise<void> {
    return this.#enqueueItems(items, async () => {
      await this.#api.playlistAddItems(items);
    });
  }

  /** Appends to the queue; starts playback when nothing plays. */
  append(tracks: readonly Track[]): Promise<void> {
    return this.#enqueueTracks(tracks, (items) => this.appendItems(items));
  }

  #enqueueItems(
    items: readonly PlayableItem[],
    whenPlaying: (playerid: number) => Promise<void>,
  ): Promise<void> {
    if (items.length === 0) return Promise.resolve();
    let started = false;
    return this.#run(
      async () => {
        const playerid = await this.#audioPlayer();
        if (playerid === null) {
          started = true;
          return startItems(this.#api, items);
        }
        await whenPlaying(playerid);
      },
      () => started,
    );
  }

  #enqueueTracks(
    tracks: readonly Track[],
    enqueue: (items: readonly PlayableItem[]) => Promise<void>,
  ): Promise<void> {
    if (tracks.length === 0) return Promise.resolve();
    try {
      return enqueue(playableItemsOf(tracks));
    } catch (error) {
      return Promise.reject(error);
    }
  }

  jumpTo(index: number): Promise<void> {
    return this.#run(async () => {
      const playerid = await this.#audioPlayer();
      if (playerid !== null) await this.#api.goToIndex(playerid, index);
    }, true);
  }

  remove(index: number): Promise<void> {
    return this.#run(async () => {
      const playerid = await this.#audioPlayer();
      if (playerid === null) return;
      const { position } = await this.#api.getPlayerProperties(playerid);
      if (index === position) throw new QueueCommandError('The playing song cannot be removed');
      await this.#api.playlistRemove(index);
    }, false);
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
    }, false);
  }

  /** Stops playback and empties the queue, the current song included. */
  clear(): Promise<void> {
    return this.#run(async () => {
      // Playlist.Clear alone leaves the current song loaded in the player.
      const playerid = await this.#audioPlayer();
      if (playerid !== null) await this.#api.stop(playerid);
      await this.#api.playlistClear();
    }, true);
  }

  /** Moves an upcoming song so it ends up at playlist index `to`. */
  move(from: number, to: number): Promise<void> {
    if (from === to) return Promise.resolve();
    const trackId = this.items[from]?.trackId ?? null;
    if (
      from >= 0 &&
      to >= 0 &&
      (this.currentIndex === null || (from > this.currentIndex && to > this.currentIndex))
    ) {
      this.#applyMove(from, to);
    }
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
    }, false);
  }

  startPartyMode(): Promise<void> {
    return this.#run(async () => {
      await this.#api.startPartyMode();
    }, true);
  }

  stopPartyMode(): Promise<void> {
    return this.#run(async () => {
      const playerid = await this.#audioPlayer();
      if (playerid !== null) await this.#api.setPartyMode(playerid, false);
    }, true);
  }

  #run(
    command: () => Promise<void>,
    affectsPlayer: boolean | (() => boolean) = false,
  ): Promise<void> {
    // Reloads that started earlier or fire mid-command would read stale or partial Kodi state.
    this.#pendingCommands++;
    this.#generation++;
    this.#again = false;
    clearTimeout(this.#debounce);
    this.#debounce = undefined;
    return this.#commands.run(command).finally(() => {
      this.#pendingCommands--;
      if (this.#pendingCommands === 0) this.#scheduleReload();
      const notify = typeof affectsPlayer === 'function' ? affectsPlayer() : affectsPlayer;
      if (notify) this.#onPlayerChanged?.();
    });
  }

  async #audioPlayer(): Promise<number | null> {
    return this.#activePlayerId() ?? (await this.#api.getAudioPlayerId());
  }

  #scheduleReload(): void {
    if (!this.active || this.#pendingCommands > 0) return;
    clearTimeout(this.#debounce);
    this.#debounce = setTimeout(() => {
      this.#debounce = undefined;
      this.#background();
    }, QUEUE_RELOAD_DEBOUNCE_MS);
  }

  #applyMove(from: number, to: number): void {
    const next = [...this.items];
    const [moved] = next.splice(from, 1);
    if (!moved) return;
    next.splice(to, 0, moved);
    this.items = next.map((item, index) => (item.index === index ? item : { ...item, index }));
  }

  #start(): void {
    const api = this.#api;
    const forMusic = (data: { playlistid: number }) => {
      if (data.playlistid === AUDIO_PLAYLIST_ID) this.#scheduleReload();
    };
    const any = () => this.#scheduleReload();
    this.#unsubscribe = [
      api.on('Playlist.OnAdd', forMusic),
      api.on('Playlist.OnRemove', forMusic),
      api.on('Playlist.OnClear', forMusic),
      api.on('Player.OnPlay', any),
      api.on('Player.OnStop', any),
      api.on('Player.OnPropertyChanged', any),
    ];
    this.status = 'loading';
    this.#syncPolling();
    this.#background();
  }

  #stop(): void {
    this.#generation++;
    for (const off of this.#unsubscribe) off();
    this.#unsubscribe = [];
    clearTimeout(this.#debounce);
    this.#debounce = undefined;
    this.#syncPolling();
    this.items = [];
    this.currentIndex = null;
    this.status = 'idle';
  }

  #syncPolling(): void {
    clearInterval(this.#pollTimer);
    this.#pollTimer = undefined;
    if (this.#polling && this.active) {
      this.#pollTimer = setInterval(() => {
        if (typeof document === 'undefined' || document.visibilityState === 'visible') {
          this.#background();
        }
      }, QUEUE_POLL_INTERVAL_MS);
    }
  }

  #background(): void {
    this.reload().then(
      () => (this.#warned = false),
      (error: unknown) => {
        // Polling while offline would otherwise warn every few seconds.
        if (this.#warned) return;
        this.#warned = true;
        console.warn('Queue reload failed', error);
      },
    );
  }

  async #load(): Promise<void> {
    const generation = this.#generation;
    const current = () => generation === this.#generation && this.#pendingCommands === 0;
    try {
      const playerid = await this.#api.getAudioPlayerId();
      if (playerid === null) {
        if (!current()) return;
        this.items = [];
        this.currentIndex = null;
        this.status = 'ready';
        return;
      }
      const [properties, items] = await Promise.all([
        this.#api.getPlayerProperties(playerid),
        this.#api.playlistGetItems(),
      ]);
      if (!current()) return;
      const mapped = mapQueueItems(items);
      const currentIndex =
        properties.position >= 0 && properties.position < mapped.length
          ? properties.position
          : null;
      const filled = await this.#withArtists(mapped);
      if (!current()) return;
      this.items = filled;
      this.currentIndex = currentIndex;
      this.status = 'ready';
    } catch (error) {
      if (!current()) return;
      this.status = 'error';
      throw error;
    }
  }

  /** Playlist items can lack artist ids, so library songs get them from the repository. */
  async #withArtists(items: readonly QueueItem[]): Promise<QueueItem[]> {
    const resolve = this.#trackArtists;
    if (!resolve) return [...items];
    // eslint-disable-next-line svelte/prefer-svelte-reactivity -- not rendered state
    const wanted = new Set<TrackId>();
    for (const item of items) {
      if (
        item.trackId &&
        item.artists.length === 0 &&
        item.artist &&
        !this.#artistsByTrack.has(item.trackId)
      ) {
        wanted.add(item.trackId);
      }
    }
    if (wanted.size > 0) {
      await Promise.all(
        [...wanted].map(async (id) => {
          try {
            this.#artistsByTrack.set(id, await resolve(id));
          } catch {
            // Leave uncached so a later reload can retry.
          }
        }),
      );
    }
    return items.map((item) => {
      if (!item.trackId || item.artists.length > 0) return item;
      const artists = this.#artistsByTrack.get(item.trackId);
      return artists ? { ...item, artists } : item;
    });
  }
}
