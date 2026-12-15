# Home Shelves Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Four album shelves (Recently played, Recently added, Most played, Random albums) on the Library
page, icon tiles for the sections, "See all" pages for the three history shelves, and Party mix moved from
the Albums page into the Random albums header.

**Architecture:** Four new `KodiApi` queries feed a pure `loadShelf()` function that applies limits and
filters and maps to `AlbumSummary`. `createServices` holds one `CachedList` per shelf (12 albums) and per
"See all" page (50 albums). The Library page and the new `ShelfPage` route refresh their lists when shown
and when the playing track changes; a finished library scan refreshes lists that were loaded. No list passes
through `FallbackRepository` or the mirror.

**Tech Stack:** Svelte 5 (runes), TypeScript, Vite+ (`vp`), Vitest via `vite-plus/test`, Testing Library,
Playwright (WebKit), Paraglide messages, Lucide icons.

**Spec:** `docs/superpowers/specs/2026-12-15-home-shelves-design.md`

## Global Constraints

- Shelf length 12 albums; "See all" length 50 albums. Both are passed to Kodi as `limits: { start: 0, end: n }`.
- Shelf order on the Library page: Recently played, Recently added, Most played, Random albums.
- Routes: `#/library/played`, `#/library/added`, `#/library/top`. Any other `#/library/<x>` opens the Library page.
- Random albums has no "See all" page and no route.
- The shelves query Kodi live. They never read from the mirror or `FallbackRepository`.
- Party mix: removed from the Albums page header, added to the Random albums header, unchanged in the idle bar.
  The new button is disabled unless `connection.status === 'connected'`.
- Messages exist in both `messages/en.json` and `messages/de.json`. Component and e2e tests run in German.
- Run `vp check` and `vp test` before each commit (AGENTS.md). Commit messages follow
  `<type>(<scope>): <subject>`, subject at most 50 characters.

## Review Focus

1. **Player resyncs reassign `player.item` without a track change** (pause, seek, HTTP polling). The
   "played" shelves must reload only when `player.item?.trackId` changes, or every resync fires two
   requests. Tests in Tasks 4 and 5.
2. **The page opens while the connection is still `connecting`.** No shelf request may go out until the
   status is `connected`, and the shelves must load once it is. Test in Task 5.
3. **Random albums fails but the library has albums.** The header with Party mix stays; the history shelves
   hide on failure. Test in Task 3.
4. **A shelf list fails after it had loaded once** (Kodi drops mid-session, `CachedList` keeps old `items`
   and sets `error`). The shelf keeps showing the old albums rather than vanishing. Test in Task 3.
5. **`#/library/random` and `#/library/` with a trailing slash.** Both open the Library page, not a broken
   "See all" page. Test in Task 4.

---

### Task 1: Kodi shelf queries

**Files:**
- Modify: `src/lib/kodi/api/types.ts` (`KodiAlbum`)
- Modify: `src/lib/kodi/api/api.ts`
- Test: `tests/unit/kodi/api/api.test.ts`

**Interfaces:**
- Produces on `KodiApi`, each returning `Promise<KodiAlbum[]>` (`[]` when Kodi omits `albums`):
  - `getRecentlyPlayedAlbums(limit: number)`: `AudioLibrary.GetRecentlyPlayedAlbums`, properties `[...ALBUM_PROPERTIES, 'lastplayed']`
  - `getRecentlyAddedAlbums(limit: number)`: `AudioLibrary.GetRecentlyAddedAlbums`, properties `ALBUM_PROPERTIES`
  - `getMostPlayedAlbums(limit: number)`: `AudioLibrary.GetAlbums`, properties `[...ALBUM_PROPERTIES, 'playcount']`, `sort: { method: 'playcount', order: 'descending' }`
  - `getRandomAlbums(limit: number)`: `AudioLibrary.GetAlbums`, properties `ALBUM_PROPERTIES`, `sort: { method: 'random' }`
  - All four pass `limits: { start: 0, end: limit }`.
- `KodiAlbum` gains `playcount?: number` and `lastplayed?: string` (each documented "only present when requested").

- [ ] **Step 1: Write the failing tests** in a new `describe('KodiApi shelves')`, one `it` per method, in the
  style of the existing `getAlbums` response test: respond with `{ albums: [album] }`, assert the result is
  `[album]`, and assert `rpc.calls[0]` equals `{ method, params }` with the exact params above for `limit` 12.
  Add one test that `getRandomAlbums(12)` returns `[]` when Kodi answers `{}`.
- [ ] **Step 2: Run** `vp test run tests/unit/kodi/api/api.test.ts`. Expected: FAIL, the methods do not exist.
- [ ] **Step 3: Implement** the four methods next to `getAlbumsByGenre` and extend `KodiAlbum`.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit** `feat(kodi): add album shelf queries`.

### Task 2: Shelf loading and services

**Files:**
- Create: `src/lib/library/shelves.ts`
- Modify: `src/app/services.ts`
- Test: `tests/unit/library/shelves.test.ts`

**Interfaces:**
- Consumes: the four `KodiApi` methods from Task 1; `mapAlbumSummary` from `src/lib/library/mappers.ts`.
- Produces in `shelves.ts`:
  - `export const HISTORY_SHELVES = ['played', 'added', 'top'] as const;`
  - `export type HistoryShelf = (typeof HISTORY_SHELVES)[number];`
  - `export type Shelf = HistoryShelf | 'random';`
  - `export const SHELF_LIMIT = 12; export const SEE_ALL_LIMIT = 50;`
  - `export type ShelfApi = Pick<KodiApi, 'getRecentlyPlayedAlbums' | 'getRecentlyAddedAlbums' | 'getMostPlayedAlbums' | 'getRandomAlbums'>;`
  - `export function loadShelf(api: ShelfApi, shelf: Shelf, limit: number): Promise<AlbumSummary[]>`
  - `export function isHistoryShelf(value: string): value is HistoryShelf`
- Produces on `Services`:
  - `shelves: Record<Shelf, CachedList<AlbumSummary>>` (each loads `loadShelf(api, shelf, SHELF_LIMIT)`)
  - `shelfPages: Record<HistoryShelf, CachedList<AlbumSummary>>` (each loads `loadShelf(api, shelf, SEE_ALL_LIMIT)`)

- [ ] **Step 1: Write the failing tests** in `shelves.test.ts` against a stub `ShelfApi` built from `vi.fn`:
  - `loadShelf(api, 'played', 12)` calls `getRecentlyPlayedAlbums(12)` and drops an album with `lastplayed: ''`.
  - `loadShelf(api, 'top', 50)` calls `getMostPlayedAlbums(50)` and drops an album with `playcount: 0`, keeping order.
  - `loadShelf(api, 'added', 12)` and `loadShelf(api, 'random', 12)` call their method and drop nothing.
  - Each result is `mapAlbumSummary` of the kept albums (compare with `toEqual`).
  - `isHistoryShelf('top')` is true; `isHistoryShelf('random')` and `isHistoryShelf('')` are false.
- [ ] **Step 2: Run** `vp test run tests/unit/library/shelves.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement** `shelves.ts`. Filtering is "keep albums whose `lastplayed` is non-empty" and
  "keep albums whose `playcount` is greater than 0".
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Wire services.** In `createServices`, build both records from `HISTORY_SHELVES` (plus
  `'random'` for `shelves`). In the existing `maintenance.onJobFinished` callback, call `refreshIfLoaded()`
  on every list in both records, outside the `library.source === 'live'` branch, because these lists never
  come from the mirror. Add both records to the `Services` type and the returned object.
- [ ] **Step 6: Run** `vp check` and `vp test`. Expected: both pass.
- [ ] **Step 7: Commit** `feat(library): load album shelves from Kodi`.

### Task 3: AlbumShelf component

**Files:**
- Create: `src/routes/AlbumShelf.svelte`
- Modify: `messages/en.json`, `messages/de.json`
- Modify: `tests/helpers/stub-services.ts` (add `artwork: () => undefined`)
- Test: `tests/component/AlbumShelf.test.ts`

**Interfaces:**
- Consumes: `getServices().artwork`, `AlbumTile`, `placeholderFor`, `hrefFor`.
- Produces: `AlbumShelf` with props
  `{ title: string; list: Pick<CachedList<AlbumSummary>, 'items' | 'error'>; seeAllHref?: string; keepHeader?: boolean; actions?: Snippet }`.
  Renders a `<section>` labelled by an `<h2>` with `title`; a "See all" link (`m.shelf_see_all()`) when
  `seeAllHref` is set; `actions` after the title; and a horizontally scrolling `<ul>` of `AlbumTile`s.
- Messages: `shelf_played` (Recently played / Zuletzt gespielt), `shelf_added` (Recently added / Neu
  hinzugefügt), `shelf_top` (Most played / Meistgespielt), `shelf_random` (Random albums / Zufällige Alben),
  `shelf_see_all` (See all / Alle anzeigen), `shelves_load_error` (Some lists could not be loaded. /
  Einige Listen konnten nicht geladen werden.), `shelf_empty` (No albums yet. / Noch keine Alben.).

Visibility rules (spec §4.5), with `items` and `error` from the list:

| `items` | `error` | Renders |
|---|---|---|
| `null` | `null` | Header and 4 placeholder tiles (`aria-hidden`, fixed tile size) |
| non-empty | any | Header and tiles (old albums stay after a later failure) |
| `[]` | `null` | Nothing |
| `null` | set | Header only if `keepHeader`, else nothing |

- [ ] **Step 1: Write the failing tests** with `stubServices()` and `renderWithServices`, one per table row,
  plus: the "See all" link has `href` equal to `seeAllHref`; a tile links to `#/album/<id>`; an `actions`
  snippet renders inside the header (use `createRawSnippet`).
- [ ] **Step 2: Run** `vp test run tests/component/AlbumShelf.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `AlbumShelf.svelte` and the messages. Tile width about 120 px via a wrapper; the
  row uses `overflow-x: auto`, `scroll-snap-type: x proximity` is optional, scrollbar hidden.
- [ ] **Step 4: Run** the same command, then `vp check`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(library): add album shelf component`.

### Task 4: "See all" route and page

**Files:**
- Modify: `src/lib/router/router.svelte.ts`
- Create: `src/routes/ShelfPage.svelte`
- Modify: `src/App.svelte` (route case; add `'shelf'` to `libraryRoutes`)
- Create: `tests/helpers/stub-player.svelte.ts` (`class StubPlayer { item = $state<NowPlaying | null>(null); }`)
- Modify: `tests/helpers/stub-services.ts` (add `shelfPages`; replace `player: { item: null }` with `new StubPlayer()`)
- Test: `tests/unit/router/router.test.ts`, `tests/component/ShelfPage.test.ts`

**Interfaces:**
- Consumes: `HistoryShelf`, `isHistoryShelf` (Task 2); `services.shelfPages`; `AlbumGrid`; `LibrarySectionTitle`.
- Produces: `Route` member `{ name: 'shelf'; shelf: HistoryShelf }`; `hrefFor` returns `#/library/${shelf}`;
  `ShelfPage` with props `{ shelf: HistoryShelf }`.
- Refresh rule, shared with Task 5: refresh the list when `connection.status` is `connected` (so also on
  first show), and for `played` and `top` again whenever `player.item?.trackId` differs from the value seen
  on the previous run. A new `player.item` object with the same `trackId` triggers nothing.

- [ ] **Step 1: Write the failing router tests:** `#/library/played`, `#/library/added`, `#/library/top`
  round-trip through `parseHash` and `hrefFor`; `#/library/foo`, `#/library/random` and `#/library/` parse
  to `{ name: 'library' }` (Review Focus 5).
- [ ] **Step 2: Write the failing `ShelfPage` tests:** the `<h1>` is the shelf title (`shelf_played` etc.);
  albums render through the grid; `items: []` shows `m.shelf_empty()`; `error` with `items: null` shows
  `m.shelves_load_error()` with a retry button (`m.retry()`) that calls `refresh`; the list's `refresh` runs
  once when connected. Review Focus 1: for `played`, a new `player.item` with the same `trackId` triggers no
  further `refresh`, a different `trackId` triggers one; for `added`, a different `trackId` triggers none.
- [ ] **Step 3: Run** `vp test run tests/unit/router tests/component/ShelfPage.test.ts`. Expected: FAIL.
- [ ] **Step 4: Implement** the route in `parseHash` (inside the `rest.length === 0` branch, `name === 'library'`
  with `isHistoryShelf(decoded)`), `hrefFor`, `ShelfPage.svelte` (refresh rule above), and the `App.svelte` case wrapped in `{#key route.shelf}`.
- [ ] **Step 5: Run** `vp check` and `vp test`. Expected: PASS.
- [ ] **Step 6: Commit** `feat(library): add see-all pages for shelves`.

### Task 5: Library page with tiles, shelves and Party mix

**Files:**
- Modify: `src/routes/Library.svelte`
- Modify: `src/routes/Albums.svelte` (remove the Party mix button and imports it alone used)
- Modify: `tests/helpers/stub-services.ts` (add `shelves`, `queueService.startPartyMode`)
- Test: `tests/component/Library.test.ts`

**Interfaces:**
- Consumes: `services.shelves`, `services.connection`, `services.player`, `services.queueService.startPartyMode`,
  `AlbumShelf` (Task 3), `hrefFor({ name: 'shelf', shelf })` (Task 4), the refresh rule of Task 4.

Behaviour:
- Icon tiles: one `<nav>` with three links (`m.nav_albums()`, `m.nav_artists()`, `m.nav_playlists()`), icons
  `Disc3`, `MicVocal`, `ListMusic` in `--color-accent`, equal width, about 76 px high.
- Shelves in the order of the Global Constraints. History shelves get `seeAllHref`; Random albums gets
  `keepHeader` and an `actions` snippet with the Party mix button (`Dices` icon, `m.party_start()`,
  `withErrorToast(() => queueService.startPartyMode(), m.toast_playback_failed())`, disabled unless connected).
- `shelves_load_error` appears below the tiles when any of the four lists has `error` and no `items`.
- Refresh: the rule of Task 4, applied to all four lists; the `trackId` part applies to `played` and `top` only.

- [ ] **Step 1: Rewrite `Library.test.ts`** to render through `renderWithServices` with stubbed lists:
  - The three tiles link to `#/albums`, `#/artists`, `#/playlists`.
  - Shelf headings appear in the order Zuletzt gespielt, Neu hinzugefügt, Meistgespielt, Zufällige Alben.
  - Clicking "Zufallsmix" calls `startPartyMode` once; it is disabled when `connection.status = 'connecting'`.
  - Review Focus 2: with `connection.status = 'connecting'` no list's `refresh` is called; after setting
    `'connected'` and `flushSync()`, each of the four is called once.
  - Review Focus 1: assigning `player.item` a new object with the same `trackId` triggers no further
    `refresh`; a different `trackId` refreshes `played` and `top` only.
  - The error line shows when one list has `error` and `items: null`.
- [ ] **Step 2: Run** `vp test run tests/component/Library.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `Library.svelte` and remove the button from `Albums.svelte`.
- [ ] **Step 4: Run** `vp test run tests/component` and `vp check`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(library): show shelves on the library page`.

### Task 6: End-to-end coverage

**Files:**
- Modify: `tests/e2e/browse.spec.ts`, `tests/e2e/queue.spec.ts`

- [ ] **Step 1: Update `browse.spec.ts`.** The existing test "the app opens on the library page…" keeps
  working if the tiles' accessible names are exactly Alben, Interpreten, Playlisten; run it to confirm.
  Add a test: on `/`, the headings "Neu hinzugefügt" and "Zufällige Alben" are visible; clicking the first
  tile in "Neu hinzugefügt" opens an album page; going back, clicking "Alle anzeigen" in that shelf shows the
  `<h1>` "Neu hinzugefügt" and an album grid; the "Zurück" button returns to "Mediathek".
- [ ] **Step 2: Update `queue.spec.ts`.** Add a test modelled on "party mode from the idle bar, then end it"
  that starts party mode from the "Zufallsmix" button inside the "Zufällige Alben" section, then ends it.
  Assert that `#/albums` no longer has a "Zufallsmix" button in `main`.
- [ ] **Step 3: Run** `mise run build && mise run kodi:scan`, then `mise run test:e2e:docker`.
  Expected: all e2e tests pass.
- [ ] **Step 4: Commit** `test(e2e): cover library shelves and party mix`.

### Task 7: Distinct dates in the sample library

**Files:**
- Modify: `tools/sample-library/generate.py`
- Modify: `tests/e2e/browse.spec.ts` (order assertion)

This task has a gate: the spec says Kodi takes `dateadded` from file modification times, which is not yet
verified.

- [ ] **Step 1: Set file times.** After writing each album's tracks, set every file's access and
  modification time with `os.utime` to a fixed base date plus the album's index in `library.yaml` in days, so
  later albums in the YAML are newer.
- [ ] **Step 2: Verify the gate.** Run `mise run sample:generate`, then `mise run kodi:down`, remove the
  sample Kodi database volume (check `docker-compose.yml` for its name), `mise run kodi:up sample`,
  `mise run kodi:scan`. Query `AudioLibrary.GetRecentlyAddedAlbums` with `properties: ['dateadded']`.
  Expected: the `dateadded` values differ. If they are all equal, revert Step 1, skip Step 3, and report
  that Kodi ignores file times in this setup.
- [ ] **Step 3: Assert the order.** In the new browse test, assert that the first tile in "Neu hinzugefügt"
  is the album listed last in `library.yaml`. Run `mise run test:e2e:docker`. Expected: PASS.
- [ ] **Step 4: Commit** `test(sample): give sample albums distinct dates`.
