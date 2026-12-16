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
- Matching non-Latin scripts (uFuzzy treats them as separators).
- A Web Worker (only if the real-device check shows stutter).

## 2. Decisions from brainstorming

| Topic | Decision |
|---|---|
| Mirror scope | **Everything**: all `LibraryRepository` methods are served from the mirror once it exists. |
| Before the mirror exists | **Live fallback**: `KodiLiveRepository` answers until the first snapshot is ready, then the app switches silently. |
| Catching up with library changes | **Full re-sync with atomic swap** when Kodi's fingerprint changes. No incremental sync. |
| Fuzzy matcher | **uFuzzy** (`@leeoniya/ufuzzy`) with accent folding, `intraMode: 1`, out-of-order terms; one haystack per result group. |
| Runtime data location | **IndexedDB for persistence, memory for queries** (approach A). Not per-call IndexedDB queries, not a worker. |

## 3. Mirrored data

Records are stored already mapped to the app's types (not raw Kodi JSON), so only the Kodi mappers know
Kodi's format.

| Store | Approx. count | Record |
|---|---|---|
| `songs` | < 20k | `Track` + `artistIds: ArtistId[]` (song artists), `genreIds: GenreId[]` |
| `albums` | 1–2k | `AlbumSummary` + `isCompilation`, `artistIds: ArtistId[]` (album artists), `genreIds: GenreId[]` (derived from its songs, see §10) |
| `artists` | a few thousand | `ArtistSummary` |
| `genres` | tens | `GenreSummary` |
| `meta` | 1 | schema version, Kodi fingerprint, `syncedAt`, song count |

Not mirrored: player, queue and party-mode state (stay live); lyrics, ratings, play counts, biographies.
Expected size: about 300 bytes per song, ~5–6 MB per full download.

**Deviation – file paths:** songs also keep `file` (schema version 2), so playlists can find their songs;
see the [mirror lookup design](2026-12-16-mirror-playlist-lookup-design.md). A path adds about a hundred
bytes per song.

## 4. Sync (`MirrorSync`, `src/lib/mirror/`)

### 4.1 What a sync fetches

The same Kodi calls the live repository uses, extended with link fields:

1. `AudioLibrary.GetGenres` (`title`).
2. `AudioLibrary.GetArtists` with `albumartistsonly: false` (as the Artists tab) and `thumbnail`.
3. `AudioLibrary.GetAlbums` with today's album properties (`artistid` holds the album-artist ids). Kodi
   has no album `genreid` property; an album's genres are the union of its songs' genres.
4. `AudioLibrary.GetSongs` in **pages of 2,000** (`limits`, `sort: { method: 'none' }` = id order), with
   today's song properties plus `artistid`, `genreid`. A song's album artists are its album's artists, so
   `albumartistid` is not fetched. The download fails if song ids repeat or their count differs from
   Kodi's total.

New `KodiApi` methods return complete Kodi records with these properties; new mappers turn them into
mirror records.

### 4.2 Fingerprint

`AudioLibrary.GetProperties` stamps `librarylastupdated`, `librarylastcleaned`, `artistlinksupdated`,
`songslastadded`, `albumslastadded`, `artistslastadded`, `genreslastadded`,
`albumsmodified`, `artistsmodified` (verified on Kodi 21; `songsmodified` is left out because playback moves it) **plus** total song, album and artist counts from
`limits: { start: 0, end: 1 }` calls (`end: 0` means "no limit" to Kodi). The counts guard against a stamp that does not move.

### 4.3 Triggers and rules

- Fingerprint check on **every connect**, after a **scan/clean finishes** (`maintenance.onJobFinished`), and
  from **"Reload from Kodi"** in Settings (forced: downloads even if the fingerprint is unchanged).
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
  The addon is served over plain HTTP, which is not a secure context, so `persist()` is unavailable on the
  real deployment. Safari may then evict the library copy after 7 days without use unless the app is opened
  from the Home Screen. The only cost is a re-download.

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
| `getArtist` | `ArtistNotFoundError` if missing; `albums` = albums listing the artist as album artist; `tracks` = songs where the artist is a song artist **or** an album artist of the song's album (Kodi's `artistid` song filter, verified), in `artistPlayOrder` |
| `getGenres` | sorted by name |
| `getGenreAlbums` | albums carrying the genre, sorted by title; `GenreNotFoundError` if missing |
| `search` | §6 |

Where today's answers come from Kodi filters, the mirror must give the **same set of items**. The parity
check (§9) guards this; any intended difference is documented in §10.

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

Connection start and the IndexedDB load run in parallel. Library calls wait for the IndexedDB load, but
at most **1.5 s** (guards against iOS IndexedDB hangs); this avoids loading the first page live and then
again from the mirror. Without a stored mirror, pages are answered live until the first sync completes.

## 6. Search

### 6.1 Haystacks

One array of strings per result group, built lazily on the first search of a snapshot and folded with
`foldText` (lower case, ß→ss, æ→ae, œ→oe, ø→o, ł→l, đ→d, then NFD with combining marks removed; shared
with `sortKey`). `uFuzzy.latinize()` is not used: it leaves ß, æ and ø alone. Each haystack is in
collation order, so unranked matches come out alphabetical.

| Group | Haystack string |
|---|---|
| Artists | name |
| Albums | title |
| Songs | title |

Each group matches its own entity's name only, like the live search. *Revised 2026-11-29 after first
use:* the original design also matched albums by album artist and songs by artist and album. The search
page already lists Artists first, so matching albums and songs by artist name did not help.

### 6.2 Matching and ranking

- uFuzzy with `intraMode: 1`: for terms of **4+ characters**, one insertion, deletion, substitution or
  transposition, not at the first character (`intraSlice: [1, Infinity]`). Shorter terms match exactly
  (as substrings). The query is folded the same way as the haystacks.
- All terms must match, **in any order** (`uf.search(…, outOfOrder = 3)`). Queries of up to 3 terms are
  ranked; with more terms uFuzzy only filters, and matches are listed in collation order.
- Ranking: uFuzzy `info` → `sort`, `compareKeys` as tie-break. When a group has more matches than uFuzzy's
  `infoThresh` (default 1,000), ranking is skipped and matches are listed in collation order.
- At most `SEARCH_LIMIT` (50) items per group; `total` = number of filter matches, so the "N more — refine
  your search" note is unchanged.
- Minimum query length stays 2 characters.

### 6.3 `SearchStore`

- Interface unchanged. Delay depends on `source`: **no debounce** on the mirror, **300 ms** on live (as today).
- No prefix narrowing (re-filtering only the previous matches): a full search of a generated 20k-song
  haystack takes about 3 ms on the dev machine, and with typo tolerance a longer term is not guaranteed
  to match a subset of a shorter one.

### 6.4 Performance target

Under 50 ms per keystroke for a 20k-song library on an iPhone.

## 7. UI

### 7.1 Settings: "Library on this device"

| State | Text |
|---|---|
| Ready | "19,234 songs · as of 29 Nov 2026, 10:42" (locale number and date/time formats) |
| Syncing | "Loading … 8,000 of 19,234 songs" (song-page progress) |
| Never synced | "Not stored on this device yet." |
| Unavailable | "Not available on this device — searching via Kodi" |
| Last sync failed | "Last update failed" + short reason (previous snapshot stays in use) |

A **"Reload from Kodi"** button ("Von Kodi neu laden") forces a sync; disabled while a sync or a
scan/clean runs, while disconnected, and when the mirror is unavailable. (Not "Update now": the scan
button is already called "Bibliothek aktualisieren".)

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
| IndexedDB cannot open | mirror unavailable for this session; live fallback; warning logged |
| Quota exceeded / write fails | no further syncs this session; a snapshot already in use stays and answers as of its last sync until the app is reopened (else live); Settings shows failure |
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
- Search: typo ("Beatels"), accent ("Hakstok", "strasse"), cross-field/out-of-order ("waterloo abba"),
  no typos in short terms, 4-term unranked, 50 cap with total; timing guardrail on a generated 20k-song
  snapshot (generous threshold).
- `FallbackRepository`: live before snapshot; switch + `onSnapshotChanged`; stays live when unavailable.
- `SearchStore`: no debounce on mirror, 300 ms on live.

**Parity check** against the dockerized sample Kodi (runs only when pointed at it, alongside the E2E docker
setup): sync a mirror, then compare mirror vs live for every album, artist and genre (ids as sets where
Kodi's order is not meaningful).

**E2E** (Playwright WebKit, docker):

- After the first sync, a typo search finds the right song.
- After a reload, albums are listed without an `AudioLibrary.GetAlbums` request.
- Settings shows the song count; "Reload from Kodi" completes.

**Manual:**

- Personal `~/Music` profile: first-sync duration, keystroke feel.
- Add to the pending Task 24 Pi check: first sync of the parents' large library over Wi-Fi from an iPhone.

## 10. Kodi behaviour (verified on the sample library, Kodi 21, 2026-11-29)

- `AudioLibrary.GetProperties` returns the stamps in §4.2 (and `songsmodified`) as `"YYYY-MM-DD HH:MM:SS"` strings
  (`artistlinksupdated` may be `""`).
- Playing a song to the end moves only `songsmodified` (play count, last played). Changing a file and
  rescanning moves `librarylastupdated`, `albumsmodified` and `artistsmodified` (and `songsmodified`).
  A rescan without changes moves nothing.
- `limits: { start: 0, end: 1 }` returns `limits.total`; `end: 0` returns everything.
- `GetSongs` paging with `sort: { method: 'none' }` is in song-id order without gaps or duplicates.
- `GetAlbums` rejects `genreid` as a property. `GetAlbums` with a `genreid` filter returns exactly the
  albums with at least one song of that genre.
- `GetSongs` with an `artistid` filter returns songs where the artist is a song artist **or** an album
  artist (e.g. "Various Artists" → all sampler songs). `GetAlbums` with an `artistid` filter returns albums
  where the artist is album artist or performs a song; `getArtist` keeps only the album-artist ones (as
  `mapArtistDetail` does today).
- `albumartistid` on songs can contain duplicates (`[2, 2]`); not used.
- `GetArtists` (`albumartistsonly: false`) on the sample library includes "Various Artists".

Measured 2026-11-29 (dockerized Kodi, Chromium on the dev machine):

- `~/Music` (241 songs): first sync including page load 0.85 s; typed queries ("dwelling", "dweling",
  "final fantasy", "fantsy final", "mega ran") answer in 7–15 ms; reload to album grid 0.15 s.
- Generated 20k-song haystack (unit test): 1–2 ms per query.

Still to measure on the parents' Pi and an iPhone (Task 24 checklist): first-sync duration and any RPC
timeouts (8 s client timeout per call, 2,000-song pages), first-keystroke latency after a new snapshot
(lazy haystack build), later keystrokes under 50 ms, reload showing albums immediately, and Home Screen
vs Safari tab for storage eviction.
