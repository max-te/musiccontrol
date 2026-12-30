import { afterEach, describe, expect, it, vi } from 'vitest';
import type { KodiLinkedSong } from '../../../src/lib/kodi/api/types';
import { readFingerprint } from '../../../src/lib/mirror/download';
import { MIRROR_OPEN_TIMEOUT_MS, MirrorSync } from '../../../src/lib/mirror/mirror-sync.svelte';
import { SCHEMA_VERSION, type MirrorData } from '../../../src/lib/mirror/types';
import { MemoryMirrorStore } from '../../helpers/memory-mirror-store';
import { kodiLinkedSong, sampleRecords } from '../../helpers/mirror-records';

function kodi(
  songs: KodiLinkedSong[] = [
    kodiLinkedSong(1, 'A'),
    kodiLinkedSong(2, 'B'),
    kodiLinkedSong(3, 'C'),
  ],
) {
  const state = {
    songs,
    stamps: { songsmodified: '2026-11-29 10:00:00' } as Record<string, string>,
  };
  const api = {
    getLibraryStamps: vi.fn(async () => ({ ...state.stamps })),
    countLibrary: vi.fn(async () => ({ songs: state.songs.length, albums: 1, artists: 1 })),
    getGenres: vi.fn(async () => []),
    getArtists: vi.fn(async () => [{ artistid: 4, artist: 'ABBA', label: 'ABBA', thumbnail: '' }]),
    getAlbums: vi.fn(async () => [
      {
        albumid: 3,
        label: 'Arrival',
        title: 'Arrival',
        displayartist: 'ABBA',
        year: 1976,
        thumbnail: '',
        compilation: false,
        artistid: [4],
      },
    ]),
    getSongsPage: vi.fn(async (start: number, end: number) => ({
      items: state.songs.slice(start, end),
      total: state.songs.length,
    })),
  };
  return { api, state };
}

async function storedFor(api: ReturnType<typeof kodi>['api']): Promise<MirrorData> {
  const records = sampleRecords();
  return {
    ...records,
    meta: {
      schemaVersion: SCHEMA_VERSION,
      fingerprint: await readFingerprint(api),
      syncedAt: 1000,
      songCount: records.songs.length,
    },
  };
}

function setup(options: { store?: MemoryMirrorStore; busy?: boolean; openFails?: boolean } = {}) {
  const { api, state } = kodi();
  const store = options.store ?? new MemoryMirrorStore();
  const onData = vi.fn<(data: MirrorData) => void>();
  let busy = options.busy ?? false;
  const sync = new MirrorSync(api, {
    openStore: () =>
      options.openFails ? Promise.reject(new Error('no idb')) : Promise.resolve(store),
    isBusy: () => busy,
    onData,
    now: () => 5000,
    pageSize: 2,
  });
  return { sync, api, state, store, onData, setBusy: (value: boolean) => (busy = value) };
}

afterEach(() => vi.restoreAllMocks());

describe('MirrorSync.load', () => {
  it('hands a stored mirror to the app', async () => {
    const { api } = kodi();
    const { sync, onData } = setup({ store: new MemoryMirrorStore(await storedFor(api)) });
    await sync.load();
    expect(onData).toHaveBeenCalledOnce();
    expect(sync.songCount).toBe(9);
    expect(sync.lastSyncedAt).toBe(1000);
    expect(sync.libraryChangedAt).toBe(Date.UTC(2026, 10, 29, 10, 0, 0));
  });

  it('marks the mirror unavailable when IndexedDB cannot be opened', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { sync, api } = setup({ openFails: true });
    await sync.load();
    expect(sync.available).toBe(false);
    await sync.check();
    expect(api.getLibraryStamps).not.toHaveBeenCalled();
  });

  it('resyncs when the stored mirror cannot be used', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { api } = kodi();
    const { sync, onData } = setup({ store: new MemoryMirrorStore(await storedFor(api)) });
    onData.mockImplementationOnce(() => {
      throw new Error('corrupt');
    });
    await sync.check();
    expect(onData).toHaveBeenCalledTimes(2);
    expect(sync.songCount).toBe(3);
  });
});

describe('MirrorSync.load with a hung IndexedDB', () => {
  afterEach(() => vi.useRealTimers());

  it('gives up when the store never opens, and a late store is not used', async () => {
    vi.useFakeTimers();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { api } = kodi();
    const store = new MemoryMirrorStore(await storedFor(api));
    api.getLibraryStamps.mockClear();
    let open!: (store: MemoryMirrorStore) => void;
    const onData = vi.fn();
    const sync = new MirrorSync(api, {
      openStore: () => new Promise((resolve) => (open = resolve)),
      isBusy: () => false,
      onData,
    });
    const checked = sync.check();
    await vi.advanceTimersByTimeAsync(MIRROR_OPEN_TIMEOUT_MS);
    await checked;
    expect(sync.available).toBe(false);
    expect(api.getLibraryStamps).not.toHaveBeenCalled();
    open(store);
    await vi.advanceTimersByTimeAsync(0);
    await sync.check();
    expect(onData).not.toHaveBeenCalled();
    expect(api.getLibraryStamps).not.toHaveBeenCalled();
  });

  it('gives up when the stored data never loads', async () => {
    vi.useFakeTimers();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { api } = kodi();
    const store = new MemoryMirrorStore();
    store.load = () => new Promise(() => {});
    const sync = new MirrorSync(api, {
      openStore: () => Promise.resolve(store),
      isBusy: () => false,
      onData: vi.fn(),
      loadTimeoutMs: 500,
    });
    const checked = sync.check();
    await vi.advanceTimersByTimeAsync(500);
    await checked;
    expect(sync.available).toBe(false);
    expect(api.getLibraryStamps).not.toHaveBeenCalled();
  });
});

describe('MirrorSync.check', () => {
  it('downloads, stores and hands over a mirror when there is none', async () => {
    const { sync, store, onData } = setup();
    await sync.check();
    expect(store.writes).toBe(1);
    expect(store.data?.songs).toHaveLength(3);
    expect(store.data?.meta.syncedAt).toBe(5000);
    expect(onData).toHaveBeenCalledOnce();
    expect(sync.status).toBe('idle');
    expect(sync.songCount).toBe(3);
    expect(sync.lastSyncedAt).toBe(5000);
    expect(sync.libraryChangedAt).toBe(Date.UTC(2026, 10, 29, 10, 0, 0));
    expect(sync.progress).toBeNull();
  });

  it('downloads nothing when the fingerprint is unchanged', async () => {
    const { sync, api } = setup();
    await sync.check();
    api.getSongsPage.mockClear();
    await sync.check();
    expect(api.getSongsPage).not.toHaveBeenCalled();
    expect(sync.status).toBe('idle');
  });

  it('downloads again when the fingerprint changed', async () => {
    const { sync, state, store } = setup();
    await sync.check();
    state.stamps.songsmodified = '2026-11-29 11:00:00';
    await sync.check();
    expect(store.writes).toBe(2);
    expect(sync.libraryChangedAt).toBe(Date.UTC(2026, 10, 29, 11, 0, 0));
  });

  it('downloads again when forced', async () => {
    const { sync, store } = setup();
    await sync.check();
    await sync.check({ force: true });
    expect(store.writes).toBe(2);
  });

  it('reports progress per page', async () => {
    const { sync, api } = setup();
    const seen: unknown[] = [];
    const original = api.getSongsPage.getMockImplementation()!;
    api.getSongsPage.mockImplementation(async (start, end) => {
      seen.push(sync.progress);
      return original(start, end);
    });
    await sync.check();
    expect(seen).toEqual([
      { done: 0, total: 3 },
      { done: 2, total: 3 },
    ]);
  });

  it('retries once when the library changes during the download', async () => {
    const { sync, api, state, store } = setup();
    let pages = 0;
    const original = api.getSongsPage.getMockImplementation()!;
    api.getSongsPage.mockImplementation(async (start, end) => {
      if (++pages === 1) state.stamps.songsmodified = 'changed';
      return original(start, end);
    });
    await sync.check();
    expect(store.writes).toBe(1);
    expect(store.data?.meta.fingerprint.stamps.songsmodified).toBe('changed');
  });

  it('gives up for now when the library keeps changing', async () => {
    const { sync, api, state, store, onData } = setup();
    const original = api.getSongsPage.getMockImplementation()!;
    let n = 0;
    api.getSongsPage.mockImplementation(async (start, end) => {
      state.stamps.songsmodified = `changed ${n++}`;
      return original(start, end);
    });
    await sync.check();
    expect(store.writes).toBe(0);
    expect(onData).not.toHaveBeenCalled();
    expect(sync.status).toBe('idle');
  });

  it('keeps the previous mirror and reports a failed download', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { sync, api, store, onData } = setup();
    await sync.check();
    api.getSongsPage.mockRejectedValueOnce(new Error('connection lost'));
    await sync.check({ force: true });
    expect(sync.status).toBe('failed');
    expect(sync.error?.message).toBe('connection lost');
    expect(store.writes).toBe(1);
    expect(onData).toHaveBeenCalledOnce();
    await sync.check({ force: true });
    expect(sync.status).toBe('idle');
    expect(sync.error).toBeNull();
  });

  it('stops syncing for the session when the store cannot be written', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const store = new MemoryMirrorStore();
    store.failWrites = true;
    const { sync, api, onData } = setup({ store });
    await sync.check();
    expect(sync.status).toBe('failed');
    expect(sync.available).toBe(false);
    expect(onData).not.toHaveBeenCalled();
    api.getLibraryStamps.mockClear();
    await sync.check({ force: true });
    expect(api.getLibraryStamps).not.toHaveBeenCalled();
  });

  it('keeps the snapshot and does not hand over again when a later write fails', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { sync, store, onData } = setup();
    await sync.check();
    store.failWrites = true;
    await sync.check({ force: true });
    expect(sync.status).toBe('failed');
    expect(sync.available).toBe(false);
    expect(sync.songCount).toBe(3);
    expect(sync.lastSyncedAt).toBe(5000);
    expect(sync.libraryChangedAt).toBe(Date.UTC(2026, 10, 29, 10, 0, 0));
    expect(onData).toHaveBeenCalledOnce();
  });

  it('fails when the app cannot use a fresh mirror, and downloads again next time', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { sync, store, onData } = setup();
    onData.mockImplementationOnce(() => {
      throw new Error('cannot use');
    });
    await sync.check();
    expect(sync.status).toBe('failed');
    expect(sync.error?.message).toBe('cannot use');
    await sync.check();
    expect(sync.status).toBe('idle');
    expect(store.writes).toBe(2);
    expect(onData).toHaveBeenCalledTimes(2);
  });

  it('does not retry the download while Kodi scans', async () => {
    const { sync, api, state, store, setBusy } = setup();
    const original = api.getSongsPage.getMockImplementation()!;
    api.getSongsPage.mockImplementation(async (start, end) => {
      state.stamps.songsmodified = 'changed';
      setBusy(true);
      return original(start, end);
    });
    await sync.check();
    expect(api.getSongsPage).toHaveBeenCalledTimes(2);
    expect(store.writes).toBe(0);
    expect(sync.status).toBe('idle');
  });

  it('waits while Kodi scans or cleans the library', async () => {
    const { sync, api, setBusy } = setup({ busy: true });
    await sync.check();
    expect(api.getLibraryStamps).not.toHaveBeenCalled();
    setBusy(false);
    await sync.check();
    expect(api.getLibraryStamps).toHaveBeenCalled();
  });

  it('runs one more round for any number of checks during a sync', async () => {
    const { sync, api, store } = setup();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const original = api.getSongsPage.getMockImplementation()!;
    api.getSongsPage.mockImplementationOnce(async (start, end) => {
      await gate;
      return original(start, end);
    });
    const first = sync.check();
    await vi.waitFor(() => expect(sync.status).toBe('syncing'));
    const second = sync.check({ force: true });
    const third = sync.check();
    release();
    await Promise.all([first, second, third]);
    expect(store.writes).toBe(2);
  });

  it('keeps a forced check requested while the stored mirror is loading', async () => {
    const { api } = kodi();
    const store = new MemoryMirrorStore(await storedFor(api));
    let open!: () => void;
    const gate = new Promise<void>((resolve) => (open = resolve));
    const onData = vi.fn();
    const sync = new MirrorSync(api, {
      openStore: async () => {
        await gate;
        return store;
      },
      isBusy: () => false,
      onData,
      now: () => 5000,
      pageSize: 2,
    });
    const first = sync.check();
    const second = sync.check({ force: true });
    open();
    await Promise.all([first, second]);
    expect(store.writes).toBe(1);
  });

  it('runs a check started right after a sync finished', async () => {
    const { sync, store } = setup();
    await sync.check();
    const again = sync.check({ force: true });
    await again;
    expect(store.writes).toBe(2);
  });

  it('reports a throwing isBusy as a failed check instead of rejecting', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { api } = kodi();
    const sync = new MirrorSync(api, {
      openStore: () => Promise.resolve(new MemoryMirrorStore()),
      isBusy: () => {
        throw new Error('busy broke');
      },
      onData: vi.fn(),
    });
    await expect(sync.check()).resolves.toBeUndefined();
    expect(sync.status).toBe('failed');
    expect(sync.error?.message).toBe('busy broke');
  });
});
