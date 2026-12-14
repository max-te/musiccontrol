import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it } from 'vite-plus/test';
import { IndexedDbMirrorStore } from '../../../src/lib/mirror/store';
import { SCHEMA_VERSION, type MirrorData, type MirrorSong } from '../../../src/lib/mirror/types';
import { sampleRecords } from '../../helpers/mirror-records';

function data(overrides: Partial<MirrorData> = {}): MirrorData {
  const records = sampleRecords();
  return {
    ...records,
    meta: {
      schemaVersion: SCHEMA_VERSION,
      fingerprint: { stamps: { songsmodified: 'x' }, songs: 9, albums: 4, artists: 5 },
      syncedAt: 1_764_400_000_000,
      songCount: records.songs.length,
    },
    ...overrides,
  };
}

const byId = <T extends { id: string }>(items: T[]) =>
  [...items].sort((a, b) => a.id.localeCompare(b.id));

describe('IndexedDbMirrorStore', () => {
  it('has nothing stored at first', async () => {
    const store = await IndexedDbMirrorStore.open(new IDBFactory());
    expect(await store.load()).toBeNull();
  });

  it('round-trips a full mirror', async () => {
    const store = await IndexedDbMirrorStore.open(new IDBFactory());
    const written = data();
    await store.replace(written);
    const loaded = (await store.load())!;
    expect(loaded.meta).toEqual(written.meta);
    expect(byId(loaded.songs)).toEqual(byId(written.songs));
    expect(byId(loaded.albums)).toEqual(byId(written.albums));
    expect(byId(loaded.artists)).toEqual(byId(written.artists));
    expect(byId(loaded.genres)).toEqual(byId(written.genres));
  });

  it('keeps the data across reopening the database', async () => {
    const factory = new IDBFactory();
    await (await IndexedDbMirrorStore.open(factory)).replace(data());
    const reopened = await IndexedDbMirrorStore.open(factory);
    expect((await reopened.load())?.songs).toHaveLength(9);
  });

  it('drops records that are missing from the new data', async () => {
    const store = await IndexedDbMirrorStore.open(new IDBFactory());
    await store.replace(data());
    const fewer = data();
    fewer.songs = fewer.songs.slice(0, 2);
    fewer.meta.songCount = 2;
    await store.replace(fewer);
    expect((await store.load())?.songs).toHaveLength(2);
  });

  it('ignores data written with another schema version', async () => {
    const store = await IndexedDbMirrorStore.open(new IDBFactory());
    const old = data();
    old.meta.schemaVersion = SCHEMA_VERSION + 1;
    await store.replace(old);
    expect(await store.load()).toBeNull();
  });

  it('ignores data whose song count disagrees with its meta record', async () => {
    const store = await IndexedDbMirrorStore.open(new IDBFactory());
    const inconsistent = data();
    inconsistent.meta.songCount = 99;
    await store.replace(inconsistent);
    expect(await store.load()).toBeNull();
  });

  it('keeps the previous data when a write fails', async () => {
    const store = await IndexedDbMirrorStore.open(new IDBFactory());
    await store.replace(data());
    const broken = data();
    broken.songs = [...broken.songs, { title: 'no id' } as unknown as MirrorSong];
    await expect(store.replace(broken)).rejects.toThrow();
    expect((await store.load())?.songs).toHaveLength(9);
  });

  it('lets a newer database version upgrade while the store is open', async () => {
    const factory = new IDBFactory();
    await IndexedDbMirrorStore.open(factory);
    const upgraded = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = factory.open('musiccontrol-library', 2);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
      req.onblocked = () => reject(new Error('blocked by the open connection'));
    });
    expect(upgraded.version).toBe(2);
  });

  it('rejects when IndexedDB is not available', async () => {
    await expect(IndexedDbMirrorStore.open(undefined)).rejects.toThrow(/IndexedDB/);
  });
});
