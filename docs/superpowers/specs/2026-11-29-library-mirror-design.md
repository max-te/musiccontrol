# MusicControl — Library Mirror & Fuzzy Search Design (Sub-project 4)

Date: 2026-11-29
Status: Approved in brainstorming, pending spec review
Builds on: [Foundation design](2026-11-28-foundation-design.md), [Browsing breadth design](2026-11-29-browsing-breadth-design.md), [Queue design](2026-11-29-queue-design.md)

## 1. Context and goals

Every library page and every search keystroke currently queries Kodi live through `KodiLiveRepository`.
Kodi's `contains` filter is literal: "Hakstok" does not find "Hakštok", "Beatels" finds nothing, and
"abba waterloo" finds nothing because each group matches a single field. Sub-project 5 (normalization)
also needs the whole library on the client to rebuild split compilations.

### Goals

- A per-device **mirror of Kodi's music database metadata** in IndexedDB, kept up to date automatically.
- A `MirrorRepository` that answers **every** `LibraryRepository` call from that mirror.
- **Fuzzy search** with uFuzzy: accent/case folding, one typo per term, words matched across fields and in
  any order.
- No UI rewrites: pages keep talking to `LibraryRepository`; IDs stay `k:<kodiid>`.

### Non-goals

- Normalization of compilations or artist spellings (sub-project 5).
- Browsing while Kodi is disconnected (the offline card stays as today).
- Mirroring audio files or cover images (covers still load from Kodi's image cache).
- Incremental sync; match highlighting; search history; searching genres.
- "ae/oe/ue" ↔ umlaut folding.
- A Web Worker (only if the real-device check shows stutter).

## 2. Decisions from brainstorming

| Topic | Decision |
|---|---|
| Mirror scope | **Everything**: all `LibraryRepository` methods are served from the mirror once it exists. |
| Before the mirror exists | **Live fallback**: `KodiLiveRepository` answers until the first snapshot is ready, then the app switches silently. |
| Catching up with library changes | **Full re-sync with atomic swap** when Kodi's fingerprint changes. No incremental sync. |
| Fuzzy matcher | **uFuzzy** (`@leeoniya/ufuzzy`) with `latinize`, `intraMode: 1`, out-of-order terms; one haystack per result group. |
| Runtime data location | **IndexedDB for persistence, memory for queries** (approach A). Not per-call IndexedDB queries, not a worker. |

## 3. Mirrored data

Records are stored already mapped to the app's types (not raw Kodi JSON), so only the Kodi mappers know
Kodi's format.

| Store | Approx. count | Record |
|---|---|---|
| `songs` | < 20k | `Track` + `artistIds: ArtistId[]`, `albumArtistIds: ArtistId[]`, `genreIds: GenreId[]` |
| `albums` | 1–2k | `AlbumSummary` + `isCompilation`, `artistIds: ArtistId[]` (album artists), `genreIds: GenreId[]` |
| `artists` | a few thousand | `ArtistSummary` |
| `genres` | tens | `GenreSummary` |
| `meta` | 1 | schema version, Kodi fingerprint, `syncedAt`, song count |

Not mirrored: player, queue and party-mode state (stay live); file paths, lyrics, ratings, play counts,
biographies. Expected size: about 300 bytes per song, ~5–6 MB per full download.

## 4. Sync (`MirrorSync`, `src/lib/mirror/`)

### 4.1 What a sync fetches

The same Kodi calls the live repository uses, extended with link fields:

1. `AudioLibrary.GetGenres` (`title`).
2. `AudioLibrary.GetArtists` with `albumartistsonly: false` (as the Artists tab) and `thumbnail`.
3. `AudioLibrary.GetAlbums` with today's album properties plus `genreid`. (`artistid` is already fetched
   and holds the album-artist ids.)
4. `AudioLibrary.GetSongs` in **pages of 2,000** (`limits`), with today's song properties plus `artistid`,
   `albumartistid`, `genreid`.

New `KodiApi` methods return complete Kodi records with these properties; new mappers turn them into
mirror records.

### 4.2 Fingerprint

`AudioLibrary.GetProperties` stamps (last updated, last cleaned, songs/albums/artists modified and last
added; exact names verified against Kodi 21 in the first task) **plus** total song, album and artist counts
from `limits: { start: 0, end: 0 }` calls. The counts guard against a stamp that does not move.

### 4.3 Triggers and rules

- Fingerprint check on **every connect**, after a **scan/clean finishes** (`maintenance.onJobFinished`), and
  from **"Update now"** in Settings (forced: downloads even if the fingerprint is unchanged).
- If the fingerprint matches the stored one, nothing is downloaded.
- **One sync at a time**; triggers during a sync queue a single re-check afterwards.
- **No sync while `maintenance.busy`**; the finished-job trigger covers it.
- After the download the fingerprint is read again. If it changed, the result is discarded and the sync
  retried **once**; if it changes again, the app waits for the next trigger.
- RPC error or disconnect mid-sync: partial data discarded, previous snapshot kept, retried on next connect.

### 4.4 Storage (`MirrorStore`)

- IndexedDB database `musiccontrol-library` with object stores `songs`, `albums`, `artists`, `genres`,
  `meta`. Keyed by id; no secondary indexes (queries run in memory).
- A completed sync replaces all stores in **one readwrite transaction**: readers never see half a library.
- `SCHEMA_VERSION` constant in code. Stored data with another version is ignored (treated as no mirror) and
  replaced by the next sync.
- `navigator.storage.persist()` is requested once (best effort against Safari eviction).

## 5. Repositories

### 5.1 `LibrarySnapshot`

Immutable, built from the stored records once per load or sync: the four arrays plus lookup maps (by id;
songs by album; songs by artist; albums by album artist; albums by genre) and the search haystacks (§6).

### 5.2 `MirrorRepository`

Implements `LibraryRepository` on a snapshot:

| Method | Answer |
|---|---|
| `getAlbums` | all albums, sorted by `compareKeys(sortTitle)` |
| `getAlbum` | album + its songs ordered by disc, track; `AlbumNotFoundError` if missing |
| `getArtists` | all artists, sorted by `sortName` |
| `getArtist` | `ArtistNotFoundError` if missing; `albums` = albums listing the artist as album artist; `tracks` = songs the artist performs, in `artistPlayOrder` |
| `getGenres` | sorted by name |
| `getGenreAlbums` | albums carrying the genre, sorted by title; `GenreNotFoundError` if missing |
| `search` | §6 |

Where today's answers come from Kodi filters (e.g. whether `GetSongs` with an `artistid` filter includes
songs where the artist is only the album artist), the mirror must give the **same set of items**. The
parity check (§9) pins this down; any intended difference is documented in §10.

### 5.3 `FallbackRepository`

The repository `services.ts` hands to the UI.

- Delegates to `MirrorRepository` once a snapshot exists, otherwise to `KodiLiveRepository`.
- Reactive `source: 'live' | 'mirror'`.
- `onSnapshotChanged(listener)` fires when a snapshot arrives (loaded from IndexedDB at startup or committed
  by a sync). `services.ts` then calls `refreshIfLoaded()` on the album/artist/genre lists and reruns the
  current search. Already-open detail pages keep their data until the next visit.
- If the mirror is unavailable (IndexedDB cannot open, quota exceeded, stored data fails to load) it stays
  on live for the session and logs a warning.

### 5.4 Startup

Connection start and the IndexedDB load run in parallel. Until the snapshot is ready, pages are answered
live.

## 6. Search

### 6.1 Haystacks

One array of strings per result group, built per snapshot and passed through `uFuzzy.latinize()`:

| Group | Haystack string |
|---|---|
| Artists | name |
| Albums | title · album artist |
| Songs | title · artist · album |

The title comes first so title matches rank higher. Change from today: an artist's name now also finds
their albums in the Albums group.

### 6.2 Matching and ranking

- uFuzzy with `intraMode: 1` (one insertion, deletion, substitution or transposition per term); the query
  is latinized the same way. Case-insensitive.
- Queries of **up to 3 terms** match out of order; longer queries match in order (bounds permutation cost).
- Ranking: uFuzzy `info` → `sort`, app collation as tie-break. When a group has more matches than uFuzzy's
  `infoThresh` (default 1,000), ranking is skipped and matches are listed in collation order.
- At most `SEARCH_LIMIT` (50) items per group; `total` = number of filter matches, so the "N more — refine
  your search" note is unchanged.
- Minimum query length stays 2 characters.

### 6.3 `SearchStore`

- Interface unchanged. Delay depends on `source`: **no debounce** on the mirror, **300 ms** on live (as today).
- On the mirror, when the new query extends the previous one, only the previous matches are filtered
  (uFuzzy pre-filtered indexes). The mirror search keeps this narrowing state per snapshot.

### 6.4 Performance target

Under 50 ms per keystroke for a 20k-song library on an iPhone.

## 7. UI

### 7.1 Settings: "Library on this device"

| State | Text |
|---|---|
| Ready | "19,234 songs · updated today 10:42" |
| Syncing | "Updating… 8,000 of 19,234 songs" (song-page progress) |
| Unavailable | "Not available on this device — searching via Kodi" |
| Last sync failed | "Last update failed" + short reason (previous snapshot stays in use) |

An **"Update now"** button forces a sync; disabled while a sync or a scan/clean runs.

### 7.2 Search page

While the first mirror is being built, one quiet line under the field: "Preparing library — typo-tolerant
search will be available in a moment." It disappears when the mirror takes over. No toasts or banners
for background syncs.

### 7.3 State

`MirrorSync` exposes reactive state: `status: 'idle' | 'checking' | 'syncing' | 'failed'`, `progress`
(`{ done, total }` songs), `lastSyncedAt`, `songCount`, `error`, plus `available` (false when IndexedDB is
unusable). All texts via paraglide (de, en).

## 8. Error handling

| Failure | Behaviour |
|---|---|
| IndexedDB cannot open / quota exceeded on write | mirror unavailable for this session; live fallback; warning logged |
| Stored schema version differs | stored data ignored; full sync; live meanwhile |
| Stored data fails to load (corrupt, inconsistent) | as schema mismatch |
| RPC error / disconnect mid-sync | partial data discarded; old snapshot kept; retried on next connect; Settings shows failure |
| Fingerprint changed during download | discard, retry once; then wait for next trigger |

## 9. Testing

**Unit (Vitest)**; `fake-indexeddb` as a new dev dependency (jsdom has no IndexedDB):

- `MirrorStore`: round trip; single-transaction replace; schema mismatch; open and write failures.
- `MirrorSync` with a fake `KodiApi`: song paging and progress; unchanged fingerprint → no download;
  fingerprint change mid-download → discard + one retry; RPC error/disconnect keeps old snapshot; trigger
  coalescing; waits while maintenance busy; forced sync.
- `MirrorRepository` on a hand-built snapshot: every method, not-found errors, sort orders, album-artist vs
  song-artist, genre albums.
- Search: typo ("Beatels"), accent ("Hakstok"), cross-field/out-of-order ("waterloo abba"), 4-term
  in-order, 50 cap with total, narrowing reuse; timing guardrail on a generated 20k-song snapshot
  (generous threshold).
- `FallbackRepository`: live before snapshot; switch + `onSnapshotChanged`; stays live when unavailable.
- `SearchStore`: no debounce on mirror, 300 ms on live.

**Parity check** against the dockerized sample Kodi (runs only when pointed at it, alongside the E2E docker
setup): sync a mirror, then compare mirror vs live for every album, artist and genre (ids as sets where
Kodi's order is not meaningful).

**E2E** (Playwright WebKit, docker):

- After the first sync, a typo search finds the right song.
- After a reload, albums are listed without an `AudioLibrary.GetAlbums` request.
- Settings shows the song count; "Update now" completes.

**Manual:**

- Personal `~/Music` profile: first-sync duration, keystroke feel.
- Add to the pending Task 24 Pi check: first sync of the parents' large library over Wi-Fi from an iPhone.

## 10. To verify on real Kodi during implementation

- Exact `AudioLibrary.GetProperties` property names in Kodi 21 and whether they move on scan, clean and
  retag.
- `GetSongs` with `limits` paging is stable (no duplicates/gaps) with a fixed sort.
- `artistid` filter semantics for `GetSongs` and `GetAlbums` (song artist vs album artist), to match in the
  mirror.
- Duration of a full sync on the sample library and on `~/Music`.
