import type { KodiApi } from '../kodi/api/api';

export type MaintenanceStatus = 'idle' | 'scanning' | 'cleaning';

type MaintenanceApi = Pick<
  KodiApi,
  'on' | 'isScanningMusic' | 'scanAudioLibrary' | 'cleanAudioLibrary'
>;

/** Kodi needs a moment before IsScanningMusic reports a job we just started. */
const START_GRACE_MS = 5_000;
const POLL_INTERVAL_MS = 2_000;

/**
 * Tracks Kodi's music library scan/clean jobs, including ones started from the TV or another device.
 * Kodi exposes Library.IsScanningMusic but nothing for clean, so a clean that started before we
 * connected only becomes visible when its OnCleanFinished arrives (acceptable, see spec §3).
 *
 * HTTP-mode tradeoff: without notifications a clean is only inferred from polling, and Kodi has no
 * "cleaning" info boolean, so a clean longer than the grace window may show idle early.
 * WebSocket is the expected mode.
 */
export class LibraryMaintenanceStore {
  status = $state<MaintenanceStatus>('idle');

  readonly #api: MaintenanceApi;
  // eslint-disable-next-line svelte/prefer-svelte-reactivity -- not rendered state
  readonly #listeners = new Set<() => void>();
  #graceUntil = 0;
  #pollTimer: ReturnType<typeof setInterval> | undefined;
  #polling = false;
  #pollWarned = false;

  constructor(api: MaintenanceApi) {
    this.#api = api;
  }

  get busy(): boolean {
    return this.status !== 'idle';
  }

  start(): () => void {
    const unsubscribe = [
      this.#api.on('AudioLibrary.OnScanStarted', () => (this.status = 'scanning')),
      this.#api.on('AudioLibrary.OnCleanStarted', () => (this.status = 'cleaning')),
      this.#api.on('AudioLibrary.OnScanFinished', () => this.#finished()),
      this.#api.on('AudioLibrary.OnCleanFinished', () => this.#finished()),
    ];
    return () => {
      for (const off of unsubscribe) off();
      this.setPolling(false);
    };
  }

  /** HTTP mode has no notifications, so poll Kodi instead (mirrors PlayerStore.setPolling). */
  setPolling(enabled: boolean): void {
    clearInterval(this.#pollTimer);
    this.#pollTimer = undefined;
    if (!enabled) return;
    this.#pollTimer = setInterval(() => {
      if (this.#polling) return;
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
      this.#polling = true;
      this.resync({ missedNotifications: true })
        .then(() => (this.#pollWarned = false))
        .catch((error: unknown) => {
          if (this.#pollWarned) return;
          this.#pollWarned = true;
          console.warn('Maintenance poll failed', error);
        })
        .finally(() => (this.#polling = false));
    }, POLL_INTERVAL_MS);
  }

  onJobFinished(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  }

  async resync(options: { missedNotifications?: boolean } = {}): Promise<void> {
    const scanning = await this.#api.isScanningMusic();
    if (scanning) {
      if (this.status !== 'cleaning') this.status = 'scanning';
      return;
    }
    if (Date.now() < this.#graceUntil) return;
    if (this.status === 'scanning') this.#finished();
    else if (this.status === 'cleaning' && options.missedNotifications) this.#finished();
  }

  startScan(): Promise<void> {
    return this.#run('scanning', () => this.#api.scanAudioLibrary());
  }

  startClean(): Promise<void> {
    return this.#run('cleaning', () => this.#api.cleanAudioLibrary());
  }

  async #run(status: MaintenanceStatus, request: () => Promise<unknown>): Promise<void> {
    if (this.busy) return;
    this.status = status;
    this.#graceUntil = Date.now() + START_GRACE_MS;
    try {
      await request();
    } catch (error) {
      this.status = 'idle';
      throw error;
    }
  }

  #finished(): void {
    this.status = 'idle';
    for (const listener of this.#listeners) {
      try {
        listener();
      } catch (error) {
        console.error('Maintenance listener failed', error);
      }
    }
  }
}
