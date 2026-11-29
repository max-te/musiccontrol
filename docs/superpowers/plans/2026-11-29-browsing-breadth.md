# MusicControl Browsing Breadth Implementation Plan (Sub-project 2)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add an artist list, artist pages ("Albums" + "Appears on" songs), live search over artists/albums/songs, and genre browsing to the MusicControl Kodi web UI.

**Architecture:** Thin client, as in the foundation. New `KodiApi` methods wrap Kodi 21 JSON-RPC calls; `KodiLiveRepository` maps them into domain types behind the extended `LibraryRepository` seam. State lives in small runes stores (`CachedList<T>`, `SearchStore`, `DetailResource<T>`); pages in `src/routes` render them with shared UI components (`MediaRow`, `GenreTile`, `AlbumGrid`).

**Tech Stack:** Svelte 5 (runes), TypeScript (strict), Vite, Paraglide JS (i18n), @lucide/svelte, Vitest + jsdom + @testing-library/svelte, Playwright (WebKit), dockerized Kodi 21, mise.

**Spec:** `docs/superpowers/specs/2026-11-29-browsing-breadth-design.md`

## Global Constraints

- Target: LibreELEC 12 / **Kodi 21 "Omega", JSON-RPC v13**. Dev Kodi is the dockerized 21.x (`mise run kodi:up sample`).
- Hash routing only. New routes: `#/artists`, `#/artist/<id>`, `#/search`, `#/search?q=<query>`, `#/genre/<id>`.
- `src/routes/**` and `src/ui/**` never import `src/lib/kodi/**` (ESLint-enforced). `src/ui/**` imports only `src/lib/i18n` and other `src/ui` files.
- IDs are opaque `k:<number>` strings; only `src/lib/library/ids.ts` creates/parses them.
- Playback is always built from track lists (`PlaybackService.playTracks`). Tapping a song outside its album page plays it **in its album context**.
- Search: starts at **2** characters (trimmed), **300 ms** after the last keystroke, at most **50** results per group, Kodi `contains` filters (no accent folding).
- Tab bar: **Albums · Artists · Search · Settings**.
- UI: dark theme only, touch targets ≥ 48 px, safe-area insets respected, text inputs ≥ 16 px font size (prevents iOS zoom).
- Locales: `de` (base) and `en`. Every user-facing string lives in `messages/de.json` and `messages/en.json`.
- TDD for everything in `src/lib/` and pure helpers in `src/routes/*.ts`: failing test first, watch it fail, then implement.
- Before writing HTML/CSS in UI tasks (9, 11–14), invoke the `modern-web-guidance:modern-web-guidance` skill for the pattern at hand (search inputs, list rows, grids).
- After each task: `npm test`, `npm run check` and `npm run lint` pass.
- Commit messages end with a blank line followed by:
  ```
  Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
  Claude-Session: https://claude.ai/code/session_01MrxP7J429zWcBd7BbBZ7TX
  ```
  The commit commands below pass these as a second `-m`.
- The Bash tool runs bash on this host.

## File Structure

```
src/lib/kodi/api/types.ts            + KodiArtist, KodiGenre, KodiPage; KodiAlbum.artistid
src/lib/kodi/api/api.ts              + artist/genre/search methods; album property 'artistid'
src/lib/library/ids.ts               + ArtistId, GenreId
src/lib/library/types.ts             + ArtistSummary, ArtistDetail, GenreSummary, SearchResults; Track.albumTitle
src/lib/library/mappers.ts           + mapArtistSummary, mapGenre, mapArtistDetail
src/lib/library/artist-detail.ts     NEW appearsOn(), artistPlayOrder()
src/lib/library/repository.ts        + interface methods, ArtistNotFoundError, GenreNotFoundError
src/lib/library/kodi-live-repository.ts + implementations
src/lib/library/cached-list.svelte.ts NEW (replaces album-list.svelte.ts)
src/lib/library/search-store.svelte.ts NEW
src/lib/library/sort.ts              + firstByLetter()
src/lib/playback/play-in-album.ts    NEW
src/lib/router/router.svelte.ts      + routes, query, replace()
src/app/services.ts                  wiring: artists, genres, search
src/ui/MediaRow.svelte               NEW cover/avatar + title + subtitle row (link or button)
src/ui/GenreTile.svelte              NEW coloured genre tile
src/routes/AlbumGrid.svelte          NEW album cover grid (extracted from Albums.svelte)
src/routes/detail-resource.svelte.ts NEW load/error/retry state for detail pages
src/routes/artists-list.ts           NEW sort + A–Z anchors for artists
src/routes/Artists.svelte            NEW
src/routes/Artist.svelte             NEW
src/routes/Search.svelte             NEW
src/routes/Genre.svelte              NEW
src/routes/Albums.svelte, Album.svelte, albums-grid.ts   refactors
src/App.svelte                       tabs + routes
messages/de.json, messages/en.json   new strings
scripts/record-fixtures.mjs          + artists, ABBA, genres
tests/...                            matching unit/component/e2e tests
```

---

### Task 1: Kodi API — artists, genres, search

**Files:**
- Modify: `src/lib/kodi/api/types.ts`
- Modify: `src/lib/kodi/api/api.ts`
- Test: `tests/unit/kodi/api/api.test.ts`

**Interfaces:**
- Produces (types): `KodiArtist = { artistid: number; artist: string; label: string; thumbnail: string }`, `KodiGenre = { genreid: number; label: string; title: string }`, `KodiPage<T> = { items: T[]; total: number }`, `KodiAlbum.artistid?: number[]`.
- Produces (`KodiApi` methods): `getArtists(): Promise<KodiArtist[]>`, `getArtistDetails(artistid: number): Promise<KodiArtist>`, `getAlbumsByArtist(artistid: number): Promise<KodiAlbum[]>`, `getSongsByArtist(artistid: number): Promise<KodiSong[]>`, `getGenres(): Promise<KodiGenre[]>`, `getAlbumsByGenre(genreid: number): Promise<KodiAlbum[]>`, `searchArtists(text: string, limit: number): Promise<KodiPage<KodiArtist>>`, `searchAlbums(text: string, limit: number): Promise<KodiPage<KodiAlbum>>`, `searchSongs(text: string, limit: number): Promise<KodiPage<KodiSong>>`.

- [ ] **Step 1: Write the failing tests**

In `tests/unit/kodi/api/api.test.ts`, update the existing `getAlbums` expectation to include `'artistid'`:

```ts
    expect(rpc.calls[0]!.params).toEqual({
      properties: ['title', 'displayartist', 'year', 'thumbnail', 'compilation', 'artistid'],
      sort: { method: 'title', ignorearticle: true },
    });
```

Append these blocks at the end of the file:

```ts
const ALBUM_PROPS = ['title', 'displayartist', 'year', 'thumbnail', 'compilation', 'artistid'];
const SONG_PROPS = [
  'title',
  'displayartist',
  'albumid',
  'album',
  'track',
  'disc',
  'duration',
  'thumbnail',
];
const ARTIST_SORT = { method: 'artist', ignorearticle: true };

describe('KodiApi artists and genres', () => {
  it('getArtists lists song artists too, sorted ignoring articles', async () => {
    const rpc = new FakeRpc().respond('AudioLibrary.GetArtists', { artists: [{ artistid: 1 }] });
    await expect(new KodiApi(rpc).getArtists()).resolves.toEqual([{ artistid: 1 }]);
    expect(rpc.calls[0]).toEqual({
      method: 'AudioLibrary.GetArtists',
      params: { albumartistsonly: false, properties: ['thumbnail'], sort: ARTIST_SORT },
    });
  });

  it('getArtists returns [] when Kodi omits the key', async () => {
    const rpc = new FakeRpc().respond('AudioLibrary.GetArtists', { limits: { total: 0 } });
    await expect(new KodiApi(rpc).getArtists()).resolves.toEqual([]);
  });

  it('getArtistDetails unwraps artistdetails', async () => {
    const rpc = new FakeRpc().respond('AudioLibrary.GetArtistDetails', {
      artistdetails: { artistid: 5, artist: 'ABBA' },
    });
    await expect(new KodiApi(rpc).getArtistDetails(5)).resolves.toEqual({
      artistid: 5,
      artist: 'ABBA',
    });
    expect(rpc.calls[0]!.params).toEqual({ artistid: 5, properties: ['thumbnail'] });
  });

  it('getAlbumsByArtist and getSongsByArtist filter by artistid', async () => {
    const rpc = new FakeRpc()
      .respond('AudioLibrary.GetAlbums', { albums: [{ albumid: 3 }] })
      .respond('AudioLibrary.GetSongs', {});
    const api = new KodiApi(rpc);
    await expect(api.getAlbumsByArtist(5)).resolves.toEqual([{ albumid: 3 }]);
    await expect(api.getSongsByArtist(5)).resolves.toEqual([]);
    expect(rpc.calls.map((c) => c.params)).toEqual([
      { filter: { artistid: 5 }, properties: ALBUM_PROPS },
      { filter: { artistid: 5 }, properties: SONG_PROPS },
    ]);
  });

  it('getGenres sorts by title; getAlbumsByGenre filters by genreid', async () => {
    const rpc = new FakeRpc()
      .respond('AudioLibrary.GetGenres', { genres: [{ genreid: 2 }] })
      .respond('AudioLibrary.GetAlbums', {});
    const api = new KodiApi(rpc);
    await expect(api.getGenres()).resolves.toEqual([{ genreid: 2 }]);
    await expect(api.getAlbumsByGenre(2)).resolves.toEqual([]);
    expect(rpc.calls.map((c) => c.params)).toEqual([
      { properties: ['title'], sort: { method: 'title' } },
      { filter: { genreid: 2 }, properties: ALBUM_PROPS, sort: { method: 'title', ignorearticle: true } },
    ]);
  });
});

describe('KodiApi search', () => {
  const contains = (field: string) => ({ field, operator: 'contains', value: 'abba' });
  const limits = { start: 0, end: 50 };

  it('searchArtists filters by name and reports the total', async () => {
    const rpc = new FakeRpc().respond('AudioLibrary.GetArtists', {
      artists: [{ artistid: 1 }],
      limits: { start: 0, end: 1, total: 7 },
    });
    await expect(new KodiApi(rpc).searchArtists('abba', 50)).resolves.toEqual({
      items: [{ artistid: 1 }],
      total: 7,
    });
    expect(rpc.calls[0]!.params).toEqual({
      albumartistsonly: false,
      properties: ['thumbnail'],
      sort: ARTIST_SORT,
      filter: contains('artist'),
      limits,
    });
  });

  it('searchAlbums matches the album title only', async () => {
    const rpc = new FakeRpc().respond('AudioLibrary.GetAlbums', { limits: { total: 0 } });
    await expect(new KodiApi(rpc).searchAlbums('abba', 50)).resolves.toEqual({
      items: [],
      total: 0,
    });
    expect(rpc.calls[0]!.params).toEqual({
      properties: ALBUM_PROPS,
      sort: { method: 'title', ignorearticle: true },
      filter: contains('album'),
      limits,
    });
  });

  it('searchSongs matches the song title', async () => {
    const rpc = new FakeRpc().respond('AudioLibrary.GetSongs', {
      songs: [{ songid: 9 }],
      limits: { total: 1 },
    });
    await expect(new KodiApi(rpc).searchSongs('abba', 50)).resolves.toEqual({
      items: [{ songid: 9 }],
      total: 1,
    });
    expect(rpc.calls[0]!.params).toEqual({
      properties: SONG_PROPS,
      sort: { method: 'title', ignorearticle: true },
      filter: contains('title'),
      limits,
    });
  });

  it('falls back to the item count when Kodi omits limits', async () => {
    const rpc = new FakeRpc().respond('AudioLibrary.GetSongs', { songs: [{ songid: 9 }] });
    await expect(new KodiApi(rpc).searchSongs('abba', 50)).resolves.toEqual({
      items: [{ songid: 9 }],
      total: 1,
    });
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run tests/unit/kodi/api/api.test.ts`
Expected: FAIL (`getArtists is not a function`, and the `getAlbums` properties mismatch).

- [ ] **Step 3: Add the Kodi types**

In `src/lib/kodi/api/types.ts`, add `artistid` to `KodiAlbum` and the new types after `KodiSong`:

```ts
export type KodiAlbum = {
  albumid: number;
  label: string;
  title: string;
  displayartist: string;
  year: number;
  thumbnail: string;
  compilation: boolean;
  /** Album artist ids (not song artists); only present when requested. */
  artistid?: number[];
};
```

```ts
export type KodiArtist = {
  artistid: number;
  artist: string;
  label: string;
  thumbnail: string;
};

export type KodiGenre = {
  genreid: number;
  label: string;
  title: string;
};

/** One page of a filtered list plus the total number of matches. */
export type KodiPage<T> = { items: T[]; total: number };
```

- [ ] **Step 4: Implement the API methods**

In `src/lib/kodi/api/api.ts`:

1. Extend the import from `./types` with `type KodiArtist`, `type KodiGenre`, `type KodiPage`.
2. Change `ALBUM_PROPERTIES` and add constants below `SONG_PROPERTIES`:

```ts
const ALBUM_PROPERTIES = ['title', 'displayartist', 'year', 'thumbnail', 'compilation', 'artistid'];
```

```ts
const ARTIST_PROPERTIES = ['thumbnail'];
const ARTIST_SORT = { method: 'artist', ignorearticle: true };
const TITLE_SORT = { method: 'title', ignorearticle: true };

type ListResult = { limits?: { total: number } };

function contains(field: string, value: string) {
  return { field, operator: 'contains', value };
}

function page<T>(items: T[] | undefined, result: ListResult): KodiPage<T> {
  const list = items ?? [];
  return { items: list, total: result.limits?.total ?? list.length };
}
```

3. Add these methods after `getAlbumSongs`:

```ts
  async getArtists(): Promise<KodiArtist[]> {
    const result = await this.#rpc.call<{ artists?: KodiArtist[] }>('AudioLibrary.GetArtists', {
      albumartistsonly: false,
      properties: ARTIST_PROPERTIES,
      sort: ARTIST_SORT,
    });
    return result.artists ?? [];
  }

  async getArtistDetails(artistid: number): Promise<KodiArtist> {
    const result = await this.#rpc.call<{ artistdetails: KodiArtist }>(
      'AudioLibrary.GetArtistDetails',
      { artistid, properties: ARTIST_PROPERTIES },
    );
    return result.artistdetails;
  }

  /** Albums where the artist is album artist OR performs at least one song. */
  async getAlbumsByArtist(artistid: number): Promise<KodiAlbum[]> {
    const result = await this.#rpc.call<{ albums?: KodiAlbum[] }>('AudioLibrary.GetAlbums', {
      filter: { artistid },
      properties: ALBUM_PROPERTIES,
    });
    return result.albums ?? [];
  }

  async getSongsByArtist(artistid: number): Promise<KodiSong[]> {
    const result = await this.#rpc.call<{ songs?: KodiSong[] }>('AudioLibrary.GetSongs', {
      filter: { artistid },
      properties: SONG_PROPERTIES,
    });
    return result.songs ?? [];
  }

  async getGenres(): Promise<KodiGenre[]> {
    const result = await this.#rpc.call<{ genres?: KodiGenre[] }>('AudioLibrary.GetGenres', {
      properties: ['title'],
      sort: { method: 'title' },
    });
    return result.genres ?? [];
  }

  async getAlbumsByGenre(genreid: number): Promise<KodiAlbum[]> {
    const result = await this.#rpc.call<{ albums?: KodiAlbum[] }>('AudioLibrary.GetAlbums', {
      filter: { genreid },
      properties: ALBUM_PROPERTIES,
      sort: TITLE_SORT,
    });
    return result.albums ?? [];
  }

  async searchArtists(text: string, limit: number): Promise<KodiPage<KodiArtist>> {
    const result = await this.#rpc.call<{ artists?: KodiArtist[] } & ListResult>(
      'AudioLibrary.GetArtists',
      {
        albumartistsonly: false,
        properties: ARTIST_PROPERTIES,
        sort: ARTIST_SORT,
        filter: contains('artist', text),
        limits: { start: 0, end: limit },
      },
    );
    return page(result.artists, result);
  }

  /** Matches the album title only; artist hits come from searchArtists. */
  async searchAlbums(text: string, limit: number): Promise<KodiPage<KodiAlbum>> {
    const result = await this.#rpc.call<{ albums?: KodiAlbum[] } & ListResult>(
      'AudioLibrary.GetAlbums',
      {
        properties: ALBUM_PROPERTIES,
        sort: TITLE_SORT,
        filter: contains('album', text),
        limits: { start: 0, end: limit },
      },
    );
    return page(result.albums, result);
  }

  async searchSongs(text: string, limit: number): Promise<KodiPage<KodiSong>> {
    const result = await this.#rpc.call<{ songs?: KodiSong[] } & ListResult>(
      'AudioLibrary.GetSongs',
      {
        properties: SONG_PROPERTIES,
        sort: TITLE_SORT,
        filter: contains('title', text),
        limits: { start: 0, end: limit },
      },
    );
    return page(result.songs, result);
  }
```

4. In `scripts/record-fixtures.mjs`, change its `ALBUM_PROPERTIES` to the same list including `'artistid'` (the fixtures are re-recorded in Task 8).

- [ ] **Step 5: Run tests to verify they pass**

Run: `npx prettier --write src/lib/kodi/api tests/unit/kodi/api scripts/record-fixtures.mjs && npx vitest run tests/unit/kodi/api/api.test.ts && npm run check`
Expected: PASS, 0 errors.

- [ ] **Step 6: Commit**

```bash
git add src/lib/kodi/api tests/unit/kodi/api scripts/record-fixtures.mjs
git commit -m "feat(api): artist, genre and search queries" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01MrxP7J429zWcBd7BbBZ7TX"
```

---

### Task 2: Library domain — ids, types, mappers, artist helpers

**Files:**
- Modify: `src/lib/library/ids.ts`, `src/lib/library/types.ts`, `src/lib/library/mappers.ts`, `src/lib/library/repository.ts`
- Create: `src/lib/library/artist-detail.ts`
- Test: `tests/unit/library/ids.test.ts`, `tests/unit/library/mappers.test.ts`, `tests/unit/library/artist-detail.test.ts`

**Interfaces:**
- Consumes: `KodiArtist`, `KodiGenre`, `KodiAlbum.artistid` (Task 1).
- Produces:
  - `ids.ts`: `type ArtistId`, `type GenreId`, `kodiArtistId(n): ArtistId`, `kodiGenreId(n): GenreId`, `parseArtistId(raw): ArtistId | null`, `parseGenreId(raw): GenreId | null`; `kodiNumericId(id: AlbumId | TrackId | ArtistId | GenreId): number | null`.
  - `types.ts`: `Track.albumTitle: string`; `ArtistSummary { id: ArtistId; name: string; sortName: string; artwork?: ArtworkRef }`; `ArtistDetail { artist: ArtistSummary; albums: AlbumSummary[]; tracks: Track[] }`; `GenreSummary { id: GenreId; name: string }`; `ResultGroup<T> { items: T[]; total: number }`; `SearchResults { artists: ResultGroup<ArtistSummary>; albums: ResultGroup<AlbumSummary>; tracks: ResultGroup<Track> }`.
  - `mappers.ts`: `mapArtistSummary(a: KodiArtist): ArtistSummary`, `mapGenre(g: KodiGenre): GenreSummary`, `mapArtistDetail(a: KodiArtist, albums: readonly KodiAlbum[], songs: readonly KodiSong[]): ArtistDetail`.
  - `artist-detail.ts`: `appearsOn(detail: ArtistDetail): Track[]`, `artistPlayOrder(tracks: readonly Track[]): Track[]`.
  - `repository.ts`: `ArtistNotFoundError`, `GenreNotFoundError` (constructor `(id: string)`).

- [ ] **Step 1: Write the failing tests**

Append to `tests/unit/library/ids.test.ts` (merge the new names into the existing import from `ids`):

```ts
describe('artist and genre ids', () => {
  it('encodes and parses Kodi artist and genre ids', () => {
    expect(kodiArtistId(5)).toBe('k:5');
    expect(kodiGenreId(2)).toBe('k:2');
    expect(parseArtistId('k:5')).toBe('k:5');
    expect(parseGenreId('k:2')).toBe('k:2');
    expect(parseArtistId('x')).toBeNull();
    expect(parseGenreId('k:')).toBeNull();
    expect(kodiNumericId(kodiArtistId(5))).toBe(5);
    expect(kodiNumericId(kodiGenreId(2))).toBe(2);
  });
});
```

In `tests/unit/library/mappers.test.ts`, the existing `mapTrack(...)` `toEqual` expectation gets one more field. Add `albumTitle` with the value of the song helper's `album` field (read the helper at the top of the file; if it sets `album: 'Zwei Seiten'`, add `albumTitle: 'Zwei Seiten'`). Then append:

```ts
describe('artist and genre mappers', () => {
  const kodiArtist = { artistid: 5, artist: 'Die Ärzte', label: 'Die Ärzte', thumbnail: '' };
  const album = (albumid: number, title: string, artistid: number[]) => ({
    albumid,
    label: title,
    title,
    displayartist: '',
    year: 0,
    thumbnail: '',
    compilation: false,
    artistid,
  });
  const song = (songid: number, albumid: number, album: string, track: number) => ({
    songid,
    label: `Song ${songid}`,
    title: `Song ${songid}`,
    displayartist: 'Die Ärzte',
    albumid,
    album,
    track,
    disc: 1,
    duration: 100,
    thumbnail: '',
  });

  it('maps an artist with an article-free sort name and no empty artwork', () => {
    expect(mapArtistSummary(kodiArtist)).toEqual({
      id: 'k:5',
      name: 'Die Ärzte',
      sortName: 'arzte',
      artwork: undefined,
    });
  });

  it('falls back to the label when the artist name is empty', () => {
    expect(mapArtistSummary({ ...kodiArtist, artist: '' }).name).toBe('Die Ärzte');
  });

  it('maps a genre', () => {
    expect(mapGenre({ genreid: 2, label: 'Rock', title: 'Rock' })).toEqual({
      id: 'k:2',
      name: 'Rock',
    });
  });

  it('keeps only albums the artist is album artist of, tracks in play order', () => {
    const detail = mapArtistDetail(
      kodiArtist,
      [album(3, 'Zwei', [5]), album(4, 'Sampler', [9])],
      [song(11, 4, 'Sampler', 1), song(10, 3, 'Zwei', 2), song(12, 3, 'Zwei', 1)],
    );
    expect(detail.artist.id).toBe('k:5');
    expect(detail.albums.map((a) => a.id)).toEqual(['k:3']);
    expect(detail.tracks.map((t) => t.id)).toEqual(['k:11', 'k:12', 'k:10']);
  });
});
```

(Add `mapArtistDetail, mapArtistSummary, mapGenre` to the existing mappers import.)

Create `tests/unit/library/artist-detail.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { appearsOn, artistPlayOrder } from '../../../src/lib/library/artist-detail';
import type { AlbumSummary, ArtistDetail, Track } from '../../../src/lib/library/types';

const track = (
  id: string,
  albumId: string,
  albumTitle: string,
  disc: number,
  trackNumber: number,
): Track =>
  ({ id, albumId, albumTitle, disc, trackNumber, title: id, displayArtist: '' }) as Track;

describe('artistPlayOrder', () => {
  it('orders by album (ignoring articles), then disc, then track number', () => {
    const tracks = [
      track('k:1', 'k:20', 'Zwei Seiten', 2, 1),
      track('k:2', 'k:21', 'The Arrival', 1, 2),
      track('k:3', 'k:20', 'Zwei Seiten', 1, 3),
      track('k:4', 'k:21', 'The Arrival', 1, 1),
    ];
    expect(artistPlayOrder(tracks).map((t) => t.id)).toEqual(['k:4', 'k:2', 'k:3', 'k:1']);
  });

  it('keeps two albums with the same title apart', () => {
    const tracks = [
      track('k:1', 'k:31', 'Best Of', 1, 1),
      track('k:2', 'k:30', 'Best Of', 1, 1),
      track('k:3', 'k:31', 'Best Of', 1, 2),
    ];
    expect(artistPlayOrder(tracks).map((t) => t.id)).toEqual(['k:2', 'k:1', 'k:3']);
  });
});

describe('appearsOn', () => {
  it('returns the tracks whose album is not one of the artist’s own albums', () => {
    const detail = {
      albums: [{ id: 'k:20' }] as AlbumSummary[],
      tracks: [track('k:1', 'k:20', 'Own', 1, 1), track('k:2', 'k:99', 'Sampler', 1, 4)],
    } as ArtistDetail;
    expect(appearsOn(detail).map((t) => t.id)).toEqual(['k:2']);
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run tests/unit/library`
Expected: FAIL (missing exports `kodiArtistId`, `mapArtistSummary`, module `artist-detail`).

- [ ] **Step 3: Implement ids**

In `src/lib/library/ids.ts`, add after `TrackId`:

```ts
export type ArtistId = string & { readonly [idBrand]: 'ArtistId' };
export type GenreId = string & { readonly [idBrand]: 'GenreId' };
```

add after `kodiTrackId`:

```ts
export function kodiArtistId(artistid: number): ArtistId {
  return `k:${artistid}` as ArtistId;
}

export function kodiGenreId(genreid: number): GenreId {
  return `k:${genreid}` as GenreId;
}
```

change `kodiNumericId`'s parameter type to `id: AlbumId | TrackId | ArtistId | GenreId`, and append:

```ts
export function parseArtistId(raw: string): ArtistId | null {
  return KODI_ID.test(raw) ? (raw as ArtistId) : null;
}

export function parseGenreId(raw: string): GenreId | null {
  return KODI_ID.test(raw) ? (raw as GenreId) : null;
}
```

- [ ] **Step 4: Implement types**

In `src/lib/library/types.ts`, change the import to `import type { AlbumId, ArtistId, GenreId, TrackId } from './ids';`, add `albumTitle: string;` to `Track` directly after `albumId`, and append:

```ts
export type ArtistSummary = {
  id: ArtistId;
  name: string;
  sortName: string;
  artwork?: ArtworkRef;
};

export type ArtistDetail = {
  artist: ArtistSummary;
  /** Albums whose album artists include this artist. */
  albums: AlbumSummary[];
  /** Every song the artist performs, in play order (see artistPlayOrder). */
  tracks: Track[];
};

export type GenreSummary = {
  id: GenreId;
  name: string;
};

export type ResultGroup<T> = { items: T[]; total: number };

export type SearchResults = {
  artists: ResultGroup<ArtistSummary>;
  albums: ResultGroup<AlbumSummary>;
  tracks: ResultGroup<Track>;
};
```

- [ ] **Step 5: Implement artist helpers**

Create `src/lib/library/artist-detail.ts`:

```ts
import { compareKeys, sortKey } from './sort';
import type { ArtistDetail, Track } from './types';

/** Album (ignoring articles, album id as tie-break), then disc, then track number. */
export function artistPlayOrder(tracks: readonly Track[]): Track[] {
  return [...tracks].sort(
    (a, b) =>
      compareKeys(sortKey(a.albumTitle), sortKey(b.albumTitle)) ||
      a.albumId.localeCompare(b.albumId) ||
      a.disc - b.disc ||
      a.trackNumber - b.trackNumber,
  );
}

/** The artist's songs on albums that are not their own (samplers, guest appearances). */
export function appearsOn(detail: ArtistDetail): Track[] {
  const own = new Set(detail.albums.map((album) => album.id));
  return detail.tracks.filter((track) => !own.has(track.albumId));
}
```

- [ ] **Step 6: Implement mappers and errors**

In `src/lib/library/mappers.ts`:

```ts
import { toArtworkRef } from '../artwork/artwork';
import type { KodiAlbum, KodiArtist, KodiGenre, KodiSong } from '../kodi/api/types';
import { artistPlayOrder } from './artist-detail';
import { kodiAlbumId, kodiArtistId, kodiGenreId, kodiTrackId } from './ids';
import { sortKey } from './sort';
import type { AlbumDetail, AlbumSummary, ArtistDetail, ArtistSummary, GenreSummary, Track } from './types';
```

In `mapTrack`, add after `albumId`:

```ts
    albumTitle: song.album ?? '',
```

Append:

```ts
export function mapArtistSummary(artist: KodiArtist): ArtistSummary {
  const name = artist.artist || artist.label;
  return {
    id: kodiArtistId(artist.artistid),
    name,
    sortName: sortKey(name),
    artwork: toArtworkRef(artist.thumbnail),
  };
}

export function mapGenre(genre: KodiGenre): GenreSummary {
  return { id: kodiGenreId(genre.genreid), name: genre.title || genre.label };
}

export function mapArtistDetail(
  artist: KodiArtist,
  albums: readonly KodiAlbum[],
  songs: readonly KodiSong[],
): ArtistDetail {
  return {
    artist: mapArtistSummary(artist),
    albums: albums
      .filter((album) => album.artistid?.includes(artist.artistid))
      .map(mapAlbumSummary),
    tracks: artistPlayOrder(songs.map(mapTrack)),
  };
}
```

In `src/lib/library/repository.ts`, append:

```ts
export class ArtistNotFoundError extends Error {
  constructor(id: string) {
    super(`Artist not found: ${id}`);
    this.name = 'ArtistNotFoundError';
  }
}

export class GenreNotFoundError extends Error {
  constructor(id: string) {
    super(`Genre not found: ${id}`);
    this.name = 'GenreNotFoundError';
  }
}
```

- [ ] **Step 7: Run tests, type-check, commit**

Run: `npx prettier --write src/lib/library tests/unit/library && npx vitest run && npm run check`
Expected: PASS. If `npm run check` reports object literals of type `Track` missing `albumTitle` in other tests (e.g. `tests/unit/playback/*`, `tests/unit/routes/album-view.test.ts`), add `albumTitle: ''` to those literals.

```bash
git add src/lib/library tests
git commit -m "feat(library): artist and genre domain types and mappers" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01MrxP7J429zWcBd7BbBZ7TX"
```

---

### Task 3: `CachedList<T>` replaces `AlbumList`

**Files:**
- Create: `src/lib/library/cached-list.svelte.ts`
- Delete: `src/lib/library/album-list.svelte.ts`, `tests/unit/library/album-list.test.ts`
- Modify: `src/app/services.ts`
- Test: `tests/unit/library/cached-list.test.ts`

**Interfaces:**
- Produces: `class CachedList<T> { items: T[] | null; error: Error | null; loading: boolean; constructor(load: () => Promise<T[]>); ensureLoaded(): Promise<void>; refresh(): Promise<void>; refreshIfLoaded(): Promise<void> }`. `Services.albums` becomes `CachedList<AlbumSummary>`.

- [ ] **Step 1: Write the failing test**

Create `tests/unit/library/cached-list.test.ts`:

```ts
import { describe, expect, it, vi } from 'vitest';
import { CachedList } from '../../../src/lib/library/cached-list.svelte';

const items = [{ id: 'k:1' }];

describe('CachedList', () => {
  it('loads once and caches', async () => {
    const load = vi.fn().mockResolvedValue(items);
    const list = new CachedList(load);
    await Promise.all([list.ensureLoaded(), list.ensureLoaded()]);
    await list.ensureLoaded();
    expect(load).toHaveBeenCalledOnce();
    expect(list.items).toEqual(items);
    expect(list.loading).toBe(false);
  });

  it('stores errors instead of rejecting and retries on the next ensureLoaded', async () => {
    const load = vi.fn().mockRejectedValueOnce(new Error('down')).mockResolvedValueOnce(items);
    const list = new CachedList(load);
    await expect(list.ensureLoaded()).resolves.toBeUndefined();
    expect(list.error?.message).toBe('down');
    expect(list.items).toBeNull();
    await list.ensureLoaded();
    expect(list.error).toBeNull();
    expect(list.items).toEqual(items);
  });

  it('refresh() reloads even when cached', async () => {
    const load = vi.fn().mockResolvedValue(items);
    const list = new CachedList(load);
    await list.ensureLoaded();
    await list.refresh();
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('refreshIfLoaded() skips lists nobody has opened yet', async () => {
    const load = vi.fn().mockResolvedValue(items);
    const list = new CachedList(load);
    await list.refreshIfLoaded();
    expect(load).not.toHaveBeenCalled();
    await list.ensureLoaded();
    await list.refreshIfLoaded();
    expect(load).toHaveBeenCalledTimes(2);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/unit/library/cached-list.test.ts`
Expected: FAIL (cannot resolve `cached-list.svelte`).

- [ ] **Step 3: Implement**

Create `src/lib/library/cached-list.svelte.ts`:

```ts
/** Session cache of a whole library list (albums, artists, genres). Never rejects; failures land in `error`. */
export class CachedList<T> {
  items = $state.raw<T[] | null>(null);
  error = $state<Error | null>(null);
  loading = $state(false);

  readonly #load: () => Promise<T[]>;
  #inflight: Promise<void> | null = null;

  constructor(load: () => Promise<T[]>) {
    this.#load = load;
  }

  ensureLoaded(): Promise<void> {
    if (this.#inflight) return this.#inflight;
    if (this.items) return Promise.resolve();
    return this.refresh();
  }

  refresh(): Promise<void> {
    if (this.#inflight) return this.#inflight;
    this.loading = true;
    this.#inflight = this.#load()
      .then(
        (items) => {
          this.items = items;
          this.error = null;
        },
        (error: unknown) => {
          this.error = error instanceof Error ? error : new Error(String(error));
        },
      )
      .finally(() => {
        this.loading = false;
        this.#inflight = null;
      });
    return this.#inflight;
  }

  /** After a library scan/clean: reload what was shown, leave unopened lists for later. */
  refreshIfLoaded(): Promise<void> {
    return this.items ? this.refresh() : Promise.resolve();
  }
}
```

Delete the old files: `git rm src/lib/library/album-list.svelte.ts tests/unit/library/album-list.test.ts`.

In `src/app/services.ts`:
- replace `import { AlbumList } from '../lib/library/album-list.svelte';` with `import { CachedList } from '../lib/library/cached-list.svelte';` and add `import type { AlbumSummary } from '../lib/library/types';`
- in `Services`: `albums: CachedList<AlbumSummary>;`
- `const albums = new CachedList(() => library.getAlbums());`
- `maintenance.onJobFinished(() => void albums.refreshIfLoaded()),`

- [ ] **Step 4: Run tests, type-check, commit**

Run: `npx prettier --write src tests && npx vitest run && npm run check`
Expected: PASS, 0 errors.

```bash
git add -A src tests
git commit -m "refactor(library): generic CachedList replaces AlbumList" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01MrxP7J429zWcBd7BbBZ7TX"
```

---

### Task 4: `LibraryRepository` — artists, genres, search

**Files:**
- Modify: `src/lib/library/repository.ts`, `src/lib/library/kodi-live-repository.ts`
- Test: `tests/unit/library/kodi-live-repository.test.ts`

**Interfaces:**
- Consumes: Task 1 API methods; Task 2 mappers, ids, errors.
- Produces (`LibraryRepository`):
  ```ts
  getArtists(): Promise<ArtistSummary[]>;
  getArtist(id: ArtistId): Promise<ArtistDetail>;          // ArtistNotFoundError
  getGenres(): Promise<GenreSummary[]>;
  getGenreAlbums(id: GenreId): Promise<{ genre: GenreSummary; albums: AlbumSummary[] }>; // GenreNotFoundError
  search(query: string): Promise<SearchResults>;
  ```
  and `export const SEARCH_LIMIT = 50;` in `repository.ts`.

- [ ] **Step 1: Write the failing tests**

Append to `tests/unit/library/kodi-live-repository.test.ts` (extend imports: `kodiArtistId, kodiGenreId, type ArtistId` from ids; `ArtistNotFoundError, GenreNotFoundError` from repository; `appearsOn` from `../../../src/lib/library/artist-detail`; `KodiRpcError` from `../../../src/lib/kodi/rpc/errors`).

```ts
const kodiArtist = { artistid: 5, artist: 'ABBA', label: 'ABBA', thumbnail: '' };
const kodiSong = (songid: number, albumid: number, album: string, title: string, track: number) => ({
  songid,
  label: title,
  title,
  displayartist: 'ABBA',
  albumid,
  album,
  track,
  disc: 1,
  duration: 200,
  thumbnail: '',
});

describe('KodiLiveRepository artists', () => {
  it('maps all artists', async () => {
    const rpc = new FakeRpc().respond('AudioLibrary.GetArtists', { artists: [kodiArtist] });
    const artists = await new KodiLiveRepository(new KodiApi(rpc)).getArtists();
    expect(artists.map((a) => [a.id, a.name])).toEqual([['k:5', 'ABBA']]);
  });

  it('getArtist splits own albums from albums the artist only appears on', async () => {
    const rpc = new FakeRpc()
      .respond('AudioLibrary.GetArtistDetails', { artistdetails: kodiArtist })
      .respond('AudioLibrary.GetAlbums', {
        albums: [
          { ...kodiAlbum, albumid: 3, artistid: [5] },
          {
            ...kodiAlbum,
            albumid: 4,
            title: 'Kuschelrock 5',
            label: 'Kuschelrock 5',
            displayartist: 'Various Artists',
            artistid: [9],
          },
        ],
      })
      .respond('AudioLibrary.GetSongs', {
        songs: [
          kodiSong(11, 4, 'Kuschelrock 5', 'Fernando', 2),
          kodiSong(10, 3, 'Arrival', 'Dancing Queen', 1),
        ],
      });
    const detail = await new KodiLiveRepository(new KodiApi(rpc)).getArtist(kodiArtistId(5));
    expect(detail.artist.name).toBe('ABBA');
    expect(detail.albums.map((a) => a.id)).toEqual(['k:3']);
    expect(detail.tracks.map((t) => t.title)).toEqual(['Dancing Queen', 'Fernando']);
    expect(appearsOn(detail).map((t) => t.title)).toEqual(['Fernando']);
  });

  it('maps Kodi "invalid params" for an unknown artist to ArtistNotFoundError', async () => {
    const rpc = new FakeRpc()
      .respond('AudioLibrary.GetArtistDetails', () => {
        throw new KodiRpcError('AudioLibrary.GetArtistDetails', -32602, 'Invalid params.');
      })
      .respond('AudioLibrary.GetAlbums', {})
      .respond('AudioLibrary.GetSongs', {});
    const repo = new KodiLiveRepository(new KodiApi(rpc));
    await expect(repo.getArtist(kodiArtistId(999))).rejects.toBeInstanceOf(ArtistNotFoundError);
  });

  it('passes other errors through', async () => {
    const rpc = new FakeRpc()
      .respond('AudioLibrary.GetArtistDetails', () => {
        throw new Error('socket closed');
      })
      .respond('AudioLibrary.GetAlbums', {})
      .respond('AudioLibrary.GetSongs', {});
    const repo = new KodiLiveRepository(new KodiApi(rpc));
    await expect(repo.getArtist(kodiArtistId(5))).rejects.toThrow('socket closed');
  });

  it('rejects non-Kodi artist ids with ArtistNotFoundError', async () => {
    const repo = new KodiLiveRepository(new KodiApi(new FakeRpc()));
    await expect(repo.getArtist('c:x' as ArtistId)).rejects.toBeInstanceOf(ArtistNotFoundError);
  });
});

describe('KodiLiveRepository genres', () => {
  const genres = { genres: [{ genreid: 2, label: 'Pop', title: 'Pop' }] };

  it('maps all genres', async () => {
    const rpc = new FakeRpc().respond('AudioLibrary.GetGenres', genres);
    await expect(new KodiLiveRepository(new KodiApi(rpc)).getGenres()).resolves.toEqual([
      { id: 'k:2', name: 'Pop' },
    ]);
  });

  it('getGenreAlbums returns the genre and its albums', async () => {
    const rpc = new FakeRpc()
      .respond('AudioLibrary.GetGenres', genres)
      .respond('AudioLibrary.GetAlbums', { albums: [kodiAlbum] });
    const result = await new KodiLiveRepository(new KodiApi(rpc)).getGenreAlbums(kodiGenreId(2));
    expect(result.genre).toEqual({ id: 'k:2', name: 'Pop' });
    expect(result.albums.map((a) => a.title)).toEqual(['Arrival']);
  });

  it('throws GenreNotFoundError for a genre Kodi no longer has', async () => {
    const rpc = new FakeRpc()
      .respond('AudioLibrary.GetGenres', genres)
      .respond('AudioLibrary.GetAlbums', {});
    const repo = new KodiLiveRepository(new KodiApi(rpc));
    await expect(repo.getGenreAlbums(kodiGenreId(7))).rejects.toBeInstanceOf(GenreNotFoundError);
  });
});

describe('KodiLiveRepository search', () => {
  it('runs artist, album and song queries with the shared limit and maps totals', async () => {
    const rpc = new FakeRpc()
      .respond('AudioLibrary.GetArtists', { artists: [kodiArtist], limits: { total: 1 } })
      .respond('AudioLibrary.GetAlbums', { albums: [kodiAlbum], limits: { total: 60 } })
      .respond('AudioLibrary.GetSongs', { limits: { total: 0 } });
    const results = await new KodiLiveRepository(new KodiApi(rpc)).search('abba');
    expect(results.artists).toEqual({ items: [expect.objectContaining({ name: 'ABBA' })], total: 1 });
    expect(results.albums.total).toBe(60);
    expect(results.albums.items.map((a) => a.title)).toEqual(['Arrival']);
    expect(results.tracks).toEqual({ items: [], total: 0 });
    expect(rpc.calls.map((c) => (c.params as { limits: unknown }).limits)).toEqual([
      { start: 0, end: 50 },
      { start: 0, end: 50 },
      { start: 0, end: 50 },
    ]);
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run tests/unit/library/kodi-live-repository.test.ts`
Expected: FAIL (`getArtists is not a function`).

- [ ] **Step 3: Extend the interface**

Replace `src/lib/library/repository.ts`'s imports and interface (keep the three error classes):

```ts
import type { AlbumId, ArtistId, GenreId } from './ids';
import type {
  AlbumDetail,
  AlbumSummary,
  ArtistDetail,
  ArtistSummary,
  GenreSummary,
  SearchResults,
} from './types';

/** Maximum results per search group. */
export const SEARCH_LIMIT = 50;

/** The seam between UI and library data. Phase 1: KodiLiveRepository; later: a local mirror. */
export interface LibraryRepository {
  getAlbums(): Promise<AlbumSummary[]>;
  getAlbum(id: AlbumId): Promise<AlbumDetail>;
  getArtists(): Promise<ArtistSummary[]>;
  /** @throws ArtistNotFoundError */
  getArtist(id: ArtistId): Promise<ArtistDetail>;
  getGenres(): Promise<GenreSummary[]>;
  /** @throws GenreNotFoundError */
  getGenreAlbums(id: GenreId): Promise<{ genre: GenreSummary; albums: AlbumSummary[] }>;
  search(query: string): Promise<SearchResults>;
}
```

- [ ] **Step 4: Implement**

Replace `src/lib/library/kodi-live-repository.ts`:

```ts
import type { KodiApi } from '../kodi/api/api';
import { KodiRpcError } from '../kodi/rpc/errors';
import { kodiNumericId, type AlbumId, type ArtistId, type GenreId } from './ids';
import {
  mapAlbumDetail,
  mapAlbumSummary,
  mapArtistDetail,
  mapArtistSummary,
  mapGenre,
  mapTrack,
} from './mappers';
import {
  AlbumNotFoundError,
  ArtistNotFoundError,
  GenreNotFoundError,
  SEARCH_LIMIT,
  type LibraryRepository,
} from './repository';
import type {
  AlbumDetail,
  AlbumSummary,
  ArtistDetail,
  ArtistSummary,
  GenreSummary,
  SearchResults,
} from './types';

/** JSON-RPC "Invalid params": what Kodi answers for an id that is not in its database. */
const INVALID_PARAMS = -32602;

type LibraryApi = Pick<
  KodiApi,
  | 'getAlbums'
  | 'getAlbumDetails'
  | 'getAlbumSongs'
  | 'getArtists'
  | 'getArtistDetails'
  | 'getAlbumsByArtist'
  | 'getSongsByArtist'
  | 'getGenres'
  | 'getAlbumsByGenre'
  | 'searchArtists'
  | 'searchAlbums'
  | 'searchSongs'
>;

export class KodiLiveRepository implements LibraryRepository {
  readonly #api: LibraryApi;

  constructor(api: LibraryApi) {
    this.#api = api;
  }

  async getAlbums(): Promise<AlbumSummary[]> {
    return (await this.#api.getAlbums()).map(mapAlbumSummary);
  }

  async getAlbum(id: AlbumId): Promise<AlbumDetail> {
    const albumid = kodiNumericId(id);
    if (albumid === null) throw new AlbumNotFoundError(id);
    const [album, songs] = await Promise.all([
      this.#api.getAlbumDetails(albumid),
      this.#api.getAlbumSongs(albumid),
    ]);
    return mapAlbumDetail(album, songs);
  }

  async getArtists(): Promise<ArtistSummary[]> {
    return (await this.#api.getArtists()).map(mapArtistSummary);
  }

  async getArtist(id: ArtistId): Promise<ArtistDetail> {
    const artistid = kodiNumericId(id);
    if (artistid === null) throw new ArtistNotFoundError(id);
    const [artist, albums, songs] = await Promise.all([
      this.#api.getArtistDetails(artistid).catch((error: unknown) => {
        if (error instanceof KodiRpcError && error.code === INVALID_PARAMS) {
          throw new ArtistNotFoundError(id);
        }
        throw error;
      }),
      this.#api.getAlbumsByArtist(artistid),
      this.#api.getSongsByArtist(artistid),
    ]);
    return mapArtistDetail(artist, albums, songs);
  }

  async getGenres(): Promise<GenreSummary[]> {
    return (await this.#api.getGenres()).map(mapGenre);
  }

  async getGenreAlbums(id: GenreId): Promise<{ genre: GenreSummary; albums: AlbumSummary[] }> {
    const genreid = kodiNumericId(id);
    if (genreid === null) throw new GenreNotFoundError(id);
    // Kodi has no GetGenreDetails, so the name comes from the full (small) genre list.
    const [genres, albums] = await Promise.all([
      this.#api.getGenres(),
      this.#api.getAlbumsByGenre(genreid),
    ]);
    const genre = genres.find((candidate) => candidate.genreid === genreid);
    if (!genre) throw new GenreNotFoundError(id);
    return { genre: mapGenre(genre), albums: albums.map(mapAlbumSummary) };
  }

  async search(query: string): Promise<SearchResults> {
    const [artists, albums, songs] = await Promise.all([
      this.#api.searchArtists(query, SEARCH_LIMIT),
      this.#api.searchAlbums(query, SEARCH_LIMIT),
      this.#api.searchSongs(query, SEARCH_LIMIT),
    ]);
    return {
      artists: { items: artists.items.map(mapArtistSummary), total: artists.total },
      albums: { items: albums.items.map(mapAlbumSummary), total: albums.total },
      tracks: { items: songs.items.map(mapTrack), total: songs.total },
    };
  }
}
```

- [ ] **Step 5: Run tests, type-check, commit**

Run: `npx prettier --write src/lib/library tests/unit/library && npx vitest run && npm run check`
Expected: PASS, 0 errors.

```bash
git add src/lib/library tests/unit/library
git commit -m "feat(library): artists, genres and search in the live repository" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01MrxP7J429zWcBd7BbBZ7TX"
```

---

### Task 5: `SearchStore`

**Files:**
- Create: `src/lib/library/search-store.svelte.ts`
- Test: `tests/unit/library/search-store.test.ts`

**Interfaces:**
- Consumes: `LibraryRepository['search']`, `SearchResults` (Tasks 2/4).
- Produces: `SEARCH_MIN_LENGTH = 2`, `SEARCH_DELAY_MS = 300`, `class SearchStore { query: string; results: SearchResults | null; error: Error | null; loading: boolean; constructor(repo: Pick<LibraryRepository, 'search'>, options: { isConnected: () => boolean }); setQuery(value: string, options?: { immediate?: boolean }): void; run(): Promise<void>; dispose(): void }`.

- [ ] **Step 1: Write the failing test**

Create `tests/unit/library/search-store.test.ts`:

```ts
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SearchStore } from '../../../src/lib/library/search-store.svelte';
import type { SearchResults } from '../../../src/lib/library/types';

function results(artistTotal: number): SearchResults {
  return {
    artists: { items: [], total: artistTotal },
    albums: { items: [], total: 0 },
    tracks: { items: [], total: 0 },
  };
}

describe('SearchStore', () => {
  let connected: boolean;
  let search: ReturnType<typeof vi.fn<(query: string) => Promise<SearchResults>>>;
  let store: SearchStore;

  beforeEach(() => {
    vi.useFakeTimers();
    connected = true;
    search = vi.fn<(query: string) => Promise<SearchResults>>().mockResolvedValue(results(1));
    store = new SearchStore({ search }, { isConnected: () => connected });
  });

  afterEach(() => {
    store.dispose();
    vi.useRealTimers();
  });

  it('debounces typing and searches the trimmed query once', async () => {
    store.setQuery('ab');
    store.setQuery('abb');
    store.setQuery(' abba ');
    await vi.advanceTimersByTimeAsync(299);
    expect(search).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(search).toHaveBeenCalledExactlyOnceWith('abba');
    expect(store.query).toBe(' abba ');
    expect(store.results).toEqual(results(1));
    expect(store.loading).toBe(false);
  });

  it('ignores queries shorter than 2 characters and clears results', async () => {
    store.setQuery('ab');
    await vi.advanceTimersByTimeAsync(300);
    expect(store.results).not.toBeNull();
    store.setQuery(' a ');
    expect(store.results).toBeNull();
    await vi.advanceTimersByTimeAsync(300);
    expect(search).toHaveBeenCalledOnce();
  });

  it('drops a late answer to an older query', async () => {
    let resolveFirst!: (value: SearchResults) => void;
    search
      .mockImplementationOnce(() => new Promise((resolve) => (resolveFirst = resolve)))
      .mockResolvedValueOnce(results(2));
    store.setQuery('sin');
    await vi.advanceTimersByTimeAsync(300);
    store.setQuery('sine');
    await vi.advanceTimersByTimeAsync(300);
    resolveFirst(results(1));
    await vi.advanceTimersByTimeAsync(0);
    expect(store.results).toEqual(results(2));
    expect(store.loading).toBe(false);
  });

  it('stores errors instead of rejecting', async () => {
    search.mockRejectedValueOnce(new Error('down'));
    store.setQuery('abba', { immediate: true });
    await vi.advanceTimersByTimeAsync(0);
    expect(store.error?.message).toBe('down');
    expect(store.loading).toBe(false);
    await store.run();
    expect(store.error).toBeNull();
    expect(store.results).toEqual(results(1));
  });

  it('immediate queries skip the debounce', async () => {
    store.setQuery('abba', { immediate: true });
    await vi.advanceTimersByTimeAsync(0);
    expect(search).toHaveBeenCalledWith('abba');
  });

  it('sends nothing while disconnected; run() catches up after reconnecting', async () => {
    connected = false;
    store.setQuery('abba');
    await vi.advanceTimersByTimeAsync(300);
    expect(search).not.toHaveBeenCalled();
    connected = true;
    await store.run();
    expect(search).toHaveBeenCalledWith('abba');
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/unit/library/search-store.test.ts`
Expected: FAIL (cannot resolve `search-store.svelte`).

- [ ] **Step 3: Implement**

Create `src/lib/library/search-store.svelte.ts`:

```ts
import type { LibraryRepository } from './repository';
import type { SearchResults } from './types';

export const SEARCH_MIN_LENGTH = 2;
export const SEARCH_DELAY_MS = 300;

/** Debounced live search. Never rejects; failures land in `error`. Late answers to older queries are dropped. */
export class SearchStore {
  /** Exactly what the user typed (the field's value); searches use it trimmed. */
  query = $state('');
  results = $state.raw<SearchResults | null>(null);
  error = $state<Error | null>(null);
  loading = $state(false);

  readonly #repo: Pick<LibraryRepository, 'search'>;
  readonly #isConnected: () => boolean;
  #timer: ReturnType<typeof setTimeout> | undefined;
  #sequence = 0;

  constructor(repo: Pick<LibraryRepository, 'search'>, options: { isConnected: () => boolean }) {
    this.#repo = repo;
    this.#isConnected = options.isConnected;
  }

  setQuery(value: string, options: { immediate?: boolean } = {}): void {
    this.query = value;
    clearTimeout(this.#timer);
    if (value.trim().length < SEARCH_MIN_LENGTH) {
      this.#sequence++;
      this.results = null;
      this.error = null;
      this.loading = false;
      return;
    }
    if (options.immediate) void this.run();
    else this.#timer = setTimeout(() => void this.run(), SEARCH_DELAY_MS);
  }

  /** Runs the current query now: "Try again", after reconnecting, or when the debounce fires. */
  async run(): Promise<void> {
    clearTimeout(this.#timer);
    const query = this.query.trim();
    if (query.length < SEARCH_MIN_LENGTH || !this.#isConnected()) return;
    const sequence = ++this.#sequence;
    this.loading = true;
    try {
      const results = await this.#repo.search(query);
      if (sequence !== this.#sequence) return;
      this.results = results;
      this.error = null;
    } catch (cause) {
      if (sequence !== this.#sequence) return;
      this.error = cause instanceof Error ? cause : new Error(String(cause));
    } finally {
      if (sequence === this.#sequence) this.loading = false;
    }
  }

  dispose(): void {
    clearTimeout(this.#timer);
    this.#sequence++;
  }
}
```

- [ ] **Step 4: Run tests, type-check, commit**

Run: `npx prettier --write src/lib/library tests/unit/library && npx vitest run tests/unit/library && npm run check`
Expected: PASS.

```bash
git add src/lib/library/search-store.svelte.ts tests/unit/library/search-store.test.ts
git commit -m "feat(library): debounced search store" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01MrxP7J429zWcBd7BbBZ7TX"
```

---

### Task 6: Router — artist, search and genre routes

**Files:**
- Modify: `src/lib/router/router.svelte.ts`
- Test: `tests/unit/router/router.test.ts`

**Interfaces:**
- Consumes: `ArtistId`, `GenreId`, `parseArtistId`, `parseGenreId` (Task 2).
- Produces: `Route` union adds `{ name: 'artists' }`, `{ name: 'artist'; id: ArtistId }`, `{ name: 'search'; query: string }`, `{ name: 'genre'; id: GenreId }`; `Router.replace(route: Route): void`.

- [ ] **Step 1: Write the failing tests**

In `tests/unit/router/router.test.ts`, add these rows to the `parseHash` `it.each` table:

```ts
    ['#/artists', { name: 'artists' }],
    ['#/artist/k%3A7', { name: 'artist', id: 'k:7' }],
    ['#/artist/garbage', { name: 'artists' }],
    ['#/artist/%E0%A4%A', { name: 'artists' }],
    ['#/search', { name: 'search', query: '' }],
    ['#/search?q=abba', { name: 'search', query: 'abba' }],
    ['#/search?q=sin%C3%A9ad%20o', { name: 'search', query: 'sinéad o' }],
    ['#/genre/k%3A2', { name: 'genre', id: 'k:2' }],
    ['#/genre/nope', { name: 'search', query: '' }],
```

Append to the `hrefFor` describe:

```ts
  it('encodes new routes', () => {
    expect(hrefFor({ name: 'artists' })).toBe('#/artists');
    expect(hrefFor({ name: 'artist', id: kodiArtistId(7) })).toBe('#/artist/k%3A7');
    expect(hrefFor({ name: 'genre', id: kodiGenreId(2) })).toBe('#/genre/k%3A2');
    expect(hrefFor({ name: 'search', query: '' })).toBe('#/search');
    const search = { name: 'search', query: 'a b&c' } as const;
    expect(hrefFor(search)).toBe('#/search?q=a%20b%26c');
    expect(parseHash(hrefFor(search))).toEqual(search);
  });
```

Append to the `Router` describe:

```ts
  it('replace() updates hash and route without a new history entry', () => {
    router = new Router(window);
    const before = window.history.length;
    router.replace({ name: 'search', query: 'ab' });
    expect(window.location.hash).toBe('#/search?q=ab');
    expect(router.route).toEqual({ name: 'search', query: 'ab' });
    expect(window.history.length).toBe(before);
  });
```

Update the ids import: `import { kodiAlbumId, kodiArtistId, kodiGenreId } from '../../../src/lib/library/ids';`

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run tests/unit/router`
Expected: FAIL (new routes parse to `albums`, `replace is not a function`).

- [ ] **Step 3: Implement**

Replace the top of `src/lib/router/router.svelte.ts` (types, `parseHash`, `hrefFor`) with:

```ts
import {
  parseAlbumId,
  parseArtistId,
  parseGenreId,
  type AlbumId,
  type ArtistId,
  type GenreId,
} from '../library/ids';

export type Route =
  | { name: 'albums' }
  | { name: 'album'; id: AlbumId }
  | { name: 'artists' }
  | { name: 'artist'; id: ArtistId }
  | { name: 'search'; query: string }
  | { name: 'genre'; id: GenreId }
  | { name: 'settings' };

function decode(raw: string): string | null {
  try {
    return decodeURIComponent(raw);
  } catch {
    return null;
  }
}

export function parseHash(hash: string): Route {
  const raw = hash.replace(/^#/, '');
  const queryStart = raw.indexOf('?');
  const path = queryStart >= 0 ? raw.slice(0, queryStart) : raw;
  const params = new URLSearchParams(queryStart >= 0 ? raw.slice(queryStart + 1) : '');
  const [name, rawId, ...rest] = path.split('/').filter(Boolean);

  if (rawId === undefined) {
    if (name === 'settings') return { name: 'settings' };
    if (name === 'artists') return { name: 'artists' };
    if (name === 'search') return { name: 'search', query: params.get('q') ?? '' };
  } else if (rest.length === 0) {
    const decoded = decode(rawId) ?? '';
    if (name === 'album') {
      const id = parseAlbumId(decoded);
      if (id) return { name: 'album', id };
    }
    if (name === 'artist') {
      const id = parseArtistId(decoded);
      return id ? { name: 'artist', id } : { name: 'artists' };
    }
    if (name === 'genre') {
      const id = parseGenreId(decoded);
      return id ? { name: 'genre', id } : { name: 'search', query: '' };
    }
  }
  return { name: 'albums' };
}

export function hrefFor(route: Route): string {
  switch (route.name) {
    case 'albums':
      return '#/albums';
    case 'album':
      return `#/album/${encodeURIComponent(route.id)}`;
    case 'artists':
      return '#/artists';
    case 'artist':
      return `#/artist/${encodeURIComponent(route.id)}`;
    case 'search':
      return route.query ? `#/search?q=${encodeURIComponent(route.query)}` : '#/search';
    case 'genre':
      return `#/genre/${encodeURIComponent(route.id)}`;
    case 'settings':
      return '#/settings';
  }
}
```

Add to the `Router` class after `navigate`:

```ts
  /** Like navigate(), without a new history entry (used while typing a search query). */
  replace(route: Route): void {
    const url = new URL(this.#window.location.href);
    url.hash = hrefFor(route);
    this.#window.history.replaceState(this.#window.history.state, '', url);
    this.route = route;
  }
```

- [ ] **Step 4: Run tests, type-check, commit**

Run: `npx prettier --write src/lib/router tests/unit/router && npx vitest run && npm run check`
Expected: PASS. (`App.svelte` still compiles: unknown route names fall through to its `{:else}` branch.)

```bash
git add src/lib/router tests/unit/router
git commit -m "feat(router): artist, search and genre routes" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01MrxP7J429zWcBd7BbBZ7TX"
```

---

### Task 7: Play in album context + services wiring

**Files:**
- Create: `src/lib/playback/play-in-album.ts`
- Modify: `src/app/services.ts`
- Test: `tests/unit/playback/play-in-album.test.ts`

**Interfaces:**
- Consumes: `CachedList` (Task 3), repository methods (Task 4), `SearchStore` (Task 5).
- Produces: `playInAlbum(library: Pick<LibraryRepository, 'getAlbum'>, playback: Pick<PlaybackService, 'playTracks'>, track: Track): Promise<void>`; `Services` gains `artists: CachedList<ArtistSummary>`, `genres: CachedList<GenreSummary>`, `search: SearchStore`.

- [ ] **Step 1: Write the failing test**

Create `tests/unit/playback/play-in-album.test.ts`:

```ts
import { describe, expect, it, vi } from 'vitest';
import { playInAlbum } from '../../../src/lib/playback/play-in-album';
import type { AlbumDetail, Track } from '../../../src/lib/library/types';

const track = (id: string) => ({ id, albumId: 'k:4', title: id }) as Track;

describe('playInAlbum', () => {
  it('queues the whole album and starts at the tapped track', async () => {
    const tracks = [track('k:1'), track('k:2'), track('k:3')];
    const getAlbum = vi.fn().mockResolvedValue({ tracks } as unknown as AlbumDetail);
    const playTracks = vi.fn().mockResolvedValue(undefined);
    await playInAlbum({ getAlbum }, { playTracks }, track('k:2'));
    expect(getAlbum).toHaveBeenCalledWith('k:4');
    expect(playTracks).toHaveBeenCalledWith(tracks, 1);
  });

  it('plays just the track when its album no longer contains it', async () => {
    const getAlbum = vi.fn().mockResolvedValue({ tracks: [track('k:1')] } as unknown as AlbumDetail);
    const playTracks = vi.fn().mockResolvedValue(undefined);
    const lonely = track('k:9');
    await playInAlbum({ getAlbum }, { playTracks }, lonely);
    expect(playTracks).toHaveBeenCalledWith([lonely], 0);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/unit/playback/play-in-album.test.ts`
Expected: FAIL (cannot resolve module).

- [ ] **Step 3: Implement**

Create `src/lib/playback/play-in-album.ts`:

```ts
import type { LibraryRepository } from '../library/repository';
import type { Track } from '../library/types';
import type { PlaybackService } from './playback-service';

/** Plays a song found outside its album page (search, "Appears on") so the album continues after it. */
export async function playInAlbum(
  library: Pick<LibraryRepository, 'getAlbum'>,
  playback: Pick<PlaybackService, 'playTracks'>,
  track: Track,
): Promise<void> {
  const album = await library.getAlbum(track.albumId);
  const index = album.tracks.findIndex((candidate) => candidate.id === track.id);
  if (index >= 0) await playback.playTracks(album.tracks, index);
  else await playback.playTracks([track], 0);
}
```

In `src/app/services.ts`:

- imports: `import { SearchStore } from '../lib/library/search-store.svelte';` and extend the types import to `import type { AlbumSummary, ArtistSummary, GenreSummary } from '../lib/library/types';`
- `Services` interface, after `albums`:

```ts
  artists: CachedList<ArtistSummary>;
  genres: CachedList<GenreSummary>;
  search: SearchStore;
```

- after `const albums = …`:

```ts
  const artists = new CachedList(() => library.getArtists());
  const genres = new CachedList(() => library.getGenres());
  const search = new SearchStore(library, {
    isConnected: () => connection.status === 'connected',
  });
```

- replace the `maintenance.onJobFinished(...)` entry in `stops` with:

```ts
    maintenance.onJobFinished(() => {
      void albums.refreshIfLoaded();
      void artists.refreshIfLoaded();
      void genres.refreshIfLoaded();
    }),
```

- inside the `connection.onConnected` callback, after the maintenance resync line, add `void search.run();`
- in the returned object add `artists, genres, search,` after `albums,`
- in `stop`, add `search.dispose();` before `router.destroy();`

- [ ] **Step 4: Run tests, type-check, commit**

Run: `npx prettier --write src tests/unit/playback && npx vitest run && npm run check && npm run lint`
Expected: PASS.

```bash
git add src/lib/playback/play-in-album.ts src/app/services.ts tests/unit/playback/play-in-album.test.ts
git commit -m "feat(playback): play a song in its album context; wire artists, genres, search" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01MrxP7J429zWcBd7BbBZ7TX"
```

---

### Task 8: Recorded fixtures for artists and genres

**Files:**
- Modify: `scripts/record-fixtures.mjs`
- Create (generated): `tests/fixtures/kodi/artists.json`, `tests/fixtures/kodi/artist-abba.json`, `tests/fixtures/kodi/genres.json`; re-recorded `albums.json`, `songs-zwei-seiten.json`
- Test: `tests/unit/library/recorded-fixtures.test.ts`

**Interfaces:**
- Consumes: mappers and `appearsOn` (Task 2).

This task needs the **sample** Kodi. Check `docker ps`: if `musiccontrol-kodi-personal-1` is running, the user is using it. Ask the user before switching profiles, then run `mise run kodi:down && mise run sample:generate && mise run kodi:up sample && mise run kodi:scan`.

- [ ] **Step 1: Extend the recorder**

In `scripts/record-fixtures.mjs`, before the final `console.log`, add:

```js
const artists = await rpc('AudioLibrary.GetArtists', {
  albumartistsonly: false,
  properties: ['thumbnail'],
  sort: { method: 'artist', ignorearticle: true },
});
writeFileSync(`${OUT}/artists.json`, JSON.stringify(artists, null, 2) + '\n');

// Kodi matches artist names case-insensitively, so "ABBA" and the variant "Abba" share one entry.
const abba = artists.artists.find(
  (/** @type {{artist: string}} */ a) => a.artist.toLowerCase() === 'abba',
);
if (!abba) throw new Error('Sample artist ABBA missing: run sample:generate + kodi:scan');
const abbaAlbums = await rpc('AudioLibrary.GetAlbums', {
  filter: { artistid: abba.artistid },
  properties: ALBUM_PROPERTIES,
});
const abbaSongs = await rpc('AudioLibrary.GetSongs', {
  filter: { artistid: abba.artistid },
  properties: SONG_PROPERTIES,
});
writeFileSync(
  `${OUT}/artist-abba.json`,
  JSON.stringify({ artist: abba, albums: abbaAlbums, songs: abbaSongs }, null, 2) + '\n',
);

const genres = await rpc('AudioLibrary.GetGenres', {
  properties: ['title'],
  sort: { method: 'title' },
});
writeFileSync(`${OUT}/genres.json`, JSON.stringify(genres, null, 2) + '\n');
```

and change the final log to:

```js
console.log(
  `Recorded ${albums.albums.length} albums, ${songs.songs.length} songs, ` +
    `${artists.artists.length} artists and ${genres.genres.length} genres into ${OUT}`,
);
```

- [ ] **Step 2: Record**

Run: `mise run fixtures:record`
Expected: `Recorded … albums, 5 songs, … artists and … genres into tests/fixtures/kodi`. Check `jq '.albums[0].artistid' tests/fixtures/kodi/albums.json` prints an array.

- [ ] **Step 3: Write the fixture tests**

Append to `tests/unit/library/recorded-fixtures.test.ts` (merge imports):

```ts
import abbaFixture from '../../fixtures/kodi/artist-abba.json';
import artistsFixture from '../../fixtures/kodi/artists.json';
import genresFixture from '../../fixtures/kodi/genres.json';
import type { KodiArtist, KodiGenre } from '../../../src/lib/kodi/api/types';
import { appearsOn } from '../../../src/lib/library/artist-detail';
import { mapArtistDetail, mapArtistSummary, mapGenre } from '../../../src/lib/library/mappers';

describe('artist and genre mappers against recorded Kodi 21 responses', () => {
  it('lists song artists from samplers, not only album artists', () => {
    const names = (artistsFixture.artists as unknown as KodiArtist[])
      .map(mapArtistSummary)
      .map((a) => a.name);
    expect(names).toContain("Sinéad O'Connor");
    expect(names).toContain('Eagles');
  });

  it('splits ABBA into own albums and sampler songs', () => {
    const detail = mapArtistDetail(
      abbaFixture.artist as unknown as KodiArtist,
      abbaFixture.albums.albums as unknown as KodiAlbum[],
      abbaFixture.songs.songs as unknown as KodiSong[],
    );
    const own = detail.albums.map((a) => a.title);
    expect(own).toContain('Arrival');
    expect(own).not.toContain('Kuschelrock 5');
    expect(appearsOn(detail).map((t) => `${t.albumTitle}: ${t.title}`)).toContain(
      'Kuschelrock 5: Fernando',
    );
  });

  it('maps the sample genres', () => {
    const names = (genresFixture.genres as unknown as KodiGenre[]).map(mapGenre).map((g) => g.name);
    expect(names).toEqual(expect.arrayContaining(['Liedermacher', 'Pop', 'Punk', 'Rock']));
  });
});
```

- [ ] **Step 4: Run tests and commit**

Run: `npx prettier --write scripts tests && npx vitest run tests/unit/library && npm run check`
Expected: PASS. If the ABBA assertions fail, inspect `artist-abba.json` before changing the test: the spec's split rule (album `artistid` contains the artist) is what must hold.

```bash
git add scripts/record-fixtures.mjs tests/fixtures/kodi tests/unit/library/recorded-fixtures.test.ts
git commit -m "test(fixtures): record artists, ABBA detail and genres from Kodi 21" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01MrxP7J429zWcBd7BbBZ7TX"
```

---

### Task 9: Strings, `MediaRow`, `GenreTile`, `AlbumGrid`

**Files:**
- Modify: `messages/de.json`, `messages/en.json`
- Create: `src/ui/MediaRow.svelte`, `src/ui/GenreTile.svelte`, `src/routes/AlbumGrid.svelte`
- Modify: `src/routes/Albums.svelte`
- Test: `tests/component/MediaRow.test.ts`, `tests/component/GenreTile.test.ts`

**Interfaces:**
- Produces:
  - `MediaRow` props: `{ title: string; subtitle?: string; coverSrc?: string; placeholder: { initials: string; hue: number }; round?: boolean; href?: string; onclick?: () => void; playing?: boolean; disabled?: boolean }`. With `href` it renders a link, otherwise a button.
  - `GenreTile` props: `{ href: string; name: string; hue: number }`.
  - `AlbumGrid` props: `{ albums: readonly AlbumSummary[]; anchorIdFor?: (id: AlbumId) => string | undefined; scrubberGap?: boolean }`. It reads `artwork` from `getServices()`.
  - Message keys listed in Step 1.

Invoke `modern-web-guidance:modern-web-guidance` before writing the markup/CSS (list rows, link-vs-button rows, grids).

- [ ] **Step 1: Add the strings**

Add to `messages/de.json` (keep valid JSON; insert before the closing brace, after the last existing entry):

```json
  "nav_artists": "Interpreten",
  "nav_search": "Suche",
  "artists_title": "Interpreten",
  "artists_empty": "Keine Interpreten gefunden.",
  "artists_load_error": "Die Interpreten konnten nicht geladen werden.",
  "artist_albums": "Alben",
  "artist_appears_on": "Enthalten auf",
  "artist_no_songs": "Keine Titel von diesem Interpreten.",
  "artist_not_found": "Diesen Interpreten gibt es nicht mehr.",
  "artist_load_error": "Der Interpret konnte nicht geladen werden.",
  "artist_back_to_list": "Zu den Interpreten",
  "search_title": "Suche",
  "search_placeholder": "Interpreten, Alben, Titel",
  "search_artists": "Interpreten",
  "search_albums": "Alben",
  "search_songs": "Titel",
  "search_more": "{count} weitere – Suche verfeinern",
  "search_empty": "Nichts gefunden für „{query}“.",
  "search_error": "Die Suche ist fehlgeschlagen.",
  "search_genres": "Genres",
  "genres_load_error": "Die Genres konnten nicht geladen werden.",
  "genre_not_found": "Dieses Genre gibt es nicht mehr.",
  "genre_load_error": "Das Genre konnte nicht geladen werden.",
  "genre_empty": "Keine Alben in diesem Genre.",
  "genre_back_to_search": "Zur Suche"
```

Add to `messages/en.json`:

```json
  "nav_artists": "Artists",
  "nav_search": "Search",
  "artists_title": "Artists",
  "artists_empty": "No artists found.",
  "artists_load_error": "Couldn't load the artists.",
  "artist_albums": "Albums",
  "artist_appears_on": "Appears on",
  "artist_no_songs": "No songs by this artist.",
  "artist_not_found": "This artist no longer exists.",
  "artist_load_error": "Couldn't load this artist.",
  "artist_back_to_list": "All artists",
  "search_title": "Search",
  "search_placeholder": "Artists, albums, songs",
  "search_artists": "Artists",
  "search_albums": "Albums",
  "search_songs": "Songs",
  "search_more": "{count} more — refine your search",
  "search_empty": "Nothing found for “{query}”.",
  "search_error": "Search failed.",
  "search_genres": "Genres",
  "genres_load_error": "Couldn't load the genres.",
  "genre_not_found": "This genre no longer exists.",
  "genre_load_error": "Couldn't load this genre.",
  "genre_empty": "No albums in this genre.",
  "genre_back_to_search": "Back to search"
```

Run: `npm run build >/dev/null && echo ok` (regenerates `src/paraglide`). Expected: `ok`.

- [ ] **Step 2: Write the failing component tests**

Create `tests/component/MediaRow.test.ts`:

```ts
import { fireEvent, render, screen } from '@testing-library/svelte';
import { describe, expect, it, vi } from 'vitest';
import MediaRow from '../../src/ui/MediaRow.svelte';

const placeholder = { initials: 'AB', hue: 10 };

describe('MediaRow', () => {
  it('renders a link with title and subtitle when given an href', () => {
    render(MediaRow, { href: '#/artist/k%3A5', title: 'ABBA', subtitle: 'Pop', placeholder });
    const link = screen.getByRole('link', { name: /ABBA/ });
    expect(link).toHaveAttribute('href', '#/artist/k%3A5');
    expect(link).toHaveTextContent('Pop');
  });

  it('renders a button that calls onclick otherwise', async () => {
    const onclick = vi.fn();
    render(MediaRow, { title: 'Fernando', subtitle: 'Kuschelrock 5', placeholder, onclick });
    await fireEvent.click(screen.getByRole('button', { name: /Fernando/ }));
    expect(onclick).toHaveBeenCalledOnce();
  });

  it('marks the playing song and respects disabled', () => {
    render(MediaRow, { title: 'X', placeholder, onclick: vi.fn(), playing: true, disabled: true });
    const button = screen.getByRole('button');
    expect(button).toHaveAttribute('aria-current', 'true');
    expect(button).toBeDisabled();
  });
});
```

Create `tests/component/GenreTile.test.ts`:

```ts
import { render, screen } from '@testing-library/svelte';
import { describe, expect, it } from 'vitest';
import GenreTile from '../../src/ui/GenreTile.svelte';

describe('GenreTile', () => {
  it('links to the genre and shows its name', () => {
    render(GenreTile, { href: '#/genre/k%3A2', name: 'Liedermacher', hue: 120 });
    expect(screen.getByRole('link', { name: 'Liedermacher' })).toHaveAttribute(
      'href',
      '#/genre/k%3A2',
    );
  });
});
```

Run: `npx vitest run tests/component/MediaRow.test.ts tests/component/GenreTile.test.ts`
Expected: FAIL (components missing).

- [ ] **Step 3: Implement `MediaRow`**

Create `src/ui/MediaRow.svelte`:

```svelte
<script lang="ts">
  import Cover from './Cover.svelte';

  let {
    title,
    subtitle,
    coverSrc,
    placeholder,
    round = false,
    href,
    onclick,
    playing = false,
    disabled = false,
  }: {
    title: string;
    subtitle?: string;
    coverSrc?: string;
    placeholder: { initials: string; hue: number };
    /** Circular image, for artists. */
    round?: boolean;
    href?: string;
    onclick?: () => void;
    playing?: boolean;
    disabled?: boolean;
  } = $props();
</script>

{#snippet content()}
  <Cover src={coverSrc} {placeholder} size="thumb" />
  <span class="text">
    <span class="title">{title}</span>
    {#if subtitle}<span class="subtitle">{subtitle}</span>{/if}
  </span>
{/snippet}

{#if href}
  <a class="row" class:round {href}>{@render content()}</a>
{:else}
  <button
    type="button"
    class="row"
    class:round
    class:playing
    aria-current={playing ? 'true' : undefined}
    {disabled}
    {onclick}
  >
    {@render content()}
  </button>
{/if}

<style>
  .row {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    width: 100%;
    min-height: 64px;
    padding: var(--space-2);
    border: none;
    border-radius: var(--radius-s);
    background: transparent;
    color: inherit;
    text-align: start;
    text-decoration: none;
    cursor: pointer;
  }
  .row:active:not(:disabled) {
    background: var(--color-surface-2);
  }
  .row:disabled {
    opacity: 0.5;
  }
  .round :global(.cover) {
    border-radius: 50%;
  }
  .text {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }
  .title,
  .subtitle {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .subtitle {
    color: var(--color-text-muted);
    font-size: var(--text-s);
  }
  .playing .title {
    color: var(--color-accent);
    font-weight: 600;
  }
</style>
```

- [ ] **Step 4: Implement `GenreTile`**

Create `src/ui/GenreTile.svelte`:

```svelte
<script lang="ts">
  let { href, name, hue }: { href: string; name: string; hue: number } = $props();
</script>

<a class="genre" {href} style:--hue={hue}>{name}</a>

<style>
  .genre {
    display: flex;
    align-items: flex-end;
    min-height: 72px;
    padding: var(--space-3);
    border-radius: var(--radius-m);
    background: linear-gradient(
      135deg,
      hsl(var(--hue) 45% 34%),
      hsl(calc(var(--hue) + 40) 45% 22%)
    );
    color: var(--color-text);
    font-weight: 600;
    text-decoration: none;
    overflow-wrap: anywhere;
  }
  .genre:active {
    filter: brightness(1.15);
  }
</style>
```

- [ ] **Step 5: Extract `AlbumGrid`**

Create `src/routes/AlbumGrid.svelte`:

```svelte
<script lang="ts">
  import { getServices } from '../app/context';
  import { placeholderFor } from '../lib/artwork/artwork';
  import type { AlbumId } from '../lib/library/ids';
  import type { AlbumSummary } from '../lib/library/types';
  import { hrefFor } from '../lib/router/router.svelte';
  import AlbumTile from '../ui/AlbumTile.svelte';

  let {
    albums,
    anchorIdFor = () => undefined,
    scrubberGap = false,
  }: {
    albums: readonly AlbumSummary[];
    /** DOM id for A–Z jump targets. */
    anchorIdFor?: (id: AlbumId) => string | undefined;
    /** Leave room on the right for the A–Z scrubber. */
    scrubberGap?: boolean;
  } = $props();

  const { artwork } = getServices();
</script>

<ul class="grid" class:scrubber-gap={scrubberGap}>
  {#each albums as album (album.id)}
    <li id={anchorIdFor(album.id)}>
      <AlbumTile
        href={hrefFor({ name: 'album', id: album.id })}
        title={album.title}
        artist={album.displayArtist}
        coverSrc={artwork(album.artwork)}
        placeholder={placeholderFor(album.title)}
      />
    </li>
  {/each}
</ul>

<style>
  .grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(130px, calc(50% - var(--space-4))), 1fr));
    gap: var(--space-5) var(--space-4);
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .grid.scrubber-gap {
    /* clear the 48px A–Z scrubber hit strip */
    padding-right: 48px;
  }
  li {
    scroll-margin-top: calc(var(--safe-top) + var(--space-4));
  }
</style>
```

In `src/routes/Albums.svelte`:
- remove the imports of `placeholderFor`, `hrefFor` and `AlbumTile`; add `import AlbumGrid from './AlbumGrid.svelte';`
- change `const { albums, artwork, connection } = getServices();` to `const { albums, connection } = getServices();`
- replace the whole `<ul class="grid"> … </ul>` block with:

```svelte
  <AlbumGrid
    albums={sorted}
    anchorIdFor={(id) => (anchorIds.has(id) ? tileDomId(id) : undefined)}
    scrubberGap
  />
```

- delete the `.grid` and `li` rules from its `<style>`.

- [ ] **Step 6: Run tests, check, lint, commit**

Run: `npx prettier --write messages src tests && npx vitest run && npm run check && npm run lint`
Expected: PASS. Visually confirm the album grid is unchanged: `mise run dev` (Kodi must be up) and open `http://localhost:5173/` at 375 px width.

```bash
git add messages src tests
git commit -m "feat(ui): media rows, genre tiles, shared album grid and browse strings" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01MrxP7J429zWcBd7BbBZ7TX"
```

---

### Task 10: `DetailResource` for detail pages (Album page refactor)

**Files:**
- Create: `src/routes/detail-resource.svelte.ts`
- Modify: `src/routes/Album.svelte`
- Test: `tests/unit/routes/detail-resource.test.ts`

**Interfaces:**
- Produces: `class DetailResource<T> { value: T | null; error: Error | null; loading: boolean; readonly needsLoad: boolean; constructor(load: () => Promise<T>); load(): Promise<void>; clearError(): void }`.

- [ ] **Step 1: Write the failing test**

Create `tests/unit/routes/detail-resource.test.ts`:

```ts
import { describe, expect, it, vi } from 'vitest';
import { DetailResource } from '../../../src/routes/detail-resource.svelte';

describe('DetailResource', () => {
  it('needs a load until it has a value', async () => {
    const resource = new DetailResource(vi.fn().mockResolvedValue('album'));
    expect(resource.needsLoad).toBe(true);
    await resource.load();
    expect(resource.value).toBe('album');
    expect(resource.loading).toBe(false);
    expect(resource.needsLoad).toBe(false);
  });

  it('stores errors, does not retry by itself, and retries after clearError()', async () => {
    const load = vi.fn().mockRejectedValueOnce(new Error('down')).mockResolvedValueOnce('album');
    const resource = new DetailResource(load);
    await expect(resource.load()).resolves.toBeUndefined();
    expect(resource.error?.message).toBe('down');
    expect(resource.needsLoad).toBe(false);
    resource.clearError();
    expect(resource.needsLoad).toBe(true);
    await resource.load();
    expect(resource.value).toBe('album');
    expect(resource.error).toBeNull();
  });

  it('ignores a second load while one is running', async () => {
    const load = vi.fn().mockResolvedValue('album');
    const resource = new DetailResource(load);
    await Promise.all([resource.load(), resource.load()]);
    expect(load).toHaveBeenCalledOnce();
  });
});
```

Run: `npx vitest run tests/unit/routes/detail-resource.test.ts`
Expected: FAIL (module missing).

- [ ] **Step 2: Implement**

Create `src/routes/detail-resource.svelte.ts`:

```ts
/** Load state of one detail page (album, artist, genre). Never rejects; failures land in `error`. */
export class DetailResource<T> {
  value = $state.raw<T | null>(null);
  error = $state<Error | null>(null);
  loading = $state(false);

  readonly #load: () => Promise<T>;

  constructor(load: () => Promise<T>) {
    this.#load = load;
  }

  /** Nothing loaded, nothing loading, and no failure waiting for "Try again" or a reconnect. */
  get needsLoad(): boolean {
    return this.value === null && !this.loading && this.error === null;
  }

  async load(): Promise<void> {
    if (this.loading) return;
    this.loading = true;
    this.error = null;
    try {
      this.value = await this.#load();
    } catch (cause) {
      this.error = cause instanceof Error ? cause : new Error(String(cause));
    } finally {
      this.loading = false;
    }
  }

  /** A reconnect gives a failed load another chance. */
  clearError(): void {
    this.error = null;
  }
}
```

- [ ] **Step 3: Use it in `Album.svelte`**

In `src/routes/Album.svelte`:
- remove `import type { AlbumDetail } from '../lib/library/types';`, add `import { DetailResource } from './detail-resource.svelte';`
- replace the `album`/`error`/`loading` state, `load()` and both `$effect`s with:

```ts
  const detail = new DetailResource(() => library.getAlbum(id));
  const album = $derived(detail.value);

  $effect(() => {
    // A reconnect gives a failed load another chance.
    if (connection.status === 'connected') untrack(() => detail.clearError());
  });

  $effect(() => {
    if (connection.status === 'connected' && detail.needsLoad) void detail.load();
  });
```

- in the markup, replace `{#if error}` with `{#if detail.error}`, `onclick={() => void load()}` with `onclick={() => void detail.load()}`, and `{:else if loading && !album}` with `{:else if detail.loading && !album}`.

- [ ] **Step 4: Run tests, check, commit**

Run: `npx prettier --write src tests && npx vitest run && npm run check && npm run lint`
Expected: PASS. In the dev server, open an album, stop Kodi (`docker compose --profile sample stop`), reload the page (error + "Erneut versuchen"), start Kodi again (`docker compose --profile sample start`): the album loads by itself after reconnecting.

```bash
git add src/routes tests/unit/routes
git commit -m "refactor(album): DetailResource for detail page loading" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01MrxP7J429zWcBd7BbBZ7TX"
```

---

### Task 11: Artists list and tab

**Files:**
- Modify: `src/lib/library/sort.ts`, `src/routes/albums-grid.ts`
- Create: `src/routes/artists-list.ts`, `src/routes/Artists.svelte`
- Modify: `src/App.svelte`
- Test: `tests/unit/library/sort.test.ts`, `tests/unit/routes/artists-list.test.ts`

**Interfaces:**
- Consumes: `CachedList` `services.artists` (Task 7), `MediaRow` (Task 9), routes (Task 6).
- Produces: `firstByLetter<T, K>(sorted: readonly T[], key: (item: T) => string, id: (item: T) => K): Map<string, K>` in `sort.ts`; `sortArtists`, `artistLetterAnchors`, `artistDomId` in `artists-list.ts`.

Invoke `modern-web-guidance:modern-web-guidance` before writing the markup/CSS.

- [ ] **Step 1: Write the failing tests**

Append to `tests/unit/library/sort.test.ts` (add `firstByLetter` to its import):

```ts
describe('firstByLetter', () => {
  it('maps each index letter to the first item under it', () => {
    const items = [
      { id: 1, key: 'abba' },
      { id: 2, key: 'arzte' },
      { id: 3, key: '20 jahre' },
      { id: 4, key: 'beatles' },
    ];
    const anchors = firstByLetter(
      items,
      (item) => item.key,
      (item) => item.id,
    );
    expect([...anchors]).toEqual([
      ['A', 1],
      ['#', 3],
      ['B', 4],
    ]);
  });
});
```

Create `tests/unit/routes/artists-list.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import type { ArtistSummary } from '../../../src/lib/library/types';
import { artistDomId, artistLetterAnchors, sortArtists } from '../../../src/routes/artists-list';

const artist = (id: string, sortName: string) => ({ id, name: sortName, sortName }) as ArtistSummary;

describe('artists list', () => {
  it('sorts by sort name with German collation', () => {
    const sorted = sortArtists([artist('k:1', 'zz top'), artist('k:2', 'arzte'), artist('k:3', 'abba')]);
    expect(sorted.map((a) => a.id)).toEqual(['k:3', 'k:2', 'k:1']);
  });

  it('anchors the first artist per letter', () => {
    const anchors = artistLetterAnchors([artist('k:3', 'abba'), artist('k:2', 'arzte'), artist('k:1', 'zz top')]);
    expect([...anchors]).toEqual([
      ['A', 'k:3'],
      ['Z', 'k:1'],
    ]);
  });

  it('builds DOM-safe ids', () => {
    expect(artistDomId(artist('k:12', 'x').id)).toBe('artist-k-12');
  });
});
```

Run: `npx vitest run tests/unit/library/sort.test.ts tests/unit/routes/artists-list.test.ts`
Expected: FAIL.

- [ ] **Step 2: Implement the helpers**

Append to `src/lib/library/sort.ts`:

```ts
/** For an A–Z scrubber: each index letter mapped to the id of the first item under it. */
export function firstByLetter<T, K>(
  sorted: readonly T[],
  key: (item: T) => string,
  id: (item: T) => K,
): Map<string, K> {
  const anchors = new Map<string, K>();
  for (const item of sorted) {
    const letter = indexLetter(key(item));
    if (!anchors.has(letter)) anchors.set(letter, id(item));
  }
  return anchors;
}
```

In `src/routes/albums-grid.ts`, import `firstByLetter` from `../lib/library/sort` and replace the body of `letterAnchors` with:

```ts
  return firstByLetter(
    sorted,
    (album) => (sort === 'title' ? album.sortTitle : album.sortArtist),
    (album) => album.id,
  );
```

(drop the now-unused `indexLetter` import if ESLint reports it.)

Create `src/routes/artists-list.ts`:

```ts
import type { ArtistId } from '../lib/library/ids';
import { compareKeys, firstByLetter } from '../lib/library/sort';
import type { ArtistSummary } from '../lib/library/types';

export function sortArtists(artists: readonly ArtistSummary[]): ArtistSummary[] {
  return [...artists].sort((a, b) => compareKeys(a.sortName, b.sortName));
}

export function artistLetterAnchors(sorted: readonly ArtistSummary[]): Map<string, ArtistId> {
  return firstByLetter(
    sorted,
    (artist) => artist.sortName,
    (artist) => artist.id,
  );
}

export function artistDomId(id: ArtistId): string {
  return `artist-${id.replace(/[^a-zA-Z0-9_-]/g, '-')}`;
}
```

Run: `npx vitest run tests/unit` — Expected: PASS (including the unchanged `albums-grid` tests).

- [ ] **Step 3: Implement the page**

Create `src/routes/Artists.svelte`:

```svelte
<script lang="ts">
  import { untrack } from 'svelte';
  import { getServices } from '../app/context';
  import { placeholderFor } from '../lib/artwork/artwork';
  import { m } from '../lib/i18n';
  import { hrefFor } from '../lib/router/router.svelte';
  import AlphabetScrubber from '../ui/AlphabetScrubber.svelte';
  import MediaRow from '../ui/MediaRow.svelte';
  import { artistDomId, artistLetterAnchors, sortArtists } from './artists-list';

  const { artists, artwork, connection } = getServices();

  const sorted = $derived(artists.items ? sortArtists(artists.items) : []);
  const anchors = $derived(artistLetterAnchors(sorted));
  const anchorIds = $derived(new Set(anchors.values()));

  $effect(() => {
    if (connection.status === 'connected') untrack(() => void artists.ensureLoaded());
  });

  function jump(letter: string) {
    const id = anchors.get(letter);
    if (id) document.getElementById(artistDomId(id))?.scrollIntoView({ block: 'start' });
  }
</script>

<h1>{m.artists_title()}</h1>

{#if artists.error && !artists.items}
  <div class="message">
    <p>{m.artists_load_error()}</p>
    <button type="button" class="button primary" onclick={() => void artists.refresh()}>
      {m.retry()}
    </button>
  </div>
{:else if artists.loading && !artists.items}
  <p class="message">{m.loading()}</p>
{:else if artists.items && artists.items.length === 0}
  <p class="message">{m.artists_empty()}</p>
{:else}
  <ul class="list">
    {#each sorted as artist (artist.id)}
      <li id={anchorIds.has(artist.id) ? artistDomId(artist.id) : undefined}>
        <MediaRow
          href={hrefFor({ name: 'artist', id: artist.id })}
          title={artist.name}
          coverSrc={artwork(artist.artwork)}
          placeholder={placeholderFor(artist.name)}
          round
        />
      </li>
    {/each}
  </ul>
  {#if anchors.size > 1}
    <AlphabetScrubber letters={[...anchors.keys()]} onselect={jump} />
  {/if}
{/if}

<style>
  h1 {
    margin: 0 0 var(--space-4);
    font-size: var(--text-xl);
  }
  .list {
    margin: 0;
    /* clear the 48px A–Z scrubber hit strip */
    padding: 0 48px 0 0;
    list-style: none;
  }
  li {
    scroll-margin-top: calc(var(--safe-top) + var(--space-4));
  }
  .message {
    display: grid;
    gap: var(--space-3);
    justify-items: center;
    margin-top: 20vh;
    color: var(--color-text-muted);
    text-align: center;
  }
</style>
```

- [ ] **Step 4: Tab and route in `App.svelte`**

In `src/App.svelte`:
- icons import: `import { Disc3, MicVocal, Settings as SettingsIcon } from '@lucide/svelte';`
- `import Artists from './routes/Artists.svelte';`
- insert a tab between Albums and Settings:

```ts
    {
      href: hrefFor({ name: 'artists' }),
      label: m.nav_artists(),
      icon: MicVocal,
      active: route.name === 'artists' || route.name === 'artist',
    },
```

- add a branch before `{:else if route.name === 'settings'}`:

```svelte
  {:else if route.name === 'artists'}
    <Artists />
```

- [ ] **Step 5: Verify and commit**

Run: `npx prettier --write src tests && npx vitest run && npm run check && npm run lint`
Expected: PASS. Dev server at 375 px: the Artists tab lists artists A–Z, the scrubber jumps, round placeholders show initials.

```bash
git add src tests
git commit -m "feat(artists): artist list with A–Z scrubber and tab" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01MrxP7J429zWcBd7BbBZ7TX"
```

---

### Task 12: Artist page

**Files:**
- Create: `src/routes/Artist.svelte`
- Modify: `src/App.svelte`

**Interfaces:**
- Consumes: `DetailResource` (Task 10), `library.getArtist`, `ArtistNotFoundError` (Tasks 2/4), `appearsOn` (Task 2), `playInAlbum` (Task 7), `AlbumGrid`/`MediaRow` (Task 9), `sortAlbums` (`./albums-grid`), `randomStartIndex` (`./album-view`).

Invoke `modern-web-guidance:modern-web-guidance` before writing the markup/CSS. This page is covered by the E2E test in Task 15.

- [ ] **Step 1: Implement the page**

Create `src/routes/Artist.svelte`:

```svelte
<script lang="ts">
  import { untrack } from 'svelte';
  import { ChevronLeft, Play, Shuffle } from '@lucide/svelte';
  import { getServices } from '../app/context';
  import { placeholderFor } from '../lib/artwork/artwork';
  import { m } from '../lib/i18n';
  import { appearsOn } from '../lib/library/artist-detail';
  import type { ArtistId } from '../lib/library/ids';
  import { ArtistNotFoundError } from '../lib/library/repository';
  import type { Track } from '../lib/library/types';
  import { playInAlbum } from '../lib/playback/play-in-album';
  import { hrefFor } from '../lib/router/router.svelte';
  import Cover from '../ui/Cover.svelte';
  import IconButton from '../ui/IconButton.svelte';
  import MediaRow from '../ui/MediaRow.svelte';
  import { withErrorToast } from '../ui/toasts.svelte';
  import AlbumGrid from './AlbumGrid.svelte';
  import { randomStartIndex } from './album-view';
  import { sortAlbums } from './albums-grid';
  import { DetailResource } from './detail-resource.svelte';

  let { id }: { id: ArtistId } = $props();

  const { library, playback, player, artwork, connection, router } = getServices();

  const detail = new DetailResource(() => library.getArtist(id));
  const ownAlbums = $derived(detail.value ? sortAlbums(detail.value.albums, 'artist') : []);
  const others = $derived(detail.value ? appearsOn(detail.value) : []);
  const canControl = $derived(connection.status === 'connected');

  $effect(() => {
    if (connection.status === 'connected') untrack(() => detail.clearError());
  });

  $effect(() => {
    if (connection.status === 'connected' && detail.needsLoad) void detail.load();
  });

  function playAll(shuffled: boolean) {
    const tracks = detail.value?.tracks;
    if (!tracks?.length) return;
    const start = shuffled ? randomStartIndex(tracks.length) : 0;
    void withErrorToast(
      () => playback.playTracks(tracks, start, { shuffled }),
      m.toast_playback_failed(),
    );
  }

  function playTrack(track: Track) {
    void withErrorToast(() => playInAlbum(library, playback, track), m.toast_playback_failed());
  }

  function back() {
    if (history.length > 1) history.back();
    else router.navigate({ name: 'artists' });
  }
</script>

<div class="topbar">
  <IconButton label={m.back()} onclick={back}><ChevronLeft /></IconButton>
</div>

{#if detail.error instanceof ArtistNotFoundError}
  <div class="message">
    <p>{m.artist_not_found()}</p>
    <a class="button" href={hrefFor({ name: 'artists' })}>{m.artist_back_to_list()}</a>
  </div>
{:else if detail.error}
  <div class="message">
    <p>{m.artist_load_error()}</p>
    <button type="button" class="button primary" onclick={() => void detail.load()}>
      {m.retry()}
    </button>
  </div>
{:else if detail.loading && !detail.value}
  <p class="message">{m.loading()}</p>
{:else if detail.value}
  {@const artist = detail.value.artist}
  <header>
    <div class="portrait">
      <Cover
        src={artwork(artist.artwork)}
        placeholder={placeholderFor(artist.name)}
        alt=""
        size="hero"
      />
    </div>
    <h1>{artist.name}</h1>
    {#if detail.value.tracks.length > 0}
      <div class="actions">
        <button
          type="button"
          class="button primary"
          disabled={!canControl}
          onclick={() => playAll(false)}
        >
          <Play size={20} aria-hidden="true" />
          {m.album_play()}
        </button>
        <button type="button" class="button" disabled={!canControl} onclick={() => playAll(true)}>
          <Shuffle size={20} aria-hidden="true" />
          {m.album_shuffle()}
        </button>
      </div>
    {/if}
  </header>

  {#if ownAlbums.length > 0}
    <section>
      <h2>{m.artist_albums()}</h2>
      <AlbumGrid albums={ownAlbums} />
    </section>
  {/if}

  {#if others.length > 0}
    <section>
      <h2>{m.artist_appears_on()}</h2>
      <ul class="rows">
        {#each others as track (track.id)}
          <li>
            <MediaRow
              title={track.title}
              subtitle={track.albumTitle}
              coverSrc={artwork(track.artwork)}
              placeholder={placeholderFor(track.albumTitle || track.title)}
              playing={player.item?.trackId === track.id}
              disabled={!canControl}
              onclick={() => playTrack(track)}
            />
          </li>
        {/each}
      </ul>
    </section>
  {/if}

  {#if ownAlbums.length === 0 && others.length === 0}
    <p class="message">{m.artist_no_songs()}</p>
  {/if}
{/if}

<style>
  .topbar {
    margin: calc(var(--space-2) * -1) 0 0 calc(var(--space-3) * -1);
  }
  header {
    display: grid;
    justify-items: center;
    gap: var(--space-2);
    margin-bottom: var(--space-5);
    text-align: center;
  }
  .portrait :global(.cover) {
    width: min(50vw, 24dvh, 240px);
    border-radius: 50%;
  }
  h1 {
    margin: var(--space-4) 0 0;
    font-size: var(--text-xl);
  }
  .actions {
    display: flex;
    gap: var(--space-3);
    margin-top: var(--space-3);
  }
  section {
    margin-top: var(--space-5);
  }
  h2 {
    margin: 0 0 var(--space-3);
    font-size: var(--text-l);
  }
  .rows {
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .message {
    display: grid;
    gap: var(--space-3);
    justify-items: center;
    margin-top: 20vh;
    color: var(--color-text-muted);
    text-align: center;
  }
</style>
```

- [ ] **Step 2: Route in `App.svelte`**

Add `import Artist from './routes/Artist.svelte';` and, after the `artists` branch:

```svelte
  {:else if route.name === 'artist'}
    {#key route.id}
      <Artist id={route.id} />
    {/key}
```

- [ ] **Step 3: Verify and commit**

Run: `npx prettier --write src && npx vitest run && npm run check && npm run lint`
Expected: PASS. Dev server (sample profile): Artists → ABBA shows "Alben" with Arrival and "Enthalten auf" with Fernando; tapping Fernando plays it and the mini player shows it; "Abspielen" plays all ABBA songs; `#/artist/k%3A999999` shows the not-found message.

```bash
git add src
git commit -m "feat(artist): artist page with albums and appears-on songs" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01MrxP7J429zWcBd7BbBZ7TX"
```

---

### Task 13: Search page and tab

**Files:**
- Create: `src/routes/Search.svelte`
- Modify: `src/App.svelte`

**Interfaces:**
- Consumes: `services.search` (`SearchStore`, Task 5/7), `SEARCH_MIN_LENGTH`, `services.genres` (Task 7), `router.replace` (Task 6), `MediaRow`/`GenreTile` (Task 9), `playInAlbum` (Task 7).

Invoke `modern-web-guidance:modern-web-guidance` before writing the markup/CSS (search input on iOS: `type="search"`, `enterkeyhint`, font size ≥ 16 px, no autocorrect).

- [ ] **Step 1: Implement the page**

Create `src/routes/Search.svelte`:

```svelte
<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import { getServices } from '../app/context';
  import { placeholderFor } from '../lib/artwork/artwork';
  import { m } from '../lib/i18n';
  import { SEARCH_MIN_LENGTH } from '../lib/library/search-store.svelte';
  import type { Track } from '../lib/library/types';
  import { playInAlbum } from '../lib/playback/play-in-album';
  import { hrefFor } from '../lib/router/router.svelte';
  import GenreTile from '../ui/GenreTile.svelte';
  import MediaRow from '../ui/MediaRow.svelte';
  import { withErrorToast } from '../ui/toasts.svelte';

  let { query }: { query: string } = $props();

  const { search, genres, library, playback, player, artwork, connection, router } = getServices();

  const canControl = $derived(connection.status === 'connected');
  const showGenres = $derived(search.query.trim().length < SEARCH_MIN_LENGTH);
  const results = $derived(search.results);
  const nothingFound = $derived(
    results !== null &&
      results.artists.total + results.albums.total + results.tracks.total === 0,
  );

  onMount(() => {
    // A shared or restored #/search?q=… link: search right away. Coming back from a result keeps
    // the store's query and results, so nothing is sent again.
    const initial = untrack(() => query);
    if (initial !== search.query) search.setQuery(initial, { immediate: true });
  });

  $effect(() => {
    if (connection.status === 'connected') untrack(() => void genres.ensureLoaded());
  });

  function oninput(event: Event & { currentTarget: HTMLInputElement }) {
    const value = event.currentTarget.value;
    search.setQuery(value);
    router.replace({ name: 'search', query: value });
  }

  function playTrack(track: Track) {
    void withErrorToast(() => playInAlbum(library, playback, track), m.toast_playback_failed());
  }
</script>

<h1>{m.search_title()}</h1>

<form role="search" onsubmit={(event) => event.preventDefault()}>
  <input
    type="search"
    value={search.query}
    {oninput}
    placeholder={m.search_placeholder()}
    aria-label={m.search_placeholder()}
    enterkeyhint="search"
    autocomplete="off"
    autocapitalize="off"
    spellcheck="false"
  />
</form>

{#snippet more(total: number, shown: number)}
  {#if total > shown}
    <p class="more">{m.search_more({ count: total - shown })}</p>
  {/if}
{/snippet}

{#if showGenres}
  <h2>{m.search_genres()}</h2>
  {#if genres.error && !genres.items}
    <div class="message">
      <p>{m.genres_load_error()}</p>
      <button type="button" class="button primary" onclick={() => void genres.refresh()}>
        {m.retry()}
      </button>
    </div>
  {:else if genres.items}
    <ul class="genres">
      {#each genres.items as genre (genre.id)}
        <li>
          <GenreTile
            href={hrefFor({ name: 'genre', id: genre.id })}
            name={genre.name}
            hue={placeholderFor(genre.name).hue}
          />
        </li>
      {/each}
    </ul>
  {:else}
    <p class="message">{m.loading()}</p>
  {/if}
{:else if search.error}
  <div class="message">
    <p>{m.search_error()}</p>
    <button type="button" class="button primary" onclick={() => void search.run()}>
      {m.retry()}
    </button>
  </div>
{:else if nothingFound}
  <p class="message">{m.search_empty({ query: search.query.trim() })}</p>
{:else if results}
  {#if results.artists.items.length > 0}
    <section>
      <h2>{m.search_artists()}</h2>
      <ul class="rows">
        {#each results.artists.items as artist (artist.id)}
          <li>
            <MediaRow
              href={hrefFor({ name: 'artist', id: artist.id })}
              title={artist.name}
              coverSrc={artwork(artist.artwork)}
              placeholder={placeholderFor(artist.name)}
              round
            />
          </li>
        {/each}
      </ul>
      {@render more(results.artists.total, results.artists.items.length)}
    </section>
  {/if}
  {#if results.albums.items.length > 0}
    <section>
      <h2>{m.search_albums()}</h2>
      <ul class="rows">
        {#each results.albums.items as album (album.id)}
          <li>
            <MediaRow
              href={hrefFor({ name: 'album', id: album.id })}
              title={album.title}
              subtitle={album.displayArtist}
              coverSrc={artwork(album.artwork)}
              placeholder={placeholderFor(album.title)}
            />
          </li>
        {/each}
      </ul>
      {@render more(results.albums.total, results.albums.items.length)}
    </section>
  {/if}
  {#if results.tracks.items.length > 0}
    <section>
      <h2>{m.search_songs()}</h2>
      <ul class="rows">
        {#each results.tracks.items as track (track.id)}
          <li>
            <MediaRow
              title={track.title}
              subtitle={track.displayArtist}
              coverSrc={artwork(track.artwork)}
              placeholder={placeholderFor(track.albumTitle || track.title)}
              playing={player.item?.trackId === track.id}
              disabled={!canControl}
              onclick={() => playTrack(track)}
            />
          </li>
        {/each}
      </ul>
      {@render more(results.tracks.total, results.tracks.items.length)}
    </section>
  {/if}
{:else if search.loading}
  <p class="message">{m.loading()}</p>
{/if}

<style>
  h1 {
    margin: 0 0 var(--space-4);
    font-size: var(--text-xl);
  }
  form {
    margin-bottom: var(--space-5);
  }
  input {
    width: 100%;
    min-height: var(--touch);
    padding: 0 var(--space-4);
    border: 1px solid var(--color-border);
    border-radius: 999px;
    background: var(--color-surface);
    color: var(--color-text);
    /* ≥ 16px: iOS zooms into smaller inputs on focus */
    font-size: max(16px, var(--text-m));
  }
  h2 {
    margin: 0 0 var(--space-3);
    font-size: var(--text-l);
  }
  section + section {
    margin-top: var(--space-5);
  }
  .rows {
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .genres {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(150px, calc(50% - var(--space-3))), 1fr));
    gap: var(--space-3);
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .more {
    margin: var(--space-2) var(--space-2) 0;
    color: var(--color-text-muted);
    font-size: var(--text-s);
  }
  .message {
    display: grid;
    gap: var(--space-3);
    justify-items: center;
    margin-top: 15vh;
    color: var(--color-text-muted);
    text-align: center;
  }
</style>
```

- [ ] **Step 2: Tab and route in `App.svelte`**

- icons import adds `Search as SearchIcon`
- `import Search from './routes/Search.svelte';`
- destructure `search` from `services`: `const { connection, player, playback, router, artwork, search } = services;`
- insert a tab between Artists and Settings (the tab returns to the last query):

```ts
    {
      href: hrefFor({ name: 'search', query: search.query }),
      label: m.nav_search(),
      icon: SearchIcon,
      active: route.name === 'search' || route.name === 'genre',
    },
```

- add a branch after the `artist` branch:

```svelte
  {:else if route.name === 'search'}
    <Search query={route.query} />
```

- [ ] **Step 3: Verify and commit**

Run: `npx prettier --write src && npx vitest run && npm run check && npm run lint`
Expected: PASS. Dev server at 375 px: Suche shows genre tiles; typing "ab" shows grouped results after ~300 ms; the URL becomes `#/search?q=ab` without extra history entries; tapping a song plays it with its album; open an artist from the results, go back → same results, no flash of genre tiles; focusing the field on an iPhone does not zoom.

```bash
git add src
git commit -m "feat(search): live search page with genre tiles and tab" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01MrxP7J429zWcBd7BbBZ7TX"
```

---

### Task 14: Genre page

**Files:**
- Create: `src/routes/Genre.svelte`
- Modify: `src/App.svelte`

**Interfaces:**
- Consumes: `DetailResource` (Task 10), `library.getGenreAlbums`, `GenreNotFoundError` (Tasks 2/4), `AlbumGrid` (Task 9), `sortAlbums` (`./albums-grid`).

Invoke `modern-web-guidance:modern-web-guidance` before writing the markup/CSS.

- [ ] **Step 1: Implement the page**

Create `src/routes/Genre.svelte`:

```svelte
<script lang="ts">
  import { untrack } from 'svelte';
  import { ChevronLeft } from '@lucide/svelte';
  import { getServices } from '../app/context';
  import { m } from '../lib/i18n';
  import type { GenreId } from '../lib/library/ids';
  import { GenreNotFoundError } from '../lib/library/repository';
  import { hrefFor } from '../lib/router/router.svelte';
  import IconButton from '../ui/IconButton.svelte';
  import AlbumGrid from './AlbumGrid.svelte';
  import { sortAlbums } from './albums-grid';
  import { DetailResource } from './detail-resource.svelte';

  let { id }: { id: GenreId } = $props();

  const { library, connection, router } = getServices();

  const detail = new DetailResource(() => library.getGenreAlbums(id));
  const albums = $derived(detail.value ? sortAlbums(detail.value.albums, 'title') : []);

  $effect(() => {
    if (connection.status === 'connected') untrack(() => detail.clearError());
  });

  $effect(() => {
    if (connection.status === 'connected' && detail.needsLoad) void detail.load();
  });

  function back() {
    if (history.length > 1) history.back();
    else router.navigate({ name: 'search', query: '' });
  }
</script>

<div class="topbar">
  <IconButton label={m.back()} onclick={back}><ChevronLeft /></IconButton>
</div>

{#if detail.error instanceof GenreNotFoundError}
  <div class="message">
    <p>{m.genre_not_found()}</p>
    <a class="button" href={hrefFor({ name: 'search', query: '' })}>{m.genre_back_to_search()}</a>
  </div>
{:else if detail.error}
  <div class="message">
    <p>{m.genre_load_error()}</p>
    <button type="button" class="button primary" onclick={() => void detail.load()}>
      {m.retry()}
    </button>
  </div>
{:else if detail.loading && !detail.value}
  <p class="message">{m.loading()}</p>
{:else if detail.value}
  <h1>{detail.value.genre.name}</h1>
  {#if albums.length > 0}
    <AlbumGrid {albums} />
  {:else}
    <p class="message">{m.genre_empty()}</p>
  {/if}
{/if}

<style>
  .topbar {
    margin: calc(var(--space-2) * -1) 0 0 calc(var(--space-3) * -1);
  }
  h1 {
    margin: var(--space-2) 0 var(--space-4);
    font-size: var(--text-xl);
  }
  .message {
    display: grid;
    gap: var(--space-3);
    justify-items: center;
    margin-top: 20vh;
    color: var(--color-text-muted);
    text-align: center;
  }
</style>
```

- [ ] **Step 2: Route in `App.svelte`**

Add `import Genre from './routes/Genre.svelte';` and, after the `search` branch:

```svelte
  {:else if route.name === 'genre'}
    {#key route.id}
      <Genre id={route.id} />
    {/key}
```

- [ ] **Step 3: Verify and commit**

Run: `npx prettier --write src && npx vitest run && npm run check && npm run lint`
Expected: PASS. Dev server: Suche → "Rock" tile shows Abbey Road and Zwei Seiten; the Search tab stays highlighted; back returns to the genre tiles; `#/genre/k%3A999999` shows the not-found message.

```bash
git add src
git commit -m "feat(genre): genre page with album grid" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01MrxP7J429zWcBd7BbBZ7TX"
```

---

### Task 15: E2E coverage and final verification

**Files:**
- Create: `tests/e2e/browse.spec.ts`

**Interfaces:**
- Consumes: everything above, against the **sample** Kodi (see Task 8 about switching profiles).

- [ ] **Step 1: Write the E2E tests**

Create `tests/e2e/browse.spec.ts`:

```ts
import { expect, test } from '@playwright/test';
import { rpc } from '../../scripts/kodi-rpc.mjs';

test.afterEach(async () => {
  const players = (await rpc('Player.GetActivePlayers')) as { playerid: number }[];
  for (const player of players) await rpc('Player.Stop', { playerid: player.playerid });
});

test('search finds a sampler song and plays it in its album', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', { name: 'Suche', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Genres' })).toBeVisible();

  await page.getByRole('searchbox').fill('fern');
  await expect(page).toHaveURL(/#\/search\?q=fern$/);
  const song = page.getByRole('main').getByRole('button', { name: /Fernando/ });
  await song.click();

  const mini = page.getByRole('region', { name: 'Läuft gerade' });
  await expect(mini).toContainText('Fernando');

  // Album context: "Next" continues with the following Kuschelrock track.
  await mini.getByRole('button', { name: /Fernando/ }).click();
  const sheet = page.getByRole('dialog', { name: 'Läuft gerade' });
  await sheet.getByRole('button', { name: 'Nächster Titel' }).click();
  await expect(sheet.getByRole('heading', { name: 'Wind of Change' })).toBeVisible();
});

test('artist page separates own albums from songs on samplers', async ({ page }) => {
  await page.goto('/#/artists');
  await page.getByRole('link', { name: /^abba$/i }).click();
  await expect(page.getByRole('heading', { level: 1, name: /^abba$/i })).toBeVisible();

  await expect(page.getByRole('heading', { name: 'Alben' })).toBeVisible();
  await expect(page.getByRole('link', { name: /Arrival/ })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Enthalten auf' })).toBeVisible();
  await expect(page.getByRole('main').getByRole('button', { name: /Fernando/ })).toBeVisible();
});

test('genre tile opens the albums of that genre', async ({ page }) => {
  await page.goto('/#/search');
  await page.getByRole('link', { name: 'Liedermacher', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Liedermacher' })).toBeVisible();
  await expect(page.getByRole('link', { name: /Über den Wolken/ })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Suche', exact: true })).toHaveAttribute(
    'aria-current',
    'page',
  );
});

test('the four tabs fit an iPhone SE without horizontal overflow', async ({ page }) => {
  await page.goto('/#/search?q=ab');
  await expect(page.getByRole('heading', { name: 'Interpreten' })).toBeVisible();
  const width = page.viewportSize()!.width;
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
    width,
  );
});
```

- [ ] **Step 2: Run the E2E suite**

Run: `mise run test:e2e:docker`
Expected: all tests pass on `iphone` (iPhone SE) and `ipad`. If the ABBA link matches two entries, Kodi did not merge "ABBA"/"Abba": check `tests/fixtures/kodi/artists.json` and target the entry that `artist-abba.json` was recorded from.

- [ ] **Step 3: Full verification**

Run: `npx prettier --write tests/e2e && npm test && npm run check && npm run lint && npm run build`
Expected: all green, build succeeds.

- [ ] **Step 4: Commit**

```bash
git add tests/e2e/browse.spec.ts
git commit -m "test(e2e): search, artist page and genre browsing" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01MrxP7J429zWcBd7BbBZ7TX"
```

- [ ] **Step 5: Hand back the Kodi profile**

If the user's personal Kodi was running before Task 8, restore it: `mise run kodi:down && mise run kodi:up personal`.
