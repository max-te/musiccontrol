import type { KodiApi } from '../kodi/api/api';

export type MaintenanceStatus = 'idle' | 'scanning' | 'cleaning';

type MaintenanceApi = Pick<
  KodiApi,
  'on' | 'isScanningMusic' | 'scanAudioLibrary' | 'cleanAudioLibrary'
>;

/**
 * Tracks Kodi's music library scan/clean jobs, including ones started from the TV or another device.
 * Kodi exposes Library.IsScanningMusic but nothing for clean, so a clean that started before we
 * connected only becomes visible when its OnCleanFinished arrives (acceptable, see spec §3).
 */
export class LibraryMaintenanceStore {
  status = $state<MaintenanceStatus>('idle');

  readonly #api: MaintenanceApi;
  // eslint-disable-next-line svelte/prefer-svelte-reactivity -- not rendered state
  readonly #listeners = new Set<() => void>();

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
    };
  }

  onJobFinished(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  }

  async resync(): Promise<void> {
    const scanning = await this.#api.isScanningMusic();
    if (scanning) this.status = 'scanning';
    else if (this.status === 'scanning') this.#finished();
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
