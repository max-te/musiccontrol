import { SCHEMA_VERSION, type MirrorData, type MirrorMeta } from './types';

export interface MirrorStore {
  /** The stored mirror, or null if there is none or it has another schema version or is inconsistent. */
  load(): Promise<MirrorData | null>;
  /** Replaces everything in one transaction; on failure the previous data stays. */
  replace(data: MirrorData): Promise<void>;
}

const DB_NAME = 'musiccontrol-library';
/** The object store layout; record shapes are versioned by SCHEMA_VERSION in the meta record. */
const DB_VERSION = 1;
const RECORD_STORES = ['songs', 'albums', 'artists', 'genres'] as const;
const META_STORE = 'meta';
const META_KEY = 'meta';
const ALL_STORES = [...RECORD_STORES, META_STORE];

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB request failed'));
  });
}

function completion(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed'));
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
  });
}

function isMeta(value: unknown): value is MirrorMeta {
  if (typeof value !== 'object' || value === null) return false;
  const meta = value as Record<string, unknown>;
  return (
    typeof meta.schemaVersion === 'number' &&
    typeof meta.syncedAt === 'number' &&
    typeof meta.songCount === 'number' &&
    typeof meta.fingerprint === 'object' &&
    meta.fingerprint !== null
  );
}

export class IndexedDbMirrorStore implements MirrorStore {
  readonly #db: IDBDatabase;

  private constructor(db: IDBDatabase) {
    this.#db = db;
  }

  static async open(factory: IDBFactory | undefined): Promise<IndexedDbMirrorStore> {
    if (!factory) throw new Error('IndexedDB is not available');
    const req = factory.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      for (const name of Array.from(db.objectStoreNames)) db.deleteObjectStore(name);
      for (const name of RECORD_STORES) db.createObjectStore(name, { keyPath: 'id' });
      db.createObjectStore(META_STORE);
    };
    const db = await request(req);
    // A newer app version in another tab must be able to upgrade the database; a store whose
    // connection is closed here fails its next call, and the page reload picks up the new version.
    db.onversionchange = () => db.close();
    return new IndexedDbMirrorStore(db);
  }

  async load(): Promise<MirrorData | null> {
    const tx = this.#db.transaction(ALL_STORES, 'readonly');
    const [songs, albums, artists, genres, meta] = await Promise.all([
      request(tx.objectStore('songs').getAll()),
      request(tx.objectStore('albums').getAll()),
      request(tx.objectStore('artists').getAll()),
      request(tx.objectStore('genres').getAll()),
      request(tx.objectStore(META_STORE).get(META_KEY)),
    ]);
    if (!isMeta(meta) || meta.schemaVersion !== SCHEMA_VERSION) return null;
    if (songs.length !== meta.songCount) return null;
    return { songs, albums, artists, genres, meta } as MirrorData;
  }

  async replace(data: MirrorData): Promise<void> {
    const tx = this.#db.transaction(ALL_STORES, 'readwrite');
    const done = completion(tx);
    try {
      for (const name of RECORD_STORES) {
        const store = tx.objectStore(name);
        store.clear();
        for (const record of data[name]) store.put(record);
      }
      tx.objectStore(META_STORE).put(data.meta, META_KEY);
    } catch (error) {
      // A synchronous failure (e.g. a record without id) must not let the clears commit.
      tx.abort();
      await done.catch(() => undefined);
      throw error;
    }
    await done;
  }
}
