# MusicControl — Browsing Breadth Design (Sub-project 2)

Date: 2026-11-29
Status: Approved in brainstorming, pending spec review
Builds on: [Foundation design](2026-11-28-foundation-design.md)

## 1. Context and goals

The foundation (sub-project 1) shipped the album grid, album detail, playback and Now Playing. The users
(the developer's parents, see the foundation spec) look for music mostly **by artist** and **by album**,
often remembering a single song they know is "on some sampler". Their library is full of samplers whose
album artist is "Various Artists".

### Goals

- **Artists**: a list of every artist, and an artist page with their own albums plus the songs they
  contribute to other albums ("Appears on").
- **Search** across artists, albums and songs using Kodi's JSON-RPC filters.
- **Genres**: browsable from the search page, each opening an album grid.
- Keep the UI decoupled from Kodi behind `LibraryRepository`, so the library mirror (sub-project 4) can
  replace the live queries without UI changes.

### Non-goals

- Accent-insensitive or fuzzy search (sub-project 4: local mirror). Kodi's `contains` filter does not fold
  diacritics: "Hakstok" does not find "Hakštok". Umlauts typed correctly do match.
- Splitting combined artist strings such as "Mega Ran, Audiomint, pointblanket" (sub-project 5).
- "Play next" / "Add to queue" (sub-project 3).
- Artist biographies, fan art, or other extended artist information.

## 2. Decisions from brainstorming

| Topic | Decision |
|---|---|
| Who is in the artist list | **Every artist with at least one song** (album artists and song artists). The artist page separates "Albums" from "Appears on". Kodi's "Various Artists" entry stays and acts as a natural "Samplers" entry. **Deviation (Kodi 21):** `AudioLibrary.GetArtists` with `albumartistsonly: false` does not list "Various Artists", so there is no "Samplers" entry. Sampler songs stay reachable via search and each performer's "Appears on"; sampler albums stay in the Albums grid. A dedicated "Samplers" entry (e.g. backed by compilation albums) is backlog for a later sub-project. |
| Navigation | **Four tabs: Albums · Artists · Search · Settings.** Genres live on the search page as tiles shown before anything is typed. |
| Tapping a song in search results | **Play it in its album context**: the album is queued and playback starts at that song (identical to tapping it on the album page). |
| Search implementation | **Kodi filters for everything** (thin client). No client-side search for now. |

## 3. Screens

### 3.1 Tab bar

Albums · Artists · Search · Settings. The Albums tab stays active on album pages; the Artists tab stays
active on artist pages; the Search tab stays active on genre pages.

### 3.2 Artists (`#/artists`)

- All artists, sorted alphabetically ignoring leading articles (same rules as the album grid's sort keys).
- The A–Z scrubber from the album grid is reused.
- Each row: artist image (Kodi thumbnail) or the coloured initials placeholder used for covers, and the name.
  Rows are at least 48 px high.

### 3.3 Artist page (`#/artist/<id>`)

- Header: image or placeholder, name, **Play** and **Shuffle** buttons. Both act on all of the artist's songs
  (`ArtistDetail.tracks`), ordered by album sort title, then disc, then track number.
- **Albums**: cover grid (the existing `AlbumTile`) of the albums whose album artists include this artist.
- **Appears on**: a list of *songs* (not albums) the artist performs on other albums. Each row shows a small
  cover, the song title and the album title. Tapping a row plays that song in its album context
  (`PlaybackService` plays the album's track list starting at that track).
- A section with no entries is not rendered. An artist with neither (possible right after a library clean)
  shows the empty state "No songs by this artist".

### 3.4 Search (`#/search` and `#/search?q=<query>`)

- A search field at the top. The query is mirrored into the hash (replace, not push) so that browser back
  from an artist/album/song returns to the same results.
- Queries start at **2 characters** (after trimming) and run **300 ms after the last keystroke**.
- Results in three groups, in this order: **Artists** (artist rows), **Albums** (small cover rows with album
  artist), **Songs** (rows with cover, song title, artist). Empty groups are not rendered.
- Each group shows at most **50** results. If Kodi reports more, the group ends with a note:
  "N more — refine your search".
- Tapping an artist or album opens its page; tapping a song plays it in its album context.
- With fewer than 2 characters the page shows the **genre tiles** (all genres, alphabetical; tile = name on
  a colour derived from the name, like the cover placeholders).
- No results: friendly empty state ("Nothing found for "…"").

### 3.5 Genre page (`#/genre/<id>`)

Genre name as heading, then a cover grid (`AlbumTile`) of all albums in that genre, sorted by title.

### 3.6 Back navigation

Artist, genre and album pages show the existing back arrow. Hash routing keeps browser and iOS swipe-back
working.

## 4. Data layer

### 4.1 IDs (`src/lib/library/ids.ts`)

New branded ids `ArtistId` and `GenreId` in the same `k:<number>` form as `AlbumId`/`TrackId`, with
`kodiArtistId`, `kodiGenreId`, `parseArtistId` and `parseGenreId`. `kodiNumericId` accepts all id kinds.

### 4.2 Types (`src/lib/library/types.ts`)

```ts
type ArtistSummary = { id: ArtistId; name: string; sortName: string; artwork?: ArtworkRef };

type ArtistDetail = {
  artist: ArtistSummary;
  albums: AlbumSummary[];   // albums whose album artists include this artist
  tracks: Track[];          // every song the artist performs (drives Play / Shuffle)
};
// "Appears on" = tracks whose albumId is not in albums (pure helper, unit-tested).

type GenreSummary = { id: GenreId; name: string };

type SearchResults = {
  artists: { items: ArtistSummary[]; total: number };
  albums: { items: AlbumSummary[]; total: number };
  tracks: { items: Track[]; total: number };
};
```

`Track` gains `albumTitle: string` (Kodi already returns `album` for songs).

### 4.3 `LibraryRepository`

```ts
interface LibraryRepository {
  getAlbums(): Promise<AlbumSummary[]>;
  getAlbum(id: AlbumId): Promise<AlbumDetail>;
  getArtists(): Promise<ArtistSummary[]>;
  getArtist(id: ArtistId): Promise<ArtistDetail>;      // throws ArtistNotFoundError
  getGenres(): Promise<GenreSummary[]>;
  getGenreAlbums(id: GenreId): Promise<{ genre: GenreSummary; albums: AlbumSummary[] }>; // throws GenreNotFoundError
  search(query: string): Promise<SearchResults>;
}
```

### 4.4 `KodiLiveRepository` / `KodiApi` (Kodi 21, JSON-RPC v13)

Verified against Kodi 21 with the personal library (all queries 3–60 ms):

| Repository method | Kodi calls |
|---|---|
| `getArtists` | `AudioLibrary.GetArtists` `{ albumartistsonly: false, properties: ['thumbnail'], sort: { method: 'artist', ignorearticle: true } }` Kodi 21 does not return "Various Artists" here (see the deviation note in section 2). |
| `getArtist` | `AudioLibrary.GetArtistDetails` (name/thumbnail; `-32602` invalid params → `ArtistNotFoundError`) in parallel with `AudioLibrary.GetAlbums { filter: { artistid } }` (includes album property `artistid` = album artist ids) and `AudioLibrary.GetSongs { filter: { artistid } }`. `GetAlbums` with an `artistid` filter returns albums where the artist is album artist **or** song artist; the album-artist ids decide which go into `albums`. |
| `getGenres` | `AudioLibrary.GetGenres` sorted by title |
| `getGenreAlbums` | `AudioLibrary.GetGenres` (find name; missing → `GenreNotFoundError`) and `AudioLibrary.GetAlbums { filter: { genreid } }` |
| `search` | Three parallel calls, each `limits: { start: 0, end: 50 }`, `total` from `limits.total`: `GetArtists { albumartistsonly: false, filter: { field: 'artist', operator: 'contains', value } }`, `GetAlbums { filter: { field: 'album', operator: 'contains', value } }`, `GetSongs { filter: { field: 'title', operator: 'contains', value } }` |

Album search deliberately matches the album title only; matching the album artist too would flood the
album group whenever an artist name is typed (the artist itself already appears in the Artists group).

New mappers live in `src/lib/library/mappers.ts`; artist sort names reuse the existing sort-key helpers.

### 4.5 Stores

- **`CachedList<T>`** replaces `AlbumList`: the same semantics (session cache, `ensureLoaded`, `refresh`,
  never rejects, `items`/`error`/`loading`, reload after a library scan/clean finishes) with a loader
  function. Instances: albums, artists, genres. Existing `AlbumList` call sites and tests move over.
- **`SearchStore`**: holds `query`, `results`, `error`, `loading`. Debounces 300 ms, ignores queries under
  2 characters (clears results), tags each request with a sequence number and drops responses that are
  not the latest. On reconnect it re-runs the current query. While disconnected it does not send queries.
- Artist and genre pages load their detail directly per visit (like the album page), with retry after
  reconnect.

### 4.6 Router

New routes: `{ name: 'artists' }`, `{ name: 'artist', id: ArtistId }`, `{ name: 'search', query: string }`,
`{ name: 'genre', id: GenreId }`. Malformed ids fall back to the list route of their kind (`artists` /
`search`) like malformed album ids fall back to `albums`. The router gains a `replace` method for updating
the search query without adding history entries.

## 5. Error handling

- Lists and detail pages: loading state, error state with "Try again", automatic reload after reconnect —
  same as the album grid and album page.
- Unknown artist/genre id (stale bookmark, removed by a library clean): "not found" state with a link back,
  like `AlbumNotFoundError`.
- Search errors replace the results with an inline message, not a toast. While disconnected, the field
  stays usable; the connection banner explains why nothing happens; the query runs on reconnect.
- Play / Shuffle / tapping a song use the existing `withErrorToast` path.

## 6. Internationalisation

All new strings in German and English via paraglide: tab labels, section headings ("Albums", "Appears
on"), search placeholder, "N more — refine your search", empty and not-found states, Play/Shuffle labels
(reused where they already exist).

## 7. Testing

- **Unit**: ids and router (new routes, malformed ids, `replace`), mappers, the Albums/Appears-on split,
  track ordering for Play, `CachedList`, `SearchStore` (debounce, stale-response drop, minimum length,
  reconnect, disconnected), `KodiApi` request shapes, `KodiLiveRepository` with fixtures.
- **Component**: artist row, song row with album title, genre tile, search page states (genres, results,
  truncated, empty, error).
- **Fixtures**: recorded from the sample library via `mise run fixtures:record`. The sample library already
  has ABBA with an own album ("Arrival") and a sampler track ("Fernando" on "Kuschelrock 5"), and several
  genres.
- **E2E** (WebKit iPhone SE + iPad, sample profile): search "fern" → tap "Fernando" → mini player shows it
  and the next track is the following Kuschelrock track; open ABBA → "Appears on" lists "Fernando"; open a
  genre tile → its albums show.
