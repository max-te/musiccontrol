# MusicControl Library Mirror & Fuzzy Search Implementation Plan (Sub-project 4)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Keep a per-device IndexedDB copy of Kodi's music library metadata, answer every `LibraryRepository` call from it, and replace Kodi's literal `contains` search with typo- and accent-tolerant uFuzzy search.

**Architecture:** `MirrorSync` compares Kodi's library fingerprint (change stamps + counts) with the stored one and, when it differs, downloads genres/artists/albums/songs (songs in pages of 2,000), then replaces the IndexedDB stores in one transaction (`IndexedDbMirrorStore`). The stored records are loaded into an in-memory `MirrorRepository` (lookup maps + a lazily built uFuzzy `SearchIndex`). `FallbackRepository` is what the UI gets: it answers from the mirror once one exists, otherwise from today's `KodiLiveRepository`, and notifies when the mirror changes so lists and search refresh.

**Tech Stack:** Svelte 5 (runes), TypeScript (strict), Vite, Paraglide JS (i18n), `@leeoniya/ufuzzy` 1.0.19 (new runtime dependency), `fake-indexeddb` 6.x (new dev dependency), Vitest + jsdom, Playwright (WebKit via Docker), dockerized Kodi 21, mise.

**Spec:** `docs/superpowers/specs/2026-11-29-library-mirror-design.md`

## Global Constraints

- Target: LibreELEC 12 / **Kodi 21 "Omega", JSON-RPC v13**. Dev Kodi is the dockerized 21.x (`mise run kodi:up sample`).
- Kodi facts already verified (spec §10): `AudioLibrary.GetProperties` stamps are `librarylastupdated`, `librarylastcleaned`, `artistlinksupdated`, `songslastadded`, `albumslastadded`, `artistslastadded`, `genreslastadded`, `songsmodified`, `albumsmodified`, `artistsmodified`; counting uses `limits: { start: 0, end: 1 }` (`end: 0` means "no limit"); song paging uses `sort: { method: 'none' }`; `GetAlbums` has **no** `genreid` property; Kodi's `artistid` song filter = song artist **or** album artist.
- `src/routes/**` and `src/ui/**` never import `src/lib/kodi/**` (ESLint-enforced). `src/ui/**` imports only `src/lib/i18n` and other `src/ui` files.
- IDs are opaque `k:<number>` strings; only `src/lib/library/ids.ts` creates/parses them.
- Only mapper files (`src/lib/library/mappers.ts`, `src/lib/mirror/mappers.ts`) know Kodi's record format; mirror records are app types.
- IndexedDB database name `musiccontrol-library`; object stores `songs`, `albums`, `artists`, `genres` (keyPath `id`) and `meta` (single record under key `'meta'`). `SCHEMA_VERSION = 1` lives in `meta`.
- Song download page size: **2,000**. Startup waits for the stored mirror at most **1.5 s** (`MIRROR_LOAD_WAIT_MS = 1500`).
- Search: minimum 2 characters (unchanged); at most `SEARCH_LIMIT` (50) per group; typos only in terms of **4+ characters**, never at the first character; queries with up to **3** terms are ranked; no debounce on the mirror, 300 ms on live.
- Locales: `de` (base) and `en`. Every user-facing string lives in `messages/de.json` and `messages/en.json`.
- TDD for everything in `src/lib/` and pure helpers in `src/routes/*.ts`: failing test first, watch it fail, then implement.
- Before writing HTML/CSS in Task 9, invoke the `modern-web-guidance:modern-web-guidance` skill (status text / live regions in a settings form).
- After each task: `npm test`, `npm run check` and `npm run lint` pass. Run `npx prettier --write <touched files>` before linting.
- Commit messages end with a blank line followed by:
  ```
  Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
  Claude-Session: https://claude.ai/code/session_01MrxP7J429zWcBd7BbBZ7TX
  ```
  The commit commands below pass these as a second `-m`.
- The Bash tool runs bash on this host.

## File Structure

```
src/lib/kodi/api/types.ts                  + KodiLinkedSong, KodiLibraryCounts
src/lib/kodi/api/api.ts                    + LIBRARY_STAMPS, getLibraryStamps, countLibrary, getSongsPage
src/lib/library/sort.ts                    + foldText (sortKey uses it)
src/lib/library/album-detail.ts            NEW toAlbumDetail, albumTrackOrder (shared by live mapper + mirror)
src/lib/library/mappers.ts                 mapAlbumDetail uses toAlbumDetail
src/lib/library/search-store.svelte.ts     + delayMs option
src/lib/mirror/types.ts                    NEW MirrorSong, MirrorAlbum, MirrorRecords, MirrorMeta, MirrorData,
                                               LibraryFingerprint, SyncProgress, SCHEMA_VERSION
src/lib/mirror/mappers.ts                  NEW mapMirrorSong, mapMirrorAlbum
src/lib/mirror/download.ts                 NEW readFingerprint, sameFingerprint, downloadLibrary, MirrorDownloadError
src/lib/mirror/store.ts                    NEW MirrorStore interface, IndexedDbMirrorStore
src/lib/mirror/mirror-sync.svelte.ts       NEW MirrorSync (reactive state, triggers, coalescing)
src/lib/mirror/search-index.ts             NEW SearchIndex (uFuzzy)
src/lib/mirror/mirror-repository.ts        NEW MirrorRepository
src/lib/mirror/fallback-repository.svelte.ts NEW FallbackRepository, settleWithin
src/app/services.ts                        wire mirror, FallbackRepository, triggers
src/routes/mirror-status.ts                NEW mirrorStatusView (Settings text model)
src/routes/Settings.svelte                 "Library on this device" section
src/routes/Search.svelte                   "Preparing library" hint
messages/de.json, messages/en.json         new strings
tests/helpers/mirror-records.ts            NEW record builders + sample library
tests/helpers/memory-mirror-store.ts       NEW in-memory MirrorStore
tests/unit/mirror/*.test.ts                NEW unit tests
tests/integration/mirror-parity.test.ts    NEW parity check vs. dockerized Kodi (opt-in)
tests/e2e/mirror.spec.ts                   NEW E2E
vite.config.ts, tsconfig.json, package.json, mise.toml   integration test wiring, deps, version 0.4.0
```

---

### Task 1: Kodi API for mirror downloads

**Files:**
- Modify: `src/lib/kodi/api/types.ts`
- Modify: `src/lib/kodi/api/api.ts`
- Test: `tests/unit/kodi/api/api.test.ts`

**Interfaces:**
- Consumes: existing `KodiApi`, `SONG_PROPERTIES`, `ListResult`, `page()` in `api.ts`.
- Produces:
  - `export const LIBRARY_STAMPS: readonly string[]` (the ten stamp names, in the order listed in Global Constraints)
  - `KodiApi.getLibraryStamps(): Promise<Record<string, string>>` — every key of `LIBRARY_STAMPS` present, missing values as `''`
  - `KodiApi.countLibrary(): Promise<KodiLibraryCounts>` with `type KodiLibraryCounts = { songs: number; albums: number; artists: number }`
  - `KodiApi.getSongsPage(start: number, end: number): Promise<KodiPage<KodiLinkedSong>>` with `type KodiLinkedSong = KodiSong & { artistid: number[]; genreid: number[] }`

- [ ] **Step 1: Write the failing tests**

Append to `tests/unit/kodi/api/api.test.ts` (add `LIBRARY_STAMPS` to the existing import from `api`):

```ts
describe('KodiApi mirror downloads', () => {
  it('reads every library change stamp, missing ones as empty strings', async () => {
    const rpc = new FakeRpc().respond('AudioLibrary.GetProperties', {
      librarylastupdated: '2026-11-29 15:24:34',
      artistlinksupdated: '',
      songsmodified: '2026-11-29 16:54:18',
    });
    const stamps = await new KodiApi(rpc).getLibraryStamps();
    expect(rpc.calls[0]!.params).toEqual({ properties: [...LIBRARY_STAMPS] });
    expect(Object.keys(stamps).sort()).toEqual([...LIBRARY_STAMPS].sort());
    expect(stamps.librarylastupdated).toBe('2026-11-29 15:24:34');
    expect(stamps.songsmodified).toBe('2026-11-29 16:54:18');
    expect(stamps.librarylastcleaned).toBe('');
  });

  it('counts songs, albums and artists with one-item pages', async () => {
    const rpc = new FakeRpc()
      .respond('AudioLibrary.GetSongs', { limits: { start: 0, end: 1, total: 28 }, songs: [] })
      .respond('AudioLibrary.GetAlbums', { limits: { start: 0, end: 1, total: 9 }, albums: [] })
      .respond('AudioLibrary.GetArtists', { limits: { start: 0, end: 1, total: 11 }, artists: [] });
    expect(await new KodiApi(rpc).countLibrary()).toEqual({ songs: 28, albums: 9, artists: 11 });
    expect(rpc.calls.map((call) => call.params)).toEqual([
      { limits: { start: 0, end: 1 } },
      { limits: { start: 0, end: 1 } },
      { albumartistsonly: false, limits: { start: 0, end: 1 } },
    ]);
  });

  it('counts an empty library as zero', async () => {
    const rpc = new FakeRpc()
      .respond('AudioLibrary.GetSongs', {})
      .respond('AudioLibrary.GetAlbums', {})
      .respond('AudioLibrary.GetArtists', {});
    expect(await new KodiApi(rpc).countLibrary()).toEqual({ songs: 0, albums: 0, artists: 0 });
  });

  it('fetches one page of songs with artist and genre links in id order', async () => {
    const rpc = new FakeRpc().respond('AudioLibrary.GetSongs', {
      limits: { start: 2000, end: 4000, total: 4500 },
      songs: [{ songid: 2001 }],
    });
    const result = await new KodiApi(rpc).getSongsPage(2000, 4000);
    expect(result.total).toBe(4500);
    expect(result.items).toHaveLength(1);
    expect(rpc.calls[0]!.params).toEqual({
      properties: [
        'title',
        'displayartist',
        'albumid',
        'album',
        'track',
        'disc',
        'duration',
        'thumbnail',
        'artistid',
        'genreid',
      ],
      sort: { method: 'none' },
      limits: { start: 2000, end: 4000 },
    });
  });
});
```

- [ ] **Step 2: Run to verify they fail**

Run: `npx vitest run tests/unit/kodi/api/api.test.ts`
Expected: FAIL — `LIBRARY_STAMPS` is not exported / `getLibraryStamps is not a function`.

- [ ] **Step 3: Implement**

In `src/lib/kodi/api/types.ts`, after `KodiSong`:

```ts
/** A song with the links the library mirror needs (song artists and genres). */
export type KodiLinkedSong = KodiSong & { artistid: number[]; genreid: number[] };

export type KodiLibraryCounts = { songs: number; albums: number; artists: number };
```

In `src/lib/kodi/api/api.ts`: import the two new types, and add below `ARTIST_PROPERTIES`:

```ts
/** AudioLibrary.GetProperties fields that change when the music library changes (Kodi 21). */
export const LIBRARY_STAMPS: readonly string[] = [
  'librarylastupdated',
  'librarylastcleaned',
  'artistlinksupdated',
  'songslastadded',
  'albumslastadded',
  'artistslastadded',
  'genreslastadded',
  'songsmodified',
  'albumsmodified',
  'artistsmodified',
];
/** `end: 0` means "no limit" to Kodi, so counting asks for one item and reads the total. */
const COUNT_LIMITS = { start: 0, end: 1 };
```

Add to the `// --- library ---` section of `KodiApi`:

```ts
  async getLibraryStamps(): Promise<Record<string, string>> {
    const result = await this.#rpc.call<Record<string, unknown>>('AudioLibrary.GetProperties', {
      properties: [...LIBRARY_STAMPS],
    });
    return Object.fromEntries(LIBRARY_STAMPS.map((name) => [name, String(result[name] ?? '')]));
  }

  async countLibrary(): Promise<KodiLibraryCounts> {
    const [songs, albums, artists] = await Promise.all([
      this.#rpc.call<ListResult>('AudioLibrary.GetSongs', { limits: COUNT_LIMITS }),
      this.#rpc.call<ListResult>('AudioLibrary.GetAlbums', { limits: COUNT_LIMITS }),
      this.#rpc.call<ListResult>('AudioLibrary.GetArtists', {
        albumartistsonly: false,
        limits: COUNT_LIMITS,
      }),
    ]);
    return {
      songs: songs.limits?.total ?? 0,
      albums: albums.limits?.total ?? 0,
      artists: artists.limits?.total ?? 0,
    };
  }

  /** Songs `start`..`end` (exclusive) in song-id order, with artist and genre links. */
  async getSongsPage(start: number, end: number): Promise<KodiPage<KodiLinkedSong>> {
    const result = await this.#rpc.call<{ songs?: KodiLinkedSong[] } & ListResult>(
      'AudioLibrary.GetSongs',
      {
        properties: [...SONG_PROPERTIES, 'artistid', 'genreid'],
        sort: { method: 'none' },
        limits: { start, end },
      },
    );
    return page(result.songs, result);
  }
```

- [ ] **Step 4: Run tests, check, lint**

Run: `npx vitest run tests/unit/kodi/api/api.test.ts && npm test && npm run check && npm run lint`
Expected: all PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/kodi/api tests/unit/kodi/api/api.test.ts
git commit -m "feat(kodi): library stamps, counts and song pages for the mirror" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01MrxP7J429zWcBd7BbBZ7TX"
```

---

### Task 2: Mirror records, fingerprint and download

**Files:**
- Create: `src/lib/mirror/types.ts`
- Create: `src/lib/mirror/mappers.ts`
- Create: `src/lib/mirror/download.ts`
- Create: `tests/helpers/mirror-records.ts`
- Test: `tests/unit/mirror/mappers.test.ts`
- Test: `tests/unit/mirror/download.test.ts`

**Interfaces:**
- Consumes (Task 1): `KodiApi.getLibraryStamps`, `countLibrary`, `getSongsPage`, `KodiLinkedSong`; existing `getGenres`, `getArtists`, `getAlbums`, `mapTrack`, `mapAlbumSummary`, `mapArtistSummary`, `mapGenre`.
- Produces (`src/lib/mirror/types.ts`):
  ```ts
  export const SCHEMA_VERSION = 1;
  export type MirrorSong = Track & { artistIds: ArtistId[]; genreIds: GenreId[] };
  export type MirrorAlbum = AlbumSummary & { isCompilation: boolean; artistIds: ArtistId[]; genreIds: GenreId[] };
  export type MirrorRecords = { songs: MirrorSong[]; albums: MirrorAlbum[]; artists: ArtistSummary[]; genres: GenreSummary[] };
  export type LibraryFingerprint = { stamps: Record<string, string>; songs: number; albums: number; artists: number };
  export type MirrorMeta = { schemaVersion: number; fingerprint: LibraryFingerprint; syncedAt: number; songCount: number };
  export type MirrorData = MirrorRecords & { meta: MirrorMeta };
  export type SyncProgress = { done: number; total: number };
  ```
- Produces (`src/lib/mirror/mappers.ts`): `mapMirrorSong(song: KodiLinkedSong): MirrorSong`, `mapMirrorAlbum(album: KodiAlbum, genreIds: GenreId[]): MirrorAlbum`.
- Produces (`src/lib/mirror/download.ts`):
  - `export const SONG_PAGE_SIZE = 2000;`
  - `export type FingerprintApi = Pick<KodiApi, 'getLibraryStamps' | 'countLibrary'>;`
  - `export type DownloadApi = Pick<KodiApi, 'getGenres' | 'getArtists' | 'getAlbums' | 'getSongsPage'>;`
  - `readFingerprint(api: FingerprintApi): Promise<LibraryFingerprint>`
  - `sameFingerprint(a: LibraryFingerprint, b: LibraryFingerprint): boolean`
  - `downloadLibrary(api: DownloadApi, options?: { pageSize?: number; onProgress?: (progress: SyncProgress) => void }): Promise<MirrorRecords>`
  - `class MirrorDownloadError extends Error`
- Produces (`tests/helpers/mirror-records.ts`): `mirrorArtist`, `mirrorGenre`, `mirrorAlbum`, `mirrorSong`, `sampleRecords()`, `kodiLinkedSong` (exact code below; later tasks use them).

- [ ] **Step 1: Add the test helpers**

Create `tests/helpers/mirror-records.ts`:

```ts
import type { KodiLinkedSong } from '../../src/lib/kodi/api/types';
import { kodiAlbumId, kodiArtistId, kodiGenreId, kodiTrackId } from '../../src/lib/library/ids';
import { sortKey } from '../../src/lib/library/sort';
import type { ArtistSummary, GenreSummary } from '../../src/lib/library/types';
import type { MirrorAlbum, MirrorRecords, MirrorSong } from '../../src/lib/mirror/types';

export function mirrorArtist(id: number, name: string): ArtistSummary {
  return { id: kodiArtistId(id), name, sortName: sortKey(name), artwork: undefined };
}

export function mirrorGenre(id: number, name: string): GenreSummary {
  return { id: kodiGenreId(id), name };
}

export function mirrorAlbum(
  id: number,
  title: string,
  options: {
    artist?: string;
    artistIds?: number[];
    genreIds?: number[];
    year?: number;
    compilation?: boolean;
  } = {},
): MirrorAlbum {
  const artist = options.artist ?? '';
  return {
    id: kodiAlbumId(id),
    title,
    displayArtist: artist,
    year: options.year,
    artwork: undefined,
    sortTitle: sortKey(title),
    sortArtist: sortKey(artist),
    isCompilation: options.compilation ?? false,
    artistIds: (options.artistIds ?? []).map(kodiArtistId),
    genreIds: (options.genreIds ?? []).map(kodiGenreId),
  };
}

export function mirrorSong(
  id: number,
  title: string,
  options: {
    album: MirrorAlbum;
    artist?: string;
    artistIds?: number[];
    genreIds?: number[];
    track?: number;
    disc?: number;
    duration?: number;
  },
): MirrorSong {
  return {
    id: kodiTrackId(id),
    title,
    displayArtist: options.artist ?? options.album.displayArtist,
    albumId: options.album.id,
    albumTitle: options.album.title,
    disc: options.disc ?? 1,
    trackNumber: options.track ?? 1,
    duration: options.duration ?? 180,
    artwork: undefined,
    artistIds: (options.artistIds ?? []).map(kodiArtistId),
    genreIds: (options.genreIds ?? []).map(kodiGenreId),
  };
}

/** A small library shaped like the dockerized sample: own albums, a sampler, accents, two discs. */
export function sampleRecords(): MirrorRecords {
  const arrival = mirrorAlbum(3, 'Arrival', { artist: 'ABBA', artistIds: [4], genreIds: [1], year: 1976 });
  const abbeyRoad = mirrorAlbum(2, 'Abbey Road', { artist: 'The Beatles', artistIds: [5], genreIds: [2] });
  const kuschelrock = mirrorAlbum(6, 'Kuschelrock 5', {
    artist: 'Various Artists',
    artistIds: [2],
    genreIds: [1],
    compilation: true,
  });
  const zweiSeiten = mirrorAlbum(9, 'Zwei Seiten', { artist: 'Testband', artistIds: [6], genreIds: [2] });
  return {
    genres: [mirrorGenre(1, 'Pop'), mirrorGenre(2, 'Rock'), mirrorGenre(3, 'Liedermacher')],
    artists: [
      mirrorArtist(2, 'Various Artists'),
      mirrorArtist(4, 'ABBA'),
      mirrorArtist(5, 'The Beatles'),
      mirrorArtist(6, 'Testband'),
      mirrorArtist(7, 'Scorpions'),
    ],
    albums: [arrival, abbeyRoad, kuschelrock, zweiSeiten],
    songs: [
      mirrorSong(10, 'Dancing Queen', { album: arrival, artistIds: [4], genreIds: [1], track: 1 }),
      mirrorSong(11, 'Money, Money, Money', { album: arrival, artistIds: [4], genreIds: [1], track: 2 }),
      mirrorSong(18, 'Waterloo', { album: arrival, artistIds: [4], genreIds: [1], track: 3 }),
      mirrorSong(12, 'Something', { album: abbeyRoad, artistIds: [5], genreIds: [2], track: 2 }),
      mirrorSong(13, 'Come Together', { album: abbeyRoad, artistIds: [5], genreIds: [2], track: 1 }),
      mirrorSong(14, 'Fernando', { album: kuschelrock, artist: 'ABBA', artistIds: [4], genreIds: [1], track: 1 }),
      mirrorSong(15, 'Wind of Change', {
        album: kuschelrock,
        artist: 'Scorpions',
        artistIds: [7],
        genreIds: [1],
        track: 2,
      }),
      mirrorSong(16, 'Hakštok', { album: zweiSeiten, artistIds: [6], genreIds: [2], disc: 2, track: 1 }),
      mirrorSong(17, 'Straße', { album: zweiSeiten, artistIds: [6], genreIds: [2], disc: 1, track: 1 }),
    ],
  };
}

export function kodiLinkedSong(
  songid: number,
  title: string,
  options: { albumid?: number; artistid?: number[]; genreid?: number[] } = {},
): KodiLinkedSong {
  return {
    songid,
    label: title,
    title,
    displayartist: 'ABBA',
    albumid: options.albumid ?? 3,
    album: 'Arrival',
    track: songid,
    disc: 1,
    duration: 200,
    thumbnail: '',
    artistid: options.artistid ?? [4],
    genreid: options.genreid ?? [],
  };
}
```

- [ ] **Step 2: Write the failing tests**

Create `tests/unit/mirror/mappers.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import type { KodiAlbum } from '../../../src/lib/kodi/api/types';
import { kodiGenreId } from '../../../src/lib/library/ids';
import { mapMirrorAlbum, mapMirrorSong } from '../../../src/lib/mirror/mappers';
import { kodiLinkedSong } from '../../helpers/mirror-records';

describe('mirror mappers', () => {
  it('maps a song with deduplicated artist and genre links', () => {
    const song = mapMirrorSong(kodiLinkedSong(10, 'Fernando', { artistid: [4, 4], genreid: [1] }));
    expect(song.id).toBe('k:10');
    expect(song.albumId).toBe('k:3');
    expect(song.title).toBe('Fernando');
    expect(song.artistIds).toEqual(['k:4']);
    expect(song.genreIds).toEqual(['k:1']);
  });

  it('maps an album with album artists, compilation flag and the given genres', () => {
    const album: KodiAlbum = {
      albumid: 6,
      label: 'Kuschelrock 5',
      title: 'Kuschelrock 5',
      displayartist: 'Various Artists',
      year: 0,
      thumbnail: '',
      compilation: true,
      artistid: [2, 2],
    };
    const mapped = mapMirrorAlbum(album, [kodiGenreId(1)]);
    expect(mapped.id).toBe('k:6');
    expect(mapped.isCompilation).toBe(true);
    expect(mapped.artistIds).toEqual(['k:2']);
    expect(mapped.genreIds).toEqual(['k:1']);
    expect(mapped.year).toBeUndefined();
  });

  it('treats a missing album artist list as empty', () => {
    const album: KodiAlbum = {
      albumid: 7,
      label: 'Ohne Cover',
      title: 'Ohne Cover',
      displayartist: 'Namenlos',
      year: 2001,
      thumbnail: '',
      compilation: false,
    };
    expect(mapMirrorAlbum(album, []).artistIds).toEqual([]);
  });
});
```

Create `tests/unit/mirror/download.test.ts`:

```ts
import { describe, expect, it, vi } from 'vitest';
import type { KodiAlbum, KodiLinkedSong } from '../../../src/lib/kodi/api/types';
import {
  downloadLibrary,
  MirrorDownloadError,
  readFingerprint,
  sameFingerprint,
} from '../../../src/lib/mirror/download';
import type { SyncProgress } from '../../../src/lib/mirror/types';
import { kodiLinkedSong } from '../../helpers/mirror-records';

function kodiAlbum(albumid: number, title: string, artistid: number[]): KodiAlbum {
  return {
    albumid,
    label: title,
    title,
    displayartist: '',
    year: 0,
    thumbnail: '',
    compilation: false,
    artistid,
  };
}

function downloadApi(songs: KodiLinkedSong[]) {
  return {
    getGenres: vi.fn(async () => [
      { genreid: 1, label: 'Pop', title: 'Pop' },
      { genreid: 2, label: 'Rock', title: 'Rock' },
    ]),
    getArtists: vi.fn(async () => [{ artistid: 4, artist: 'ABBA', label: 'ABBA', thumbnail: '' }]),
    getAlbums: vi.fn(async () => [kodiAlbum(3, 'Arrival', [4]), kodiAlbum(6, 'Kuschelrock 5', [2])]),
    getSongsPage: vi.fn(async (start: number, end: number) => ({
      items: songs.slice(start, end),
      total: songs.length,
    })),
  };
}

describe('fingerprint', () => {
  const base = { stamps: { a: '1', b: '2' }, songs: 3, albums: 2, artists: 1 };

  it('ignores the order of stamp names', () => {
    expect(sameFingerprint(base, { ...base, stamps: { b: '2', a: '1' } })).toBe(true);
  });

  it('differs when a stamp or a count differs', () => {
    expect(sameFingerprint(base, { ...base, stamps: { a: '1', b: '3' } })).toBe(false);
    expect(sameFingerprint(base, { ...base, songs: 4 })).toBe(false);
  });

  it('reads stamps and counts from Kodi', async () => {
    const api = {
      getLibraryStamps: vi.fn(async () => ({ songsmodified: 'x' })),
      countLibrary: vi.fn(async () => ({ songs: 28, albums: 9, artists: 11 })),
    };
    expect(await readFingerprint(api)).toEqual({
      stamps: { songsmodified: 'x' },
      songs: 28,
      albums: 9,
      artists: 11,
    });
  });
});

describe('downloadLibrary', () => {
  it('downloads songs page by page and reports progress', async () => {
    const songs = [1, 2, 3, 4, 5].map((id) => kodiLinkedSong(id, `Song ${id}`));
    const api = downloadApi(songs);
    const progress: SyncProgress[] = [];
    const records = await downloadLibrary(api, { pageSize: 2, onProgress: (p) => progress.push(p) });
    expect(api.getSongsPage.mock.calls).toEqual([
      [0, 2],
      [2, 4],
      [4, 6],
    ]);
    expect(progress).toEqual([
      { done: 2, total: 5 },
      { done: 4, total: 5 },
      { done: 5, total: 5 },
    ]);
    expect(records.songs.map((song) => song.id)).toEqual(['k:1', 'k:2', 'k:3', 'k:4', 'k:5']);
    expect(records.artists.map((artist) => artist.name)).toEqual(['ABBA']);
    expect(records.genres.map((genre) => genre.name)).toEqual(['Pop', 'Rock']);
  });

  it("derives each album's genres from its songs", async () => {
    const api = downloadApi([
      kodiLinkedSong(1, 'A', { albumid: 3, genreid: [1] }),
      kodiLinkedSong(2, 'B', { albumid: 3, genreid: [1, 2] }),
      kodiLinkedSong(3, 'C', { albumid: 6, genreid: [] }),
    ]);
    const { albums } = await downloadLibrary(api);
    const byId = new Map(albums.map((album) => [album.id, album]));
    expect([...byId.get('k:3' as never)!.genreIds].sort()).toEqual(['k:1', 'k:2']);
    expect(byId.get('k:6' as never)!.genreIds).toEqual([]);
    expect(byId.get('k:3' as never)!.artistIds).toEqual(['k:4']);
  });

  it('accepts an empty library', async () => {
    const records = await downloadLibrary(downloadApi([]));
    expect(records.songs).toEqual([]);
  });

  it('fails when Kodi lists a song twice', async () => {
    const api = downloadApi([kodiLinkedSong(1, 'A'), kodiLinkedSong(1, 'A')]);
    await expect(downloadLibrary(api, { pageSize: 1 })).rejects.toBeInstanceOf(MirrorDownloadError);
  });

  it('fails when fewer songs arrive than Kodi announced', async () => {
    const api = downloadApi([kodiLinkedSong(1, 'A')]);
    api.getSongsPage.mockResolvedValue({ items: [], total: 1 });
    await expect(downloadLibrary(api)).rejects.toBeInstanceOf(MirrorDownloadError);
  });
});
```

- [ ] **Step 3: Run to verify they fail**

Run: `npx vitest run tests/unit/mirror`
Expected: FAIL — cannot resolve `src/lib/mirror/mappers` / `download`.

- [ ] **Step 4: Implement**

Create `src/lib/mirror/types.ts`:

```ts
import type { ArtistId, GenreId } from '../library/ids';
import type { AlbumSummary, ArtistSummary, GenreSummary, Track } from '../library/types';

/** Bump when the shape of stored records changes; stored data with another version is resynced. */
export const SCHEMA_VERSION = 1;

/** A song as the mirror keeps it: a Track plus its song artists and genres. */
export type MirrorSong = Track & { artistIds: ArtistId[]; genreIds: GenreId[] };

/** An album plus its album artists and the genres of its songs. */
export type MirrorAlbum = AlbumSummary & {
  isCompilation: boolean;
  artistIds: ArtistId[];
  genreIds: GenreId[];
};

export type MirrorRecords = {
  songs: MirrorSong[];
  albums: MirrorAlbum[];
  artists: ArtistSummary[];
  genres: GenreSummary[];
};

/** What Kodi reports about its library's state; a different fingerprint means "download again". */
export type LibraryFingerprint = {
  stamps: Record<string, string>;
  songs: number;
  albums: number;
  artists: number;
};

export type MirrorMeta = {
  schemaVersion: number;
  fingerprint: LibraryFingerprint;
  syncedAt: number;
  songCount: number;
};

export type MirrorData = MirrorRecords & { meta: MirrorMeta };

export type SyncProgress = { done: number; total: number };
```

Create `src/lib/mirror/mappers.ts`:

```ts
import type { KodiAlbum, KodiLinkedSong } from '../kodi/api/types';
import { kodiArtistId, kodiGenreId, type GenreId } from '../library/ids';
import { mapAlbumSummary, mapTrack } from '../library/mappers';
import type { MirrorAlbum, MirrorSong } from './types';

/** Kodi repeats ids in some link lists (e.g. albumartistid [2, 2]). */
function unique(ids: readonly number[]): number[] {
  return [...new Set(ids)];
}

export function mapMirrorSong(song: KodiLinkedSong): MirrorSong {
  return {
    ...mapTrack(song),
    artistIds: unique(song.artistid ?? []).map(kodiArtistId),
    genreIds: unique(song.genreid ?? []).map(kodiGenreId),
  };
}

/** Kodi has no album genre ids; the caller passes the genres of the album's songs. */
export function mapMirrorAlbum(album: KodiAlbum, genreIds: GenreId[]): MirrorAlbum {
  return {
    ...mapAlbumSummary(album),
    isCompilation: album.compilation,
    artistIds: unique(album.artistid ?? []).map(kodiArtistId),
    genreIds,
  };
}
```

Create `src/lib/mirror/download.ts`:

```ts
import type { KodiApi } from '../kodi/api/api';
import { kodiAlbumId, type AlbumId, type GenreId } from '../library/ids';
import { mapArtistSummary, mapGenre } from '../library/mappers';
import { mapMirrorAlbum, mapMirrorSong } from './mappers';
import type { LibraryFingerprint, MirrorRecords, MirrorSong, SyncProgress } from './types';

export const SONG_PAGE_SIZE = 2000;

export type FingerprintApi = Pick<KodiApi, 'getLibraryStamps' | 'countLibrary'>;
export type DownloadApi = Pick<KodiApi, 'getGenres' | 'getArtists' | 'getAlbums' | 'getSongsPage'>;

/** Kodi answered inconsistently (e.g. the library changed between pages). */
export class MirrorDownloadError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MirrorDownloadError';
  }
}

export async function readFingerprint(api: FingerprintApi): Promise<LibraryFingerprint> {
  const [stamps, counts] = await Promise.all([api.getLibraryStamps(), api.countLibrary()]);
  return { stamps, ...counts };
}

export function sameFingerprint(a: LibraryFingerprint, b: LibraryFingerprint): boolean {
  if (a.songs !== b.songs || a.albums !== b.albums || a.artists !== b.artists) return false;
  const names = new Set([...Object.keys(a.stamps), ...Object.keys(b.stamps)]);
  for (const name of names) if (a.stamps[name] !== b.stamps[name]) return false;
  return true;
}

export async function downloadLibrary(
  api: DownloadApi,
  options: { pageSize?: number; onProgress?: (progress: SyncProgress) => void } = {},
): Promise<MirrorRecords> {
  const pageSize = options.pageSize ?? SONG_PAGE_SIZE;
  const genres = (await api.getGenres()).map(mapGenre);
  const artists = (await api.getArtists()).map(mapArtistSummary);
  const kodiAlbums = await api.getAlbums();

  const songs: MirrorSong[] = [];
  const seen = new Set<number>();
  let total = Number.POSITIVE_INFINITY;
  for (let start = 0; start < total; start += pageSize) {
    const page = await api.getSongsPage(start, start + pageSize);
    total = page.total;
    for (const song of page.items) {
      if (seen.has(song.songid)) throw new MirrorDownloadError(`Song ${song.songid} listed twice`);
      seen.add(song.songid);
      songs.push(mapMirrorSong(song));
    }
    options.onProgress?.({ done: songs.length, total });
    if (page.items.length === 0) break;
  }
  if (songs.length !== total) {
    throw new MirrorDownloadError(`Expected ${total} songs, received ${songs.length}`);
  }

  const genresByAlbum = new Map<AlbumId, Set<GenreId>>();
  for (const song of songs) {
    let set = genresByAlbum.get(song.albumId);
    if (!set) genresByAlbum.set(song.albumId, (set = new Set()));
    for (const genreId of song.genreIds) set.add(genreId);
  }
  const albums = kodiAlbums.map((album) =>
    mapMirrorAlbum(album, [...(genresByAlbum.get(kodiAlbumId(album.albumid)) ?? [])]),
  );
  return { songs, albums, artists, genres };
}
```

Note: the empty-library loop runs once (`start = 0 < Infinity`), gets `total = 0`, reports `{ done: 0, total: 0 }` and stops.

- [ ] **Step 5: Run tests, check, lint**

Run: `npx vitest run tests/unit/mirror && npm test && npm run check && npm run lint`
Expected: all PASS.

- [ ] **Step 6: Commit**

```bash
git add src/lib/mirror tests/helpers/mirror-records.ts tests/unit/mirror
git commit -m "feat(mirror): library records, fingerprint and paged download" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01MrxP7J429zWcBd7BbBZ7TX"
```

---

### Task 3: IndexedDB mirror store

**Files:**
- Modify: `package.json`, `package-lock.json` (dev dependency `fake-indexeddb`)
- Create: `src/lib/mirror/store.ts`
- Create: `tests/helpers/memory-mirror-store.ts`
- Test: `tests/unit/mirror/store.test.ts`

**Interfaces:**
- Consumes (Task 2): `MirrorData`, `MirrorMeta`, `SCHEMA_VERSION`; `sampleRecords()`.
- Produces:
  ```ts
  export interface MirrorStore {
    /** The stored mirror, or null if there is none or it has another schema version or is inconsistent. */
    load(): Promise<MirrorData | null>;
    /** Replaces everything in one transaction; on failure the previous data stays. */
    replace(data: MirrorData): Promise<void>;
  }
  export class IndexedDbMirrorStore implements MirrorStore {
    static open(factory: IDBFactory | undefined): Promise<IndexedDbMirrorStore>;
  }
  ```
  `tests/helpers/memory-mirror-store.ts`: `class MemoryMirrorStore implements MirrorStore { data: MirrorData | null; failWrites: boolean; writes: number; constructor(data?: MirrorData | null) }`.

- [ ] **Step 1: Install the dev dependency**

Run: `npm install --save-dev fake-indexeddb@^6.2.8`
Expected: `package.json` devDependencies gain `"fake-indexeddb": "^6.2.8"`.

- [ ] **Step 2: Write the in-memory helper and the failing tests**

Create `tests/helpers/memory-mirror-store.ts`:

```ts
import type { MirrorStore } from '../../src/lib/mirror/store';
import type { MirrorData } from '../../src/lib/mirror/types';

/** MirrorStore without IndexedDB, for MirrorSync tests. */
export class MemoryMirrorStore implements MirrorStore {
  data: MirrorData | null;
  failWrites = false;
  writes = 0;

  constructor(data: MirrorData | null = null) {
    this.data = data;
  }

  async load(): Promise<MirrorData | null> {
    return this.data ? structuredClone(this.data) : null;
  }

  async replace(data: MirrorData): Promise<void> {
    if (this.failWrites) throw new DOMException('Quota exceeded', 'QuotaExceededError');
    this.writes++;
    this.data = structuredClone(data);
  }
}
```

Create `tests/unit/mirror/store.test.ts`:

```ts
// @vitest-environment node
import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it } from 'vitest';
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

  it('rejects when IndexedDB is not available', async () => {
    await expect(IndexedDbMirrorStore.open(undefined)).rejects.toThrow(/IndexedDB/);
  });
});
```

- [ ] **Step 3: Run to verify they fail**

Run: `npx vitest run tests/unit/mirror/store.test.ts`
Expected: FAIL — cannot resolve `src/lib/mirror/store`.

- [ ] **Step 4: Implement**

Create `src/lib/mirror/store.ts`:

```ts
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
    return new IndexedDbMirrorStore(await request(req));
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
```

- [ ] **Step 5: Run tests, check, lint**

Run: `npx vitest run tests/unit/mirror/store.test.ts && npm test && npm run check && npm run lint`
Expected: all PASS.

- [ ] **Step 6: Commit**

```bash
git add package.json package-lock.json src/lib/mirror/store.ts tests/helpers/memory-mirror-store.ts tests/unit/mirror/store.test.ts
git commit -m "feat(mirror): IndexedDB store with atomic replace" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01MrxP7J429zWcBd7BbBZ7TX"
```

---

### Task 4: MirrorSync

**Files:**
- Create: `src/lib/mirror/mirror-sync.svelte.ts`
- Test: `tests/unit/mirror/mirror-sync.test.ts`

**Interfaces:**
- Consumes: `readFingerprint`, `sameFingerprint`, `downloadLibrary`, `FingerprintApi`, `DownloadApi` (Task 2); `MirrorStore` (Task 3); `MemoryMirrorStore`, `kodiLinkedSong` (helpers).
- Produces:
  ```ts
  export type MirrorSyncStatus = 'idle' | 'checking' | 'syncing' | 'failed';
  export type SyncApi = FingerprintApi & DownloadApi;
  export class MirrorSync {
    status: MirrorSyncStatus;            // $state
    progress: SyncProgress | null;       // $state.raw
    lastSyncedAt: number | null;         // $state
    songCount: number | null;            // $state
    error: Error | null;                 // $state
    available: boolean;                  // $state; false = IndexedDB unusable this session
    constructor(api: SyncApi, options: {
      openStore: () => Promise<MirrorStore>;
      isBusy: () => boolean;             // Kodi scan/clean running
      onData: (data: MirrorData) => void; // hand a stored or freshly synced mirror to the app; may throw
      now?: () => number;
      pageSize?: number;
    });
    load(): Promise<void>;               // once; never rejects
    check(options?: { force?: boolean }): Promise<void>; // never rejects; coalesces
  }
  ```

- [ ] **Step 1: Write the failing tests**

Create `tests/unit/mirror/mirror-sync.test.ts`:

```ts
import { describe, expect, it, vi } from 'vitest';
import type { KodiLinkedSong } from '../../../src/lib/kodi/api/types';
import { readFingerprint } from '../../../src/lib/mirror/download';
import { MirrorSync } from '../../../src/lib/mirror/mirror-sync.svelte';
import { SCHEMA_VERSION, type MirrorData } from '../../../src/lib/mirror/types';
import { MemoryMirrorStore } from '../../helpers/memory-mirror-store';
import { kodiLinkedSong, sampleRecords } from '../../helpers/mirror-records';

function kodi(songs: KodiLinkedSong[] = [kodiLinkedSong(1, 'A'), kodiLinkedSong(2, 'B'), kodiLinkedSong(3, 'C')]) {
  const state = { songs, stamps: { songsmodified: '2026-11-29 10:00:00' } as Record<string, string> };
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
    openStore: () => (options.openFails ? Promise.reject(new Error('no idb')) : Promise.resolve(store)),
    isBusy: () => busy,
    onData,
    now: () => 5000,
    pageSize: 2,
  });
  return { sync, api, state, store, onData, setBusy: (value: boolean) => (busy = value) };
}

describe('MirrorSync.load', () => {
  it('hands a stored mirror to the app', async () => {
    const { api } = kodi();
    const { sync, onData } = setup({ store: new MemoryMirrorStore(await storedFor(api)) });
    await sync.load();
    expect(onData).toHaveBeenCalledOnce();
    expect(sync.songCount).toBe(9);
    expect(sync.lastSyncedAt).toBe(1000);
  });

  it('marks the mirror unavailable when IndexedDB cannot be opened', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { sync, api } = setup({ openFails: true });
    await sync.load();
    expect(sync.available).toBe(false);
    await sync.check();
    expect(api.getLibraryStamps).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it('resyncs when the stored mirror cannot be used', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { api } = kodi();
    const { sync, onData } = setup({ store: new MemoryMirrorStore(await storedFor(api)) });
    onData.mockImplementationOnce(() => {
      throw new Error('corrupt');
    });
    await sync.check();
    expect(onData).toHaveBeenCalledTimes(2);
    expect(sync.songCount).toBe(3);
    warn.mockRestore();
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
});
```

- [ ] **Step 2: Run to verify they fail**

Run: `npx vitest run tests/unit/mirror/mirror-sync.test.ts`
Expected: FAIL — cannot resolve `mirror-sync.svelte`.

- [ ] **Step 3: Implement**

Create `src/lib/mirror/mirror-sync.svelte.ts`:

```ts
import {
  downloadLibrary,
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
};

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
    this.#running = this.#drain(force).finally(() => (this.#running = null));
    return this.#running;
  }

  async #load(): Promise<void> {
    try {
      this.#store = await this.#options.openStore();
    } catch (error) {
      this.available = false;
      console.warn('Library mirror unavailable', error);
      return;
    }
    try {
      const data = await this.#store.load();
      if (data) this.#accept(data);
    } catch (error) {
      console.warn('Stored library mirror unusable; it will be downloaded again', error);
    }
  }

  async #drain(force: boolean): Promise<void> {
    await this.load();
    let next: { force: boolean } | null = { force };
    while (next) {
      this.#pending = null;
      await this.#syncOnce(next.force);
      next = this.#pending;
    }
  }

  async #syncOnce(force: boolean): Promise<void> {
    const store = this.#store;
    if (!this.available || !store || this.#options.isBusy()) return;
    this.status = 'checking';
    this.error = null;
    try {
      let before = await readFingerprint(this.#api);
      if (!force && this.#fingerprint && sameFingerprint(before, this.#fingerprint)) {
        this.status = 'idle';
        return;
      }
      for (let attempt = 0; attempt < DOWNLOAD_ATTEMPTS; attempt++) {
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
    this.songCount = data.meta.songCount;
  }
}
```

- [ ] **Step 4: Run tests, check, lint**

Run: `npx vitest run tests/unit/mirror/mirror-sync.test.ts && npm test && npm run check && npm run lint`
Expected: all PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/mirror/mirror-sync.svelte.ts tests/unit/mirror/mirror-sync.test.ts
git commit -m "feat(mirror): MirrorSync keeps the device copy in step with Kodi" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01MrxP7J429zWcBd7BbBZ7TX"
```

---

### Task 5: Fuzzy search index

**Files:**
- Modify: `package.json`, `package-lock.json` (dependency `@leeoniya/ufuzzy`)
- Modify: `src/lib/library/sort.ts` (add `foldText`, `sortKey` uses it)
- Create: `src/lib/mirror/search-index.ts`
- Test: `tests/unit/library/sort.test.ts`
- Test: `tests/unit/mirror/search-index.test.ts`

**Interfaces:**
- Consumes: `MirrorAlbum`, `MirrorSong` (Task 2); `ArtistSummary`, `SearchResults`, `ResultGroup`, `SEARCH_LIMIT`, `compareKeys`, `sortKey`; `sampleRecords`, `mirrorAlbum`, `mirrorSong` (helpers).
- Produces:
  - `foldText(value: string): string` in `src/lib/library/sort.ts`
  - `export const RANKED_TERMS = 3;`
  - `class SearchIndex { constructor(records: { artists: readonly ArtistSummary[]; albums: readonly MirrorAlbum[]; songs: readonly MirrorSong[] }); search(query: string, limit?: number): SearchResults }`

- [ ] **Step 1: Install uFuzzy**

Run: `npm install @leeoniya/ufuzzy@^1.0.19`
Expected: `dependencies` gain `"@leeoniya/ufuzzy": "^1.0.19"`.

- [ ] **Step 2: Write the failing tests**

Append to `tests/unit/library/sort.test.ts` (add `foldText` to the import from `sort`):

```ts
describe('foldText', () => {
  it('lower-cases and removes accents', () => {
    expect(foldText('Hakštok Björk Sinéad')).toBe('hakstok bjork sinead');
  });

  it('spells out letters that have no combining accent', () => {
    expect(foldText('Straße Ærø Œuvre Łódź Đorđe')).toBe('strasse aero oeuvre lodz dorde');
  });

  it('keeps spacing and punctuation', () => {
    expect(foldText(' Money, Money ')).toBe(' money, money ');
  });
});
```

Create `tests/unit/mirror/search-index.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { SearchIndex } from '../../../src/lib/mirror/search-index';
import type { MirrorSong } from '../../../src/lib/mirror/types';
import { mirrorAlbum, mirrorSong, sampleRecords } from '../../helpers/mirror-records';

const index = new SearchIndex(sampleRecords());
const titles = (items: { title: string }[]) => items.map((item) => item.title);

describe('SearchIndex', () => {
  it('forgives one typo in a longer word', () => {
    expect(index.search('beatels').artists.items.map((a) => a.name)).toEqual(['The Beatles']);
    expect(titles(index.search('fernado').tracks.items)).toEqual(['Fernando']);
  });

  it('ignores accents and case, and folds ß', () => {
    expect(titles(index.search('HAKSTOK').tracks.items)).toEqual(['Hakštok']);
    expect(titles(index.search('strasse').tracks.items)).toEqual(['Straße']);
  });

  it('matches words across title, artist and album, in any order', () => {
    expect(titles(index.search('waterloo abba').tracks.items)).toEqual(['Waterloo']);
    expect(titles(index.search('abba waterloo').tracks.items)).toEqual(['Waterloo']);
    expect(titles(index.search('abba arrival').albums.items)).toEqual(['Arrival']);
  });

  it("finds an artist's albums by the artist's name", () => {
    expect(titles(index.search('abba').albums.items)).toContain('Arrival');
  });

  it('does not allow typos in short words', () => {
    expect(index.search('aba').artists.total).toBe(0);
  });

  it('still requires every word of a long query, without ranking', () => {
    const result = index.search('come together beatles abbey');
    expect(titles(result.tracks.items)).toEqual(['Come Together']);
  });

  it('caps each group and reports the total', () => {
    // "abba" would also match "Abbey Road" (one typo), so use an unambiguous word.
    const result = index.search('arrival', 1);
    expect(result.tracks.items).toHaveLength(1);
    expect(result.tracks.total).toBe(3);
  });

  it('finds nothing for a query without letters or digits', () => {
    const result = index.search('!!');
    expect([result.artists.total, result.albums.total, result.tracks.total]).toEqual([0, 0, 0]);
  });

  it('lists unranked matches alphabetically', () => {
    const album = mirrorAlbum(1, 'Love');
    const songs: MirrorSong[] = ['Zebra love', 'Alpha love', 'Mango love', 'Beta love', 'Kilo love'].map(
      (title, i) => mirrorSong(100 + i, title, { album }),
    );
    const many = new SearchIndex({ artists: [], albums: [], songs });
    // Five terms exceed RANKED_TERMS, so uFuzzy only filters.
    const result = many.search('love o e a l');
    expect(titles(result.tracks.items)).toEqual([...titles(result.tracks.items)].sort());
  });

  it('answers a 20,000-song library quickly', () => {
    const words = 'love night heart time dance song baby fire rain sun moon blue river road home'.split(' ');
    let seed = 1;
    const pick = () => words[(seed = (seed * 16807) % 2147483647) % words.length]!;
    const albums = Array.from({ length: 1500 }, (_, i) =>
      mirrorAlbum(i + 1, `Album ${i} ${pick()}`, { artist: `Artist ${i % 3000}` }),
    );
    const songs = Array.from({ length: 20_000 }, (_, i) =>
      mirrorSong(i + 1, `${pick()} ${pick()} ${pick()}`, {
        album: albums[i % albums.length]!,
        artist: `Artist ${i % 3000} ${pick()}`,
      }),
    );
    const big = new SearchIndex({ artists: [], albums, songs });
    big.search('warm up');
    for (const query of ['lo', 'love', 'love nigth', 'night love', 'artist 12', 'dnace river']) {
      const started = performance.now();
      big.search(query);
      expect(performance.now() - started).toBeLessThan(50);
    }
  });
});
```

- [ ] **Step 3: Run to verify they fail**

Run: `npx vitest run tests/unit/library/sort.test.ts tests/unit/mirror/search-index.test.ts`
Expected: FAIL — `foldText` not exported; `search-index` cannot be resolved.

- [ ] **Step 4: Implement**

In `src/lib/library/sort.ts`, replace `sortKey` with:

```ts
/** Letters that NFD does not split into a base letter plus accent. */
const SPELLED_OUT: Record<string, string> = { ß: 'ss', æ: 'ae', œ: 'oe', ø: 'o', ł: 'l', đ: 'd' };

/** Lower case without accents: what sorting and searching compare. */
export function foldText(value: string): string {
  return value
    .toLocaleLowerCase('de')
    .replace(/[ßæœøłđ]/g, (letter) => SPELLED_OUT[letter] ?? letter)
    .normalize('NFD')
    .replace(/\p{M}/gu, '');
}

export function sortKey(value: string): string {
  let key = foldText(value.trim());
  for (const article of LEADING_ARTICLES) {
    if (key.startsWith(article) && key.length > article.length) {
      key = key.slice(article.length);
      break;
    }
  }
  return key;
}
```

Create `src/lib/mirror/search-index.ts`:

```ts
import uFuzzy from '@leeoniya/ufuzzy';
import { SEARCH_LIMIT } from '../library/repository';
import { compareKeys, foldText, sortKey } from '../library/sort';
import type { ArtistSummary, ResultGroup, SearchResults } from '../library/types';
import type { MirrorAlbum, MirrorSong } from './types';

/** Queries with up to this many terms are ranked; longer ones are only filtered (uFuzzy permutes terms). */
export const RANKED_TERMS = 3;
/** Shorter terms must match exactly; "ab" with one typo would match nearly everything. */
const TYPO_MIN_LENGTH = 4;
const SEARCHABLE = /[a-z0-9]/;

const fuzzy = new uFuzzy({
  intraMode: 1,
  intraRules: (term) => {
    const typo: 0 | 1 = term.length >= TYPO_MIN_LENGTH ? 1 : 0;
    return {
      intraSlice: [1, Number.POSITIVE_INFINITY] as [number, number],
      intraIns: typo,
      intraSub: typo,
      intraTrn: typo,
      intraDel: typo,
    };
  },
  compare: compareKeys,
});

type Group<T> = { items: T[]; haystack: string[] };
type Groups = { artists: Group<ArtistSummary>; albums: Group<MirrorAlbum>; songs: Group<MirrorSong> };

/** Items in collation order plus their folded search texts, so unranked matches come out alphabetical. */
function group<T>(items: readonly T[], key: (item: T) => string, text: (item: T) => string): Group<T> {
  const sorted = items
    .map((item) => ({ item, key: key(item) }))
    .sort((a, b) => compareKeys(a.key, b.key))
    .map((entry) => entry.item);
  return { items: sorted, haystack: sorted.map((item) => foldText(text(item))) };
}

function find<T>(target: Group<T>, needle: string, limit: number): ResultGroup<T> {
  const [idxs, info, order] = fuzzy.search(target.haystack, needle, RANKED_TERMS);
  if (!idxs) return { items: [], total: 0 };
  if (info && order) {
    return {
      items: order.slice(0, limit).map((i) => target.items[info.idx[i]!]!),
      total: order.length,
    };
  }
  const sorted = [...idxs].sort((a, b) => a - b);
  return { items: sorted.slice(0, limit).map((i) => target.items[i]!), total: sorted.length };
}

const empty = <T>(): ResultGroup<T> => ({ items: [], total: 0 });

/** uFuzzy search over the mirror; haystacks are built on the first search. */
export class SearchIndex {
  readonly #records: {
    artists: readonly ArtistSummary[];
    albums: readonly MirrorAlbum[];
    songs: readonly MirrorSong[];
  };
  #groups: Groups | null = null;

  constructor(records: {
    artists: readonly ArtistSummary[];
    albums: readonly MirrorAlbum[];
    songs: readonly MirrorSong[];
  }) {
    this.#records = records;
  }

  search(query: string, limit: number = SEARCH_LIMIT): SearchResults {
    const needle = foldText(query).trim();
    if (!SEARCHABLE.test(needle)) return { artists: empty(), albums: empty(), tracks: empty() };
    const groups = (this.#groups ??= this.#build());
    return {
      artists: find(groups.artists, needle, limit),
      albums: find(groups.albums, needle, limit),
      tracks: find(groups.songs, needle, limit),
    };
  }

  #build(): Groups {
    const { artists, albums, songs } = this.#records;
    return {
      artists: group(artists, (artist) => artist.sortName, (artist) => artist.name),
      // Title first: uFuzzy ranks earlier matches higher.
      albums: group(
        albums,
        (album) => `${album.sortTitle} ${album.sortArtist}`,
        (album) => `${album.title} · ${album.displayArtist}`,
      ),
      songs: group(
        songs,
        (song) => `${sortKey(song.title)} ${sortKey(song.displayArtist)}`,
        (song) => `${song.title} · ${song.displayArtist} · ${song.albumTitle}`,
      ),
    };
  }
}
```

- [ ] **Step 5: Run tests, check, lint**

Run: `npx vitest run tests/unit/library/sort.test.ts tests/unit/mirror/search-index.test.ts && npm test && npm run check && npm run lint`
Expected: all PASS. If `aba` or the 4-term case fails, print `index.search(...)` and compare with uFuzzy's `intraRules`/`outOfOrder` behaviour before changing the expectation — the spec's rules (§6.2) are the reference.

- [ ] **Step 6: Commit**

```bash
git add package.json package-lock.json src/lib/library/sort.ts src/lib/mirror/search-index.ts tests/unit/library/sort.test.ts tests/unit/mirror/search-index.test.ts
git commit -m "feat(mirror): typo- and accent-tolerant search index with uFuzzy" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01MrxP7J429zWcBd7BbBZ7TX"
```

---

### Task 6: MirrorRepository

**Files:**
- Create: `src/lib/library/album-detail.ts`
- Modify: `src/lib/library/mappers.ts` (`mapAlbumDetail` uses `toAlbumDetail`)
- Create: `src/lib/mirror/mirror-repository.ts`
- Test: `tests/unit/mirror/mirror-repository.test.ts`

**Interfaces:**
- Consumes: `MirrorRecords` (Task 2); `SearchIndex` (Task 5); `LibraryRepository`, `AlbumNotFoundError`, `ArtistNotFoundError`, `GenreNotFoundError`, `artistPlayOrder`, `compareKeys`; `sampleRecords` (helper).
- Produces:
  - `src/lib/library/album-detail.ts`: `albumTrackOrder(a: Track, b: Track): number`, `toAlbumDetail(summary: AlbumSummary, isCompilation: boolean, tracks: readonly Track[]): AlbumDetail`
  - `class MirrorRepository implements LibraryRepository { constructor(records: MirrorRecords) }` — the constructor throws on malformed records (used by `MirrorSync` to detect unusable stored data).

- [ ] **Step 1: Write the failing tests**

Create `tests/unit/mirror/mirror-repository.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import type { AlbumId, ArtistId, GenreId } from '../../../src/lib/library/ids';
import {
  AlbumNotFoundError,
  ArtistNotFoundError,
  GenreNotFoundError,
} from '../../../src/lib/library/repository';
import { MirrorRepository } from '../../../src/lib/mirror/mirror-repository';
import type { MirrorRecords } from '../../../src/lib/mirror/types';
import { sampleRecords } from '../../helpers/mirror-records';

const repo = new MirrorRepository(sampleRecords());
const ids = (items: { id: string }[]) => items.map((item) => item.id);
const titles = (items: { title: string }[]) => items.map((item) => item.title);

describe('MirrorRepository', () => {
  it('lists all albums by title', async () => {
    expect(titles(await repo.getAlbums())).toEqual(['Abbey Road', 'Arrival', 'Kuschelrock 5', 'Zwei Seiten']);
  });

  it('returns an album with its tracks by disc and track number', async () => {
    const album = await repo.getAlbum('k:9' as AlbumId);
    expect(album.title).toBe('Zwei Seiten');
    expect(titles(album.tracks)).toEqual(['Straße', 'Hakštok']);
    expect(album.discCount).toBe(2);
    expect(album.totalDuration).toBe(360);
    expect(album.isCompilation).toBe(false);
  });

  it('rejects an unknown album', async () => {
    await expect(repo.getAlbum('k:999' as AlbumId)).rejects.toBeInstanceOf(AlbumNotFoundError);
  });

  it('lists all artists by sort name', async () => {
    expect((await repo.getArtists()).map((a) => a.name)).toEqual([
      'ABBA',
      'The Beatles',
      'Scorpions',
      'Testband',
      'Various Artists',
    ]);
  });

  it("returns an artist's own albums and every song they perform", async () => {
    const abba = await repo.getArtist('k:4' as ArtistId);
    expect(abba.artist.name).toBe('ABBA');
    expect(titles(abba.albums)).toEqual(['Arrival']);
    expect(titles(abba.tracks)).toEqual(['Dancing Queen', 'Money, Money, Money', 'Waterloo', 'Fernando']);
  });

  it('counts an album artist as performing every song of the album (as Kodi does)', async () => {
    const various = await repo.getArtist('k:2' as ArtistId);
    expect(titles(various.albums)).toEqual(['Kuschelrock 5']);
    expect(titles(various.tracks)).toEqual(['Fernando', 'Wind of Change']);
  });

  it('returns an artist without own albums', async () => {
    const scorpions = await repo.getArtist('k:7' as ArtistId);
    expect(scorpions.albums).toEqual([]);
    expect(titles(scorpions.tracks)).toEqual(['Wind of Change']);
  });

  it('rejects an unknown artist', async () => {
    await expect(repo.getArtist('k:999' as ArtistId)).rejects.toBeInstanceOf(ArtistNotFoundError);
  });

  it('lists genres by name and the albums of a genre', async () => {
    expect((await repo.getGenres()).map((g) => g.name)).toEqual(['Liedermacher', 'Pop', 'Rock']);
    const pop = await repo.getGenreAlbums('k:1' as GenreId);
    expect(pop.genre.name).toBe('Pop');
    expect(titles(pop.albums)).toEqual(['Arrival', 'Kuschelrock 5']);
    expect((await repo.getGenreAlbums('k:3' as GenreId)).albums).toEqual([]);
  });

  it('rejects an unknown genre', async () => {
    await expect(repo.getGenreAlbums('k:999' as GenreId)).rejects.toBeInstanceOf(GenreNotFoundError);
  });

  it('searches with the fuzzy index', async () => {
    const result = await repo.search('beatels');
    expect(ids(result.artists.items)).toEqual(['k:5']);
  });

  it('refuses malformed records', () => {
    expect(() => new MirrorRepository({ songs: null } as unknown as MirrorRecords)).toThrow();
  });
});
```

- [ ] **Step 2: Run to verify they fail**

Run: `npx vitest run tests/unit/mirror/mirror-repository.test.ts`
Expected: FAIL — cannot resolve `mirror-repository`.

- [ ] **Step 3: Implement the shared album detail**

Create `src/lib/library/album-detail.ts`:

```ts
import type { AlbumDetail, AlbumSummary, Track } from './types';

/** Disc, then track number, then title. */
export function albumTrackOrder(a: Track, b: Track): number {
  return a.disc - b.disc || a.trackNumber - b.trackNumber || a.title.localeCompare(b.title, 'de');
}

export function toAlbumDetail(
  summary: AlbumSummary,
  isCompilation: boolean,
  tracks: readonly Track[],
): AlbumDetail {
  const sorted = [...tracks].sort(albumTrackOrder);
  return {
    ...summary,
    isCompilation,
    tracks: sorted,
    totalDuration: sorted.reduce((sum, track) => sum + track.duration, 0),
    discCount: sorted.reduce((max, track) => Math.max(max, track.disc), 1),
  };
}
```

In `src/lib/library/mappers.ts`, replace the body of `mapAlbumDetail` and import `toAlbumDetail`:

```ts
export function mapAlbumDetail(album: KodiAlbum, songs: readonly KodiSong[]): AlbumDetail {
  return toAlbumDetail(mapAlbumSummary(album), album.compilation, songs.map(mapTrack));
}
```

Run: `npx vitest run tests/unit/library` — Expected: PASS (behaviour unchanged).

- [ ] **Step 4: Implement MirrorRepository**

Create `src/lib/mirror/mirror-repository.ts`:

```ts
import { toAlbumDetail } from '../library/album-detail';
import { artistPlayOrder } from '../library/artist-detail';
import type { AlbumId, ArtistId, GenreId } from '../library/ids';
import {
  AlbumNotFoundError,
  ArtistNotFoundError,
  GenreNotFoundError,
  type LibraryRepository,
} from '../library/repository';
import { compareKeys } from '../library/sort';
import type {
  AlbumDetail,
  AlbumSummary,
  ArtistDetail,
  ArtistSummary,
  GenreSummary,
  SearchResults,
} from '../library/types';
import { SearchIndex } from './search-index';
import type { MirrorAlbum, MirrorRecords, MirrorSong } from './types';

function append<K, V>(map: Map<K, V[]>, key: K, value: V): void {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}

const byTitle = (a: AlbumSummary, b: AlbumSummary) =>
  compareKeys(a.sortTitle, b.sortTitle) || compareKeys(a.sortArtist, b.sortArtist);

/** Answers every library question from an in-memory copy of the mirror (spec §5.2). */
export class MirrorRepository implements LibraryRepository {
  readonly #albums: MirrorAlbum[];
  readonly #artists: ArtistSummary[];
  readonly #genres: GenreSummary[];
  readonly #albumById = new Map<AlbumId, MirrorAlbum>();
  readonly #artistById = new Map<ArtistId, ArtistSummary>();
  readonly #genreById = new Map<GenreId, GenreSummary>();
  readonly #songsByAlbum = new Map<AlbumId, MirrorSong[]>();
  /** Songs where the artist is a song artist or an album artist (Kodi's artistid filter). */
  readonly #songsByArtist = new Map<ArtistId, MirrorSong[]>();
  readonly #albumsByArtist = new Map<ArtistId, MirrorAlbum[]>();
  readonly #albumsByGenre = new Map<GenreId, MirrorAlbum[]>();
  readonly #search: SearchIndex;

  constructor(records: MirrorRecords) {
    this.#albums = [...records.albums].sort(byTitle);
    this.#artists = [...records.artists].sort((a, b) => compareKeys(a.sortName, b.sortName));
    this.#genres = [...records.genres].sort((a, b) => compareKeys(a.name, b.name));
    for (const artist of this.#artists) this.#artistById.set(artist.id, artist);
    for (const genre of this.#genres) this.#genreById.set(genre.id, genre);
    for (const album of this.#albums) {
      this.#albumById.set(album.id, album);
      for (const artistId of album.artistIds) append(this.#albumsByArtist, artistId, album);
      for (const genreId of album.genreIds) append(this.#albumsByGenre, genreId, album);
    }
    for (const song of records.songs) {
      append(this.#songsByAlbum, song.albumId, song);
      const artistIds = new Set(song.artistIds);
      for (const id of this.#albumById.get(song.albumId)?.artistIds ?? []) artistIds.add(id);
      for (const id of artistIds) append(this.#songsByArtist, id, song);
    }
    this.#search = new SearchIndex({
      artists: this.#artists,
      albums: this.#albums,
      songs: records.songs,
    });
  }

  async getAlbums(): Promise<AlbumSummary[]> {
    return [...this.#albums];
  }

  async getAlbum(id: AlbumId): Promise<AlbumDetail> {
    const album = this.#albumById.get(id);
    if (!album) throw new AlbumNotFoundError(id);
    return toAlbumDetail(album, album.isCompilation, this.#songsByAlbum.get(id) ?? []);
  }

  async getArtists(): Promise<ArtistSummary[]> {
    return [...this.#artists];
  }

  async getArtist(id: ArtistId): Promise<ArtistDetail> {
    const artist = this.#artistById.get(id);
    if (!artist) throw new ArtistNotFoundError(id);
    return {
      artist,
      albums: [...(this.#albumsByArtist.get(id) ?? [])],
      tracks: artistPlayOrder(this.#songsByArtist.get(id) ?? []),
    };
  }

  async getGenres(): Promise<GenreSummary[]> {
    return [...this.#genres];
  }

  async getGenreAlbums(id: GenreId): Promise<{ genre: GenreSummary; albums: AlbumSummary[] }> {
    const genre = this.#genreById.get(id);
    if (!genre) throw new GenreNotFoundError(id);
    return { genre, albums: [...(this.#albumsByGenre.get(id) ?? [])] };
  }

  async search(query: string): Promise<SearchResults> {
    return this.#search.search(query);
  }
}
```

(`#albumsByArtist` and `#albumsByGenre` inherit title order because they are filled from the sorted `#albums`.)

- [ ] **Step 5: Run tests, check, lint**

Run: `npx vitest run tests/unit/mirror && npm test && npm run check && npm run lint`
Expected: all PASS.

- [ ] **Step 6: Commit**

```bash
git add src/lib/library/album-detail.ts src/lib/library/mappers.ts src/lib/mirror/mirror-repository.ts tests/unit/mirror/mirror-repository.test.ts
git commit -m "feat(mirror): MirrorRepository answers library calls from memory" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01MrxP7J429zWcBd7BbBZ7TX"
```

---

### Task 7: FallbackRepository and source-dependent search delay

**Files:**
- Create: `src/lib/mirror/fallback-repository.svelte.ts`
- Modify: `src/lib/library/search-store.svelte.ts`
- Test: `tests/unit/mirror/fallback-repository.test.ts`
- Test: `tests/unit/library/search-store.test.ts`

**Interfaces:**
- Consumes: `LibraryRepository`.
- Produces:
  ```ts
  export type LibrarySource = 'live' | 'mirror';
  export class FallbackRepository implements LibraryRepository {
    source: LibrarySource;                       // $state
    constructor(live: LibraryRepository, options?: { ready?: Promise<unknown> });
    useMirror(mirror: LibraryRepository): void;  // switch (or swap) and notify
    onSnapshotChanged(listener: () => void): () => void;
  }
  export function settleWithin(promise: Promise<unknown>, ms: number): Promise<void>; // resolves when promise settles or after ms; never rejects
  ```
  `SearchStore` constructor options gain `delayMs?: () => number` (default `() => SEARCH_DELAY_MS`); a delay of `0` runs the search immediately on `setQuery`.

- [ ] **Step 1: Write the failing tests**

Create `tests/unit/mirror/fallback-repository.test.ts`:

```ts
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { LibraryRepository } from '../../../src/lib/library/repository';
import {
  FallbackRepository,
  settleWithin,
} from '../../../src/lib/mirror/fallback-repository.svelte';

const METHODS = [
  'getAlbums',
  'getAlbum',
  'getArtists',
  'getArtist',
  'getGenres',
  'getGenreAlbums',
  'search',
] as const;

function stubRepository(name: string): LibraryRepository {
  return Object.fromEntries(
    METHODS.map((method) => [method, vi.fn(async () => `${name}.${method}`)]),
  ) as unknown as LibraryRepository;
}

afterEach(() => vi.useRealTimers());

/** Calls a repository method by name, bound to the repository. */
function ask(repo: LibraryRepository, method: (typeof METHODS)[number]): Promise<unknown> {
  return (repo[method] as (arg: string) => Promise<unknown>).call(repo, 'x');
}

describe('FallbackRepository', () => {
  it('answers live until a mirror is available', async () => {
    const repo = new FallbackRepository(stubRepository('live'));
    expect(repo.source).toBe('live');
    for (const method of METHODS) {
      expect(await ask(repo, method)).toBe(`live.${method}`);
    }
  });

  it('answers from the mirror once one is set', async () => {
    const repo = new FallbackRepository(stubRepository('live'));
    repo.useMirror(stubRepository('mirror'));
    expect(repo.source).toBe('mirror');
    for (const method of METHODS) {
      expect(await ask(repo, method)).toBe(`mirror.${method}`);
    }
  });

  it('passes arguments through', async () => {
    const mirror = stubRepository('mirror');
    const repo = new FallbackRepository(stubRepository('live'));
    repo.useMirror(mirror);
    await repo.search('abba');
    expect(mirror.search).toHaveBeenCalledWith('abba');
  });

  it('notifies listeners on every mirror change, even if one throws', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const repo = new FallbackRepository(stubRepository('live'));
    const broken = vi.fn(() => {
      throw new Error('boom');
    });
    const listener = vi.fn();
    repo.onSnapshotChanged(broken);
    const off = repo.onSnapshotChanged(listener);
    repo.useMirror(stubRepository('a'));
    repo.useMirror(stubRepository('b'));
    expect(listener).toHaveBeenCalledTimes(2);
    off();
    repo.useMirror(stubRepository('c'));
    expect(listener).toHaveBeenCalledTimes(2);
    error.mockRestore();
  });

  it('waits for the stored mirror before answering', async () => {
    let release!: () => void;
    const live = stubRepository('live');
    const repo = new FallbackRepository(live, { ready: new Promise<void>((r) => (release = r)) });
    const answer = repo.getAlbums();
    await Promise.resolve();
    expect(live.getAlbums).not.toHaveBeenCalled();
    repo.useMirror(stubRepository('mirror'));
    release();
    expect(await answer).toBe('mirror.getAlbums');
  });
});

describe('settleWithin', () => {
  it('resolves when the promise settles, even by rejecting', async () => {
    await expect(settleWithin(Promise.reject(new Error('x')), 1000)).resolves.toBeUndefined();
  });

  it('resolves after the timeout if the promise hangs', async () => {
    vi.useFakeTimers();
    let done = false;
    void settleWithin(new Promise(() => {}), 1500).then(() => (done = true));
    await vi.advanceTimersByTimeAsync(1499);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(done).toBe(true);
  });
});
```

Append to `tests/unit/library/search-store.test.ts` inside the top-level `describe('SearchStore', …)`:

```ts
  it('searches immediately when the delay is zero', () => {
    const instant = new SearchStore({ search }, { isConnected: () => true, delayMs: () => 0 });
    instant.setQuery('abba');
    expect(search).toHaveBeenCalledExactlyOnceWith('abba');
    instant.dispose();
  });

  it('reads the delay on every keystroke', async () => {
    let delay = 300;
    const switching = new SearchStore({ search }, { isConnected: () => true, delayMs: () => delay });
    switching.setQuery('abb');
    expect(search).not.toHaveBeenCalled();
    delay = 0;
    switching.setQuery('abba');
    expect(search).toHaveBeenCalledExactlyOnceWith('abba');
    await vi.advanceTimersByTimeAsync(300);
    expect(search).toHaveBeenCalledOnce();
    switching.dispose();
  });
```

- [ ] **Step 2: Run to verify they fail**

Run: `npx vitest run tests/unit/mirror/fallback-repository.test.ts tests/unit/library/search-store.test.ts`
Expected: FAIL — module not found; `delayMs` ignored (search not called synchronously).

- [ ] **Step 3: Implement**

Create `src/lib/mirror/fallback-repository.svelte.ts`:

```ts
import type { AlbumId, ArtistId, GenreId } from '../library/ids';
import type { LibraryRepository } from '../library/repository';
import type {
  AlbumDetail,
  AlbumSummary,
  ArtistDetail,
  ArtistSummary,
  GenreSummary,
  SearchResults,
} from '../library/types';

export type LibrarySource = 'live' | 'mirror';

/** Resolves once `promise` settles or `ms` have passed, whichever comes first. Never rejects. */
export function settleWithin(promise: Promise<unknown>, ms: number): Promise<void> {
  return new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, ms);
    promise.then(
      () => {
        clearTimeout(timer);
        resolve();
      },
      () => {
        clearTimeout(timer);
        resolve();
      },
    );
  });
}

/** What the UI talks to: the mirror once there is one, Kodi live before that (spec §5.3). */
export class FallbackRepository implements LibraryRepository {
  source = $state<LibrarySource>('live');

  readonly #live: LibraryRepository;
  readonly #ready: Promise<unknown>;
  #mirror: LibraryRepository | null = null;
  // eslint-disable-next-line svelte/prefer-svelte-reactivity -- not rendered state
  readonly #listeners = new Set<() => void>();

  constructor(live: LibraryRepository, options: { ready?: Promise<unknown> } = {}) {
    this.#live = live;
    this.#ready = options.ready ?? Promise.resolve();
  }

  useMirror(mirror: LibraryRepository): void {
    this.#mirror = mirror;
    this.source = 'mirror';
    for (const listener of this.#listeners) {
      try {
        listener();
      } catch (error) {
        console.error('Library snapshot listener failed', error);
      }
    }
  }

  onSnapshotChanged(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  }

  async #repo(): Promise<LibraryRepository> {
    await this.#ready;
    return this.#mirror ?? this.#live;
  }

  async getAlbums(): Promise<AlbumSummary[]> {
    return (await this.#repo()).getAlbums();
  }

  async getAlbum(id: AlbumId): Promise<AlbumDetail> {
    return (await this.#repo()).getAlbum(id);
  }

  async getArtists(): Promise<ArtistSummary[]> {
    return (await this.#repo()).getArtists();
  }

  async getArtist(id: ArtistId): Promise<ArtistDetail> {
    return (await this.#repo()).getArtist(id);
  }

  async getGenres(): Promise<GenreSummary[]> {
    return (await this.#repo()).getGenres();
  }

  async getGenreAlbums(id: GenreId): Promise<{ genre: GenreSummary; albums: AlbumSummary[] }> {
    return (await this.#repo()).getGenreAlbums(id);
  }

  async search(query: string): Promise<SearchResults> {
    return (await this.#repo()).search(query);
  }
}
```

In `src/lib/library/search-store.svelte.ts`:

- add a field `readonly #delayMs: () => number;`
- change the constructor to:
  ```ts
  constructor(
    repo: Pick<LibraryRepository, 'search'>,
    options: { isConnected: () => boolean; delayMs?: () => number },
  ) {
    this.#repo = repo;
    this.#isConnected = options.isConnected;
    this.#delayMs = options.delayMs ?? (() => SEARCH_DELAY_MS);
  }
  ```
- in `setQuery`, replace the last two lines with:
  ```ts
    const delay = this.#delayMs();
    if (options.immediate || delay <= 0) void this.run();
    else this.#timer = setTimeout(() => void this.run(), delay);
  ```
- update the class doc comment to: `/** Live search, debounced while answers come from Kodi. Never rejects; failures land in \`error\`. Late answers to older queries are dropped. */`

- [ ] **Step 4: Run tests, check, lint**

Run: `npx vitest run tests/unit/mirror tests/unit/library && npm test && npm run check && npm run lint`
Expected: all PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/mirror/fallback-repository.svelte.ts src/lib/library/search-store.svelte.ts tests/unit/mirror/fallback-repository.test.ts tests/unit/library/search-store.test.ts
git commit -m "feat(mirror): FallbackRepository switches from live to mirror; instant search on mirror" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01MrxP7J429zWcBd7BbBZ7TX"
```

---

### Task 8: Wire the mirror into the app services

**Files:**
- Modify: `src/app/services.ts`

**Interfaces:**
- Consumes: `IndexedDbMirrorStore` (Task 3), `MirrorSync` (Task 4), `MirrorRepository` (Task 6), `FallbackRepository`, `settleWithin` (Task 7), `SEARCH_DELAY_MS`.
- Produces: `Services.library: FallbackRepository` (was `LibraryRepository`), new `Services.mirror: MirrorSync`; `MIRROR_LOAD_WAIT_MS = 1500` (module constant in `services.ts`).

`createServices` has no unit tests (it wires real transports); this task is verified by `check`, the full unit suite and a browser run.

- [ ] **Step 1: Edit `src/app/services.ts`**

Imports: remove `import type { LibraryRepository } from '../lib/library/repository';`, change the search-store import to `import { SEARCH_DELAY_MS, SearchStore } from '../lib/library/search-store.svelte';` and add:

```ts
import {
  FallbackRepository,
  settleWithin,
} from '../lib/mirror/fallback-repository.svelte';
import { MirrorRepository } from '../lib/mirror/mirror-repository';
import { MirrorSync } from '../lib/mirror/mirror-sync.svelte';
import { IndexedDbMirrorStore } from '../lib/mirror/store';
```

Below `logBackground`, add:

```ts
/** How long library calls wait for the stored mirror at startup (guards against iOS IndexedDB hangs). */
const MIRROR_LOAD_WAIT_MS = 1500;
```

In `interface Services`: change `library: LibraryRepository;` to `library: FallbackRepository;` and add `mirror: MirrorSync;` after it.

Replace the block from `const api = new KodiApi(connection.client);` up to and including the `const search = new SearchStore(...)` statement with:

```ts
  const api = new KodiApi(connection.client);
  const maintenance = new LibraryMaintenanceStore(api);
  const mirror = new MirrorSync(api, {
    openStore: () => IndexedDbMirrorStore.open(win.indexedDB),
    isBusy: () => maintenance.busy,
    // Only called after load()/check() awaited IndexedDB, so `library` is initialised by then.
    onData: (data) => library.useMirror(new MirrorRepository(data)),
  });
  const library = new FallbackRepository(new KodiLiveRepository(api), {
    ready: settleWithin(mirror.load(), MIRROR_LOAD_WAIT_MS),
  });
  if ('storage' in win.navigator) {
    void win.navigator.storage.persist().catch(logBackground('Persistent storage request'));
  }
  const albums = new CachedList(() => library.getAlbums());
  const artists = new CachedList(() => library.getArtists());
  const genres = new CachedList(() => library.getGenres());
  const search = new SearchStore(library, {
    isConnected: () => connection.status === 'connected',
    delayMs: () => (library.source === 'mirror' ? 0 : SEARCH_DELAY_MS),
  });
```

Delete the later line `const maintenance = new LibraryMaintenanceStore(api);` (it moved up).

Replace the `stops` array's `maintenance.onJobFinished(...)` entry with:

```ts
    maintenance.onJobFinished(() => {
      void mirror.check();
      // With a mirror, the lists refresh when the new snapshot arrives (below).
      if (library.source === 'live') {
        void albums.refreshIfLoaded();
        void artists.refreshIfLoaded();
        void genres.refreshIfLoaded();
      }
    }),
    library.onSnapshotChanged(() => {
      void albums.refreshIfLoaded();
      void artists.refreshIfLoaded();
      void genres.refreshIfLoaded();
      void search.run();
    }),
```

In the `connection.onConnected` callback, add as its last statement:

```ts
      void mirror.check();
```

In the returned object, add `mirror,` after `library,`.

- [ ] **Step 2: Check, test, lint**

Run: `npm run check && npm test && npm run lint`
Expected: all PASS. (`check` confirms no consumer relied on `library` being exactly `LibraryRepository`.)

- [ ] **Step 3: Verify in the browser against the sample Kodi**

Prerequisite: sample Kodi running (`docker ps` shows `musiccontrol-kodi-sample-1`; otherwise `mise run kodi:up sample`).
Run: `npm run dev` (background), open `http://localhost:5173/` with Playwright Chromium (`PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS=1`).
Expected:
- After a few seconds, `indexedDB` database `musiccontrol-library` exists with 28 songs (check via `page.evaluate` opening the DB and counting `songs`).
- `#/search?q=fernado` lists "Fernando" (Kodi alone would find nothing for the typo).
- Reloading `#/` shows the album grid; no console errors.
Stop the dev server afterwards.

- [ ] **Step 4: Commit**

```bash
git add src/app/services.ts
git commit -m "feat(mirror): serve the library from the device mirror" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01MrxP7J429zWcBd7BbBZ7TX"
```

---

### Task 9: Settings status, reload button and search hint

**Files:**
- Create: `src/routes/mirror-status.ts`
- Modify: `src/routes/Settings.svelte`
- Modify: `src/routes/Search.svelte`
- Modify: `messages/de.json`, `messages/en.json`
- Test: `tests/unit/routes/mirror-status.test.ts`

**Interfaces:**
- Consumes: `MirrorSync`, `MirrorSyncStatus` (Task 4), `SyncProgress` (Task 2), `Services.mirror`, `Services.library.source` (Task 8), `getLocale` from `src/lib/i18n`.
- Produces:
  ```ts
  export type MirrorStatusView =
    | { kind: 'syncing'; done: string; total: string }
    | { kind: 'failed'; reason: string }
    | { kind: 'unavailable' }
    | { kind: 'ready'; count: string; when: string }
    | { kind: 'none' };
  export function mirrorStatusView(state: MirrorStatusState, locale: string): MirrorStatusView;
  ```

- [ ] **Step 1: Write the failing tests**

Create `tests/unit/routes/mirror-status.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { mirrorStatusView, type MirrorStatusState } from '../../../src/routes/mirror-status';

const base: MirrorStatusState = {
  available: true,
  status: 'idle',
  progress: null,
  error: null,
  songCount: null,
  lastSyncedAt: null,
};

describe('mirrorStatusView', () => {
  it('shows nothing stored yet', () => {
    expect(mirrorStatusView(base, 'de')).toEqual({ kind: 'none' });
  });

  it('shows the song count and when it was stored, in the locale format', () => {
    const syncedAt = Date.UTC(2026, 10, 29, 9, 42);
    const view = mirrorStatusView({ ...base, songCount: 19234, lastSyncedAt: syncedAt }, 'de');
    expect(view).toEqual({
      kind: 'ready',
      count: '19.234',
      when: new Intl.DateTimeFormat('de', { dateStyle: 'medium', timeStyle: 'short' }).format(syncedAt),
    });
  });

  it('shows download progress, ahead of an older state', () => {
    const view = mirrorStatusView(
      { ...base, status: 'syncing', progress: { done: 8000, total: 19234 }, songCount: 5, lastSyncedAt: 1 },
      'en',
    );
    expect(view).toEqual({ kind: 'syncing', done: '8,000', total: '19,234' });
  });

  it('shows a failure with its reason', () => {
    const view = mirrorStatusView({ ...base, status: 'failed', error: new Error('connection lost') }, 'de');
    expect(view).toEqual({ kind: 'failed', reason: 'connection lost' });
  });

  it('shows that the device cannot keep a copy', () => {
    expect(mirrorStatusView({ ...base, available: false }, 'de')).toEqual({ kind: 'unavailable' });
  });
});
```

- [ ] **Step 2: Run to verify they fail**

Run: `npx vitest run tests/unit/routes/mirror-status.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement the view model**

Create `src/routes/mirror-status.ts`:

```ts
import type { MirrorSyncStatus } from '../lib/mirror/mirror-sync.svelte';
import type { SyncProgress } from '../lib/mirror/types';

export type MirrorStatusState = {
  available: boolean;
  status: MirrorSyncStatus;
  progress: SyncProgress | null;
  error: Error | null;
  songCount: number | null;
  lastSyncedAt: number | null;
};

export type MirrorStatusView =
  | { kind: 'syncing'; done: string; total: string }
  | { kind: 'failed'; reason: string }
  | { kind: 'unavailable' }
  | { kind: 'ready'; count: string; when: string }
  | { kind: 'none' };

/** What Settings says about the library copy on this device. The branch order decides which state wins. */
export function mirrorStatusView(state: MirrorStatusState, locale: string): MirrorStatusView {
  const number = new Intl.NumberFormat(locale);
  if (state.status === 'syncing' && state.progress) {
    return {
      kind: 'syncing',
      done: number.format(state.progress.done),
      total: number.format(state.progress.total),
    };
  }
  if (state.status === 'failed') return { kind: 'failed', reason: state.error?.message ?? '' };
  if (!state.available) return { kind: 'unavailable' };
  if (state.songCount !== null && state.lastSyncedAt !== null) {
    return {
      kind: 'ready',
      count: number.format(state.songCount),
      when: new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(
        state.lastSyncedAt,
      ),
    };
  }
  return { kind: 'none' };
}
```

Run: `npx vitest run tests/unit/routes/mirror-status.test.ts` — Expected: PASS.

- [ ] **Step 4: Add the strings**

In `messages/de.json`, after the `"settings_cleaning"` line, add:

```json
  "settings_mirror": "Bibliothek auf diesem Gerät",
  "settings_mirror_ready": "{count} Titel · Stand {when}",
  "settings_mirror_syncing": "Wird geladen … {done} von {total} Titeln",
  "settings_mirror_failed": "Letztes Laden fehlgeschlagen: {reason}",
  "settings_mirror_unavailable": "Auf diesem Gerät nicht verfügbar – die Suche läuft über Kodi.",
  "settings_mirror_none": "Noch nicht auf diesem Gerät gespeichert.",
  "settings_mirror_reload": "Von Kodi neu laden",
```

and after `"search_genres"`:

```json
  "search_preparing": "Bibliothek wird vorbereitet – die fehlertolerante Suche ist gleich verfügbar.",
```

In `messages/en.json`, at the same places:

```json
  "settings_mirror": "Library on this device",
  "settings_mirror_ready": "{count} songs · as of {when}",
  "settings_mirror_syncing": "Loading … {done} of {total} songs",
  "settings_mirror_failed": "Last load failed: {reason}",
  "settings_mirror_unavailable": "Not available on this device — searching via Kodi.",
  "settings_mirror_none": "Not stored on this device yet.",
  "settings_mirror_reload": "Reload from Kodi",
```

```json
  "search_preparing": "Preparing library — typo-tolerant search will be available in a moment.",
```

(Keep valid JSON: mind the trailing commas around the inserted lines.)

- [ ] **Step 5: Invoke `modern-web-guidance:modern-web-guidance`** for "status text with a live region and a progress message in a settings section", and apply what it says to the markup below (e.g. `role="status"` placement, no live region inserted together with its text).

- [ ] **Step 6: Settings section**

In `src/routes/Settings.svelte`:

- script: change `import { chooseLanguage, currentLanguageChoice, m, type LanguageChoice } from '../lib/i18n';` to also import `getLocale`; change `const { connection, maintenance } = services;` to `const { connection, maintenance, mirror } = services;`; add `import { mirrorStatusView } from './mirror-status';` and
  ```ts
  const mirrorView = $derived(mirrorStatusView(mirror, getLocale()));
  const mirrorBusy = $derived(mirror.status === 'checking' || mirror.status === 'syncing');
  ```
- markup: insert directly after the closing `</section>` of the library (scan/clean) section:

```svelte
<section>
  <h2>{m.settings_mirror()}</h2>
  <p class="status" role="status">
    {#if mirrorView.kind === 'syncing'}
      <span class="spinner" aria-hidden="true"></span>
      {m.settings_mirror_syncing({ done: mirrorView.done, total: mirrorView.total })}
    {:else if mirrorView.kind === 'failed'}
      <span class="error">{m.settings_mirror_failed({ reason: mirrorView.reason })}</span>
    {:else if mirrorView.kind === 'unavailable'}
      {m.settings_mirror_unavailable()}
    {:else if mirrorView.kind === 'ready'}
      {m.settings_mirror_ready({ count: mirrorView.count, when: mirrorView.when })}
    {:else}
      {m.settings_mirror_none()}
    {/if}
  </p>
  <div class="row">
    <button
      type="button"
      class="button"
      disabled={mirrorBusy ||
        maintenance.busy ||
        !mirror.available ||
        connection.status !== 'connected'}
      onclick={() => void mirror.check({ force: true })}
    >
      {m.settings_mirror_reload()}
    </button>
  </div>
</section>
```

(`.status`, `.spinner`, `.error`, `.row` styles already exist in this file.)

- [ ] **Step 7: Search hint**

In `src/routes/Search.svelte`:

- script: add `mirror` to the destructured `getServices()` result.
- markup: inside `<form role="search">`, after the `<input …/>`, add:

```svelte
  {#if library.source === 'live' && mirror.status === 'syncing'}
    <p class="hint">{m.search_preparing()}</p>
  {/if}
```

- style: add

```css
  .hint {
    margin: var(--space-2) 0 0;
    color: var(--color-text-muted);
    font-size: var(--text-s);
  }
```

- [ ] **Step 8: Check, test, lint**

Run: `npm run check && npm test && npm run lint`
Expected: all PASS.

- [ ] **Step 9: Verify in the browser**

With the sample Kodi and `npm run dev`, open `#/settings` in Playwright Chromium at 390×844 and at iPad size:
- the "Bibliothek auf diesem Gerät" section shows "28 Titel · Stand …";
- "Von Kodi neu laden" shows "Wird geladen … x von 28 Titeln" briefly, then the ready text again;
- in a fresh browser context (empty IndexedDB), `#/search` shows the "Bibliothek wird vorbereitet …" line until the first sync finishes (throttle with `page.route('**/jsonrpc', …)` delay if it is too fast to see, or accept a screenshot taken right after load).
Take screenshots for the record; no layout overflow at 320 px width.

- [ ] **Step 10: Commit**

```bash
git add src/routes/mirror-status.ts src/routes/Settings.svelte src/routes/Search.svelte messages tests/unit/routes/mirror-status.test.ts
git commit -m "feat(mirror): library copy status in Settings and a search hint while preparing" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01MrxP7J429zWcBd7BbBZ7TX"
```

---

### Task 10: Parity check against the sample Kodi

**Files:**
- Create: `tests/integration/mirror-parity.test.ts`
- Modify: `vite.config.ts` (include `tests/integration/**/*.test.ts`)
- Modify: `tsconfig.json` (include `tests/integration/**/*`)
- Modify: `package.json` (script `test:parity`)
- Modify: `mise.toml` (task `test:parity`)

**Interfaces:**
- Consumes: `KodiApi`, `KodiLiveRepository`, `downloadLibrary` (Task 2), `MirrorRepository` (Task 6), `RpcCaller`.
- Produces: `npm run test:parity` — runs only when `KODI_PARITY_URL` is set; skipped in `npm test`.

- [ ] **Step 1: Write the parity test**

Create `tests/integration/mirror-parity.test.ts`:

```ts
// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { KodiApi } from '../../src/lib/kodi/api/api';
import type { RpcCaller } from '../../src/lib/kodi/rpc/types';
import { KodiLiveRepository } from '../../src/lib/library/kodi-live-repository';
import type { AlbumSummary, Track } from '../../src/lib/library/types';
import { downloadLibrary } from '../../src/lib/mirror/download';
import { MirrorRepository } from '../../src/lib/mirror/mirror-repository';

const KODI_URL = process.env.KODI_PARITY_URL;

/** Plain HTTP JSON-RPC, enough for library reads. */
function httpRpc(baseUrl: string): RpcCaller {
  let nextId = 1;
  return {
    async call<T>(method: string, params?: Record<string, unknown>): Promise<T> {
      const response = await fetch(`${baseUrl}/jsonrpc`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: nextId++, method, params: params ?? {} }),
      });
      const body = (await response.json()) as { result?: T; error?: unknown };
      if (body.error) throw new Error(`${method}: ${JSON.stringify(body.error)}`);
      return body.result as T;
    },
    on: () => () => {},
  };
}

const sortedIds = (items: { id: string }[]) => items.map((item) => item.id).sort();
const summary = (album: AlbumSummary) => ({
  id: album.id,
  title: album.title,
  displayArtist: album.displayArtist,
  year: album.year,
  artwork: album.artwork,
  sortTitle: album.sortTitle,
  sortArtist: album.sortArtist,
});
const track = (t: Track) => ({
  id: t.id,
  title: t.title,
  displayArtist: t.displayArtist,
  albumId: t.albumId,
  albumTitle: t.albumTitle,
  disc: t.disc,
  trackNumber: t.trackNumber,
  duration: t.duration,
  artwork: t.artwork,
});

describe.skipIf(!KODI_URL)('mirror parity with live Kodi', () => {
  const api = new KodiApi(httpRpc(KODI_URL ?? ''));
  const live = new KodiLiveRepository(api);

  it('answers every album, artist and genre like Kodi', async () => {
    // A small page size exercises paging on the 28-song sample library.
    const mirror = new MirrorRepository(await downloadLibrary(api, { pageSize: 7 }));

    const liveAlbums = await live.getAlbums();
    expect(sortedIds(await mirror.getAlbums())).toEqual(sortedIds(liveAlbums));
    expect(sortedIds(await mirror.getArtists())).toEqual(sortedIds(await live.getArtists()));
    const liveGenres = await live.getGenres();
    expect(sortedIds(await mirror.getGenres())).toEqual(sortedIds(liveGenres));

    for (const { id } of liveAlbums) {
      const [m, l] = await Promise.all([mirror.getAlbum(id), live.getAlbum(id)]);
      expect(summary(m), id).toEqual(summary(l));
      expect([m.isCompilation, m.discCount, m.totalDuration], id).toEqual([
        l.isCompilation,
        l.discCount,
        l.totalDuration,
      ]);
      expect(m.tracks.map(track), id).toEqual(l.tracks.map(track));
    }

    for (const { id } of await live.getArtists()) {
      const [m, l] = await Promise.all([mirror.getArtist(id), live.getArtist(id)]);
      expect(sortedIds(m.albums), id).toEqual(sortedIds(l.albums));
      expect(m.tracks.map(track), id).toEqual(l.tracks.map(track));
    }

    for (const { id } of liveGenres) {
      const [m, l] = await Promise.all([mirror.getGenreAlbums(id), live.getGenreAlbums(id)]);
      expect(m.genre, id).toEqual(l.genre);
      expect(sortedIds(m.albums), id).toEqual(sortedIds(l.albums));
    }
  }, 60_000);

  it('finds at least what Kodi search finds', async () => {
    const mirror = new MirrorRepository(await downloadLibrary(api));
    for (const query of ['fern', 'abba', 'wolken', 'the', 'kuschel', 'ärzte']) {
      const [m, l] = await Promise.all([mirror.search(query), live.search(query)]);
      for (const group of ['artists', 'albums', 'tracks'] as const) {
        const found = new Set(m[group].items.map((item) => item.id));
        for (const item of l[group].items) expect(found.has(item.id), `${query}/${group}/${item.id}`).toBe(true);
      }
    }
  }, 60_000);
});
```

- [ ] **Step 2: Wire it up**

- `vite.config.ts`: change `include` to `['tests/unit/**/*.test.ts', 'tests/component/**/*.test.ts', 'tests/integration/**/*.test.ts']`.
- `tsconfig.json`: add `"tests/integration/**/*"` to `include` (after `"tests/component/**/*"`).
- `package.json` scripts: add `"test:parity": "KODI_PARITY_URL=${KODI_URL:-http://localhost:8080} vitest run tests/integration"`.
- `mise.toml`: add
  ```toml
  [tasks."test:parity"]
  description = "Compare the library mirror with live Kodi answers (needs dockerized Kodi, sample profile)"
  run = "npm run test:parity"
  ```

- [ ] **Step 3: Run it**

Run: `npm test` — Expected: PASS, the parity suite reported as skipped.
Run (sample Kodi up and scanned): `npm run test:parity`
Expected: 2 passed. If a comparison fails, the message names the entity; decide with the spec §5.2/§10 whether the mirror or the expectation is wrong. Fix the mirror if it deviates from Kodi; document any deliberate difference in spec §10 and adjust the test only for that.

- [ ] **Step 4: Check, lint, commit**

Run: `npm run check && npm run lint`

```bash
git add tests/integration vite.config.ts tsconfig.json package.json mise.toml
git commit -m "test(mirror): parity check of mirror and live answers against Kodi" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01MrxP7J429zWcBd7BbBZ7TX"
```

---

### Task 11: End-to-end tests, version and manual checks

**Files:**
- Create: `tests/e2e/mirror.spec.ts`
- Modify: `package.json`, `package-lock.json` (version `0.4.0`)

**Interfaces:**
- Consumes: the whole feature; `scripts/kodi-rpc.mjs` (`rpc`).

- [ ] **Step 1: Write the E2E tests**

Create `tests/e2e/mirror.spec.ts`:

```ts
import { expect, test, type Page } from '@playwright/test';
import { rpc } from '../../scripts/kodi-rpc.mjs';

test.afterEach(async () => {
  const players = (await rpc('Player.GetActivePlayers')) as { playerid: number }[];
  for (const player of players) await rpc('Player.Stop', { playerid: player.playerid });
});

async function waitForMirror(page: Page): Promise<void> {
  await page.goto('/#/settings');
  await expect(page.getByText(/\d+ Titel · Stand/)).toBeVisible({ timeout: 30_000 });
}

/** JSON-RPC requests the page sends over WebSocket or HTTP. */
function recordRequests(page: Page): Array<{ method: string; params?: Record<string, unknown> }> {
  const sent: Array<{ method: string; params?: Record<string, unknown> }> = [];
  const add = (payload: string) => {
    try {
      const message = JSON.parse(payload) as { method?: string; params?: Record<string, unknown> };
      if (message.method) sent.push({ method: message.method, params: message.params });
    } catch {
      // not JSON-RPC
    }
  };
  page.on('websocket', (ws) => ws.on('framesent', (frame) => add(String(frame.payload))));
  page.on('request', (request) => {
    if (request.url().endsWith('/jsonrpc') && request.method() === 'POST') add(request.postData() ?? '');
  });
  return sent;
}

test('a typo search finds the song once the library is on the device', async ({ page }) => {
  await waitForMirror(page);
  await page.getByRole('link', { name: 'Suche', exact: true }).click();
  await page.getByRole('searchbox').fill('fernado');
  await expect(page.getByRole('main').getByRole('button', { name: /Fernando/ })).toBeVisible();
});

test('after a reload the album grid comes from the device', async ({ page }) => {
  await waitForMirror(page);
  const sent = recordRequests(page);
  await page.goto('/#/');
  await page.reload();
  await expect(page.getByRole('link', { name: /Arrival/ })).toBeVisible();
  // Counting albums for the change check is fine; loading the album list is not.
  const listed = sent.filter((r) => r.method === 'AudioLibrary.GetAlbums' && r.params?.properties);
  expect(listed).toEqual([]);
});

test('Settings reloads the library copy from Kodi on request', async ({ page }) => {
  await waitForMirror(page);
  const sent = recordRequests(page);
  await page.getByRole('button', { name: 'Von Kodi neu laden' }).click();
  await expect(page.getByText(/\d+ Titel · Stand/)).toBeVisible({ timeout: 30_000 });
  await expect
    // Song pages carry properties; the change check's count request does not.
    .poll(() => sent.some((r) => r.method === 'AudioLibrary.GetSongs' && r.params?.properties))
    .toBe(true);
});
```

- [ ] **Step 2: Run the E2E suite**

Prerequisite: sample Kodi up and scanned (`mise run kodi:up sample && mise run kodi:scan` if needed).
Run: `bash scripts/e2e-docker.sh`
Expected: all previous E2E tests plus the 3 new ones pass on both projects (iphone, ipad); the known skip stays skipped. If an older browse/search test now fails because search answers from the mirror (e.g. more albums listed for an artist name), check against spec §6.1 and adjust the test only where the new behaviour is the specified one.

- [ ] **Step 3: Bump the version**

Run: `npm version 0.4.0 --no-git-tag-version`
Expected: `package.json` and `package-lock.json` show `0.4.0`.

- [ ] **Step 4: Full verification**

Run: `npm test && npm run check && npm run lint && npm run build`
Expected: all PASS; `dist/addon.xml` carries version 0.4.0.

- [ ] **Step 5: Commit**

```bash
git add tests/e2e/mirror.spec.ts package.json package-lock.json
git commit -m "test(e2e): library mirror on the device; bump version to 0.4.0" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01MrxP7J429zWcBd7BbBZ7TX"
```

- [ ] **Step 6: Manual checks (controller, with the user's OK to switch Kodi profiles)**

- Personal library: `mise run kodi:down && mise run kodi:up personal`, `npm run dev`, open the app in Chromium: note the first-sync duration (Settings progress → ready) and the song count; type a few queries ("dwelling", a typo of a known artist) and confirm results appear without noticeable lag. Record the numbers in spec §10 ("Still to measure").
- Restore the sample profile afterwards if the E2E suite is to be run again.
- Add to the pending Task 24 Pi checklist (progress ledger): first sync of the parents' library over Wi-Fi from an iPhone (duration, Settings text), typo search speed on the iPhone, and that a reload shows albums immediately.
