import {
  downloadLibrary,
  latestLibraryChange,
  readFingerprint,
  sameFingerprint,
  type DownloadApi,
  type FingerprintApi,
} from './download';
import type { MirrorStore } from './store';
import {
  SCHEMA_VERSION,
  type LibraryFingerprint,
  type MirrorData,
  type MirrorRecords,
  type SyncProgress,
} from './types';

export type MirrorSyncStatus = 'idle' | 'checking' | 'syncing' | 'failed';
export type SyncApi = FingerprintApi & DownloadApi;

type Options = {
  openStore: () => Promise<MirrorStore>;
  /** True while Kodi scans or cleans; the job's finished event triggers the next check. */
  isBusy: () => boolean;
  /** Receives a stored or freshly synced mirror. Throwing marks stored data as unusable. */
  onData: (data: MirrorData) => void;
  now?: () => number;
  pageSize?: number;
  /** How long opening and reading the stored mirror may take before the device counts as unavailable. */
  loadTimeoutMs?: number;
};

/** A hung IndexedDB (seen on iOS) must not stop the mirror silently; after this it is given up on. */
export const MIRROR_OPEN_TIMEOUT_MS = 10_000;

/** A library change during a download is retried this many times before waiting for the next trigger. */
const DOWNLOAD_ATTEMPTS = 2;

function asError(error: unknown): Error {
  return error instanceof Error ? error : new Error(String(error));
}

/**
 * Keeps the IndexedDB library mirror in step with Kodi. Never rejects: failures land in `error`.
 * See spec §4 for when it checks and what it downloads.
 */
export class MirrorSync {
  status = $state<MirrorSyncStatus>('idle');
  progress = $state.raw<SyncProgress | null>(null);
  lastSyncedAt = $state<number | null>(null);
  libraryChangedAt = $state<number | null>(null);
  songCount = $state<number | null>(null);
  error = $state<Error | null>(null);
  available = $state(true);

  readonly #api: SyncApi;
  readonly #options: Options;
  readonly #now: () => number;
  #store: MirrorStore | null = null;
  /** Fingerprint of the mirror the app is using; null = none, so the next check downloads. */
  #fingerprint: LibraryFingerprint | null = null;
  #loaded: Promise<void> | null = null;
  #running: Promise<void> | null = null;
  #pending: { force: boolean } | null = null;

  constructor(api: SyncApi, options: Options) {
    this.#api = api;
    this.#options = options;
    this.#now = options.now ?? Date.now;
  }

  load(): Promise<void> {
    return (this.#loaded ??= this.#load());
  }

  check(options: { force?: boolean } = {}): Promise<void> {
    const force = options.force ?? false;
    if (this.#running) {
      this.#pending = { force: force || (this.#pending?.force ?? false) };
      return this.#running;
    }
    this.#running = this.#drain(force);
    return this.#running;
  }

  async #load(): Promise<void> {
    const timeoutMs = this.#options.loadTimeoutMs ?? MIRROR_OPEN_TIMEOUT_MS;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(
        () => reject(new Error('Opening the library mirror timed out')),
        timeoutMs,
      );
    });
    let opened: { store: MirrorStore; data: MirrorData | null };
    try {
      // One step: a store that opens or loads after the timeout is never assigned, so never used.
      opened = await Promise.race([this.#openAndRead(), timeout]);
    } catch (error) {
      this.available = false;
      console.warn('Library mirror unavailable', error);
      return;
    } finally {
      clearTimeout(timer);
    }
    this.#store = opened.store;
    if (!opened.data) return;
    try {
      this.#accept(opened.data);
    } catch (error) {
      console.warn('Stored library mirror unusable; it will be downloaded again', error);
    }
  }

  async #openAndRead(): Promise<{ store: MirrorStore; data: MirrorData | null }> {
    const store = await this.#options.openStore();
    try {
      return { store, data: await store.load() };
    } catch (error) {
      console.warn('Stored library mirror unusable; it will be downloaded again', error);
      return { store, data: null };
    }
  }

  async #drain(force: boolean): Promise<void> {
    try {
      await this.load();
      // Requests that arrived while loading are merged in, so a forced check is not downgraded.
      let next: { force: boolean } | null = { force: force || (this.#pending?.force ?? false) };
      while (next) {
        this.#pending = null;
        await this.#syncOnce(next.force);
        next = this.#pending;
      }
    } finally {
      // Cleared synchronously with the loop's exit so no trigger falls into a gap.
      this.#running = null;
    }
  }

  async #syncOnce(force: boolean): Promise<void> {
    const store = this.#store;
    if (!this.available || !store) return;
    try {
      if (this.#options.isBusy()) return;
      this.status = 'checking';
      this.error = null;
      let before = await readFingerprint(this.#api);
      if (!force && this.#fingerprint && sameFingerprint(before, this.#fingerprint)) {
        this.status = 'idle';
        return;
      }
      for (let attempt = 0; attempt < DOWNLOAD_ATTEMPTS; attempt++) {
        // A scan started meanwhile; its finished event triggers the next check.
        if (attempt > 0 && this.#options.isBusy()) break;
        this.status = 'syncing';
        this.progress = { done: 0, total: before.songs };
        const records = await downloadLibrary(this.#api, {
          pageSize: this.#options.pageSize,
          onProgress: (progress) => (this.progress = progress),
        });
        const after = await readFingerprint(this.#api);
        if (sameFingerprint(before, after)) {
          await this.#commit(store, records, after);
          this.status = 'idle';
          return;
        }
        before = after;
      }
      this.status = 'idle';
    } catch (error) {
      this.error = asError(error);
      this.status = 'failed';
      console.warn('Library mirror sync failed', error);
    } finally {
      this.progress = null;
    }
  }

  async #commit(
    store: MirrorStore,
    records: MirrorRecords,
    fingerprint: LibraryFingerprint,
  ): Promise<void> {
    const data: MirrorData = {
      ...records,
      meta: {
        schemaVersion: SCHEMA_VERSION,
        fingerprint,
        syncedAt: this.#now(),
        songCount: records.songs.length,
      },
    };
    try {
      await store.replace(data);
    } catch (error) {
      this.available = false;
      throw error;
    }
    this.#accept(data);
  }

  #accept(data: MirrorData): void {
    this.#options.onData(data);
    this.#fingerprint = data.meta.fingerprint;
    this.lastSyncedAt = data.meta.syncedAt;
    this.libraryChangedAt = latestLibraryChange(data.meta.fingerprint.stamps);
    this.songCount = data.meta.songCount;
  }
}
