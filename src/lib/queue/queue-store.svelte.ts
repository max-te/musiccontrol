import type { KodiApi } from '../kodi/api/api';
import { AUDIO_PLAYLIST_ID } from '../kodi/api/types';
import { mapQueueItems } from './mappers';
import type { QueueItem } from './types';

export const QUEUE_RELOAD_DEBOUNCE_MS = 150;
export const QUEUE_POLL_INTERVAL_MS = 3_000;

export type QueueStatus = 'idle' | 'loading' | 'ready' | 'error';

/**
 * Mirrors Kodi's music playlist while at least one view is active. Kodi stays the source of truth:
 * every notification (or a command finishing) triggers a debounced reload instead of local patching.
 */
export class QueueStore {
  items = $state.raw<QueueItem[]>([]);
  currentIndex = $state<number | null>(null);
  status = $state<QueueStatus>('idle');

  readonly #api: KodiApi;
  #activations = 0;
  #generation = 0;
  #unsubscribe: Array<() => void> = [];
  #debounce: ReturnType<typeof setTimeout> | undefined;
  #pollTimer: ReturnType<typeof setInterval> | undefined;
  #polling = false;
  #reloading: Promise<void> | null = null;
  #again = false;
  #warned = false;

  constructor(api: KodiApi) {
    this.#api = api;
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

  scheduleReload(): void {
    if (!this.active) return;
    clearTimeout(this.#debounce);
    this.#debounce = setTimeout(() => {
      this.#debounce = undefined;
      this.#background();
    }, QUEUE_RELOAD_DEBOUNCE_MS);
  }

  setPolling(enabled: boolean): void {
    this.#polling = enabled;
    this.#syncPolling();
  }

  reload(): Promise<void> {
    if (!this.active) return Promise.resolve();
    if (this.#reloading) {
      this.#again = true;
      return this.#reloading;
    }
    this.#reloading = (async () => {
      do {
        this.#again = false;
        await this.#load();
      } while (this.#again && this.active);
    })().finally(() => {
      this.#reloading = null;
    });
    return this.#reloading;
  }

  applyMove(from: number, to: number): void {
    if (from === to || from < 0 || to < 0) return;
    const next = [...this.items];
    const [moved] = next.splice(from, 1);
    if (!moved) return;
    next.splice(to, 0, moved);
    this.items = next.map((item, index) => (item.index === index ? item : { ...item, index }));
    // Loads under way or scheduled read Kodi before this move and would undo it; the move
    // command's onChanged reload brings the real state.
    this.#generation++;
    this.#again = false;
    clearTimeout(this.#debounce);
    this.#debounce = undefined;
  }

  #start(): void {
    const api = this.#api;
    const forMusic = (data: { playlistid: number }) => {
      if (data.playlistid === AUDIO_PLAYLIST_ID) this.scheduleReload();
    };
    const any = () => this.scheduleReload();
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
      this.#pollTimer = setInterval(() => this.#background(), QUEUE_POLL_INTERVAL_MS);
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
    const current = () => generation === this.#generation;
    try {
      const players = await this.#api.getActivePlayers();
      const audio = players.find((player) => player.type === 'audio');
      if (!audio) {
        if (!current()) return;
        this.items = [];
        this.currentIndex = null;
        this.status = 'ready';
        return;
      }
      const [properties, items] = await Promise.all([
        this.#api.getPlayerProperties(audio.playerid),
        this.#api.playlistGetItems(),
      ]);
      if (!current()) return;
      const mapped = mapQueueItems(items);
      this.items = mapped;
      this.currentIndex =
        properties.position >= 0 && properties.position < mapped.length
          ? properties.position
          : null;
      this.status = 'ready';
    } catch (error) {
      if (!current()) return;
      this.status = 'error';
      throw error;
    }
  }
}
