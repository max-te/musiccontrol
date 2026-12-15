# MusicControl — Home Shelves Design

Date: 2026-12-15
Status: Draft
Builds on: [Library tab design](2026-12-14-library-tab-design.md)

## 1. Context and goals

The app opens on the Library page, which lists Albums, Artists and Playlists. The home screens of YT Music,
Spotify and Apple Music served as the model: they open on rows of covers for recently played, recently added
and most played music. This design adds such rows to the Library page, so getting back to music takes one
tap instead of a trip through the A–Z album grid. A fourth row of random albums offers something to play when
there is nothing to get back to, and it takes over the Party mix button from the Albums page, where the
button felt out of place.

The Library tab design listed "recently played or recently added items" as a non-goal. This design reverses
that.

### Goals

- Four album shelves on the Library page: Recently played, Recently added, Most played, Random albums.
- A "See all" page for each of the first three shelves, with a longer list.
- The section links (Albums, Artists, Playlists) stay reachable without scrolling.
- Party mix moves from the Albums page header to the Random albums shelf.

### Non-goals

- Song lists, such as "top songs". The shelves show albums only.
- Actions on shelf tiles beyond opening the album (no long-press menu, no play button on the tile).
- Shelves while Kodi is unreachable. The offline card replaces the page, as it does today.
- Storing play data in the offline mirror.
- Changes to the idle bar. It keeps its Party mix button.

### Anti-goals

- A slow or broken shelf that blocks browsing. The section links must work even when every shelf fails.
- A "Recently played" shelf that lags behind what was just played.
- A fourth tab. The bar was cut from five tabs to three because it was crowded.

## 2. Approaches

| Approach | Trade-off | Outcome |
|---|---|---|
| A. Shelves on the Library page, section rows below them | No new tab; section rows fall below the fold on a phone | Rejected in favour of A′ |
| A′. Like A, with the section links above the shelves | No new tab, sections stay in reach; the links take height above the first shelf | Chosen by the developer |
| B. A separate Home tab | Matches Spotify and YT Music exactly; brings back a fourth tab | Rejected |
| C. One switcher (Played / Added / Top) and one album grid on the Library page | Bigger covers; only one list visible at a time | Rejected |

For the section links, three icon tiles were chosen over compact list rows (Apple Music's Library) and over
shortcut cards with artwork (Spotify's home). Chips were rejected first, because chips usually filter the
content below them, while these links open other pages.

For the "played" shelves, albums in both was chosen over songs in both and over a mix (recent albums, top
songs). Albums keep the shelves alike and suit the app's album-centred playback.

For Random albums, a new selection on every visit was chosen over a selection that stays until a
shuffle-again button is tapped. Party mix moves off the Albums page and stays in the idle bar, rather than
living only in the shelf or in all three places.

## 3. Findings this design rests on

Checked against the local Docker Kodi 21 (JSON-RPC 13.5.0) on 2026-12-15:

- `AudioLibrary.GetRecentlyPlayedAlbums` and `AudioLibrary.GetRecentlyAddedAlbums` exist and accept
  `properties`, `limits` and `sort`. `AudioLibrary.GetAlbums` accepts `sort: { method: 'playcount',
  order: 'descending' }` and `sort: { method: 'random' }`. Two identical random requests returned
  different albums. Albums return `playcount`, `lastplayed` and `dateadded`.
- The mirror stores no play data, and `LIBRARY_STAMPS` (`src/lib/kodi/api/api.ts`) deliberately ignores
  `songsmodified`, which playback moves. The "played" shelves must therefore query Kodi live.
- An album's `playcount` matched the play count of its most-played song on three sample albums. For
  example, *Zwei Seiten* has `playcount` 1 although one of its five songs has 0. This was inferred, not read
  from Kodi's source. The consequence: one favourite song can lift an album high in "Most played".
- All albums in the sample library share one `dateadded`, because one scan added them. Kodi then returns
  them in id order.
- Party mix is started from the Albums page header (`src/routes/Albums.svelte`) and from the idle bar
  (`src/ui/IdleBar.svelte`). Both call `queueService.startPartyMode()`. The Albums page disables its button
  unless the connection status is `connected`.

## 4. Design

### 4.1 Library page

From top to bottom:

1. The title "Library" (unchanged).
2. Three icon tiles in one row: Albums, Artists, Playlists. Each tile is a link of equal width, about 76 px
   high, with the section's current Lucide icon (`Disc3`, `MicVocal`, `ListMusic`) in the accent colour above
   its label, on `--color-surface-2`. The tiles replace today's three list rows and link to the same routes.
3. Four shelves, in this order: Recently played, Recently added, Most played, Random albums.

A shelf has a header and one horizontally scrolling row of up to 12 album tiles. A tile shows cover, title and
display artist, like `AlbumTile`, at a fixed width of about 120 px. A tap opens the album page. The row
scrolls by touch with native momentum and shows no scrollbar.

The header of the three history shelves holds the title and a "See all" link on the right. The header of
Random albums holds the title and the Party mix button (`Dices` icon, accent pill, label from
`m.party_start()`), and no "See all" link.

### 4.2 Party mix

- The Party mix button is removed from the Albums page header. The sort toggle stays.
- The Random albums header gets the button. It calls `queueService.startPartyMode()` through
  `withErrorToast`, as the Albums page did, and is disabled unless the connection status is `connected`.
- The idle bar is unchanged.

### 4.3 "See all" pages

| Shelf | Route | Content |
|---|---|---|
| Recently played | `#/library/played` | Up to 50 albums, most recent first |
| Recently added | `#/library/added` | Up to 50 albums, newest first |
| Most played | `#/library/top` | Up to 50 albums, highest play count first |

Each page has a back arrow before its title, as the section pages do (`history.back()` when there is history,
else `#/library`), and shows the albums in the existing album grid. It has no sort toggle, no alphabet
scrubber and no party button. Per-entry scroll memory works as on the other pages. The Library tab is active
on these routes.

An unknown list name, such as `#/library/foo` or `#/library/random`, opens the Library page, as unknown
hashes do today.

### 4.4 Data

| Shelf | Kodi call | Filter |
|---|---|---|
| Recently played | `AudioLibrary.GetRecentlyPlayedAlbums` | Drop albums with an empty `lastplayed` |
| Recently added | `AudioLibrary.GetRecentlyAddedAlbums` | None |
| Most played | `AudioLibrary.GetAlbums`, sorted by `playcount` descending | Drop albums with `playcount` 0 |
| Random albums | `AudioLibrary.GetAlbums`, sorted by `random` | None |

All calls request the existing album properties and use `limits` (12 for a shelf, 50 for a "See all" page),
so the app never fetches the whole library for them. They return `AlbumSummary` values through the existing
album mapper. The calls go to Kodi directly and do not pass through `FallbackRepository` or the mirror.

### 4.5 Behaviour

| Topic | Rule |
|---|---|
| Loading | Each shelf shows placeholder tiles at final size until its list arrives, so the page does not jump. |
| Refresh | Every time the Library page or a "See all" page is shown, including on the way back from an album. All lists also reload when a library scan or clean finishes. The two "played" lists reload when the playing item changes, because Kodi has then counted the previous song. |
| Random albums | A new random selection each time the Library page is shown. It does not change while the page stays open, except after a library scan or clean. |
| Empty shelf | A shelf with no albums is hidden, including its header. On a fresh library only "Recently added" and "Random albums" show. |
| Error | A history shelf whose request fails is hidden. If Random albums fails, its row is hidden but its header stays, so Party mix remains available. If at least one shelf failed, one line of muted text below the section links says the lists could not be loaded. The section links keep working. |
| Empty "See all" page | Shows a short empty-state line, such as "Nothing played yet". |
| Offline | Unchanged. The offline card replaces the Library page and the "See all" pages. |
| Plays from elsewhere | Plays started from Kodi's own interface or other remotes count too. This is accepted. |

### 4.6 Tests

- Router unit tests: `#/library/played`, `#/library/added` and `#/library/top` round-trip through
  `parseHash` and `hrefFor`. `#/library/foo` falls back to `library`.
- Unit tests for the four list queries against the fake RPC: the Kodi method and parameters, the limit, and
  the two filters (empty `lastplayed`, `playcount` 0).
- Component test for a shelf: placeholders while loading, tiles when loaded, hidden when empty or failed.
  For Random albums: the header and Party mix stay when the request fails, and Party mix is disabled while
  not connected.
- `Library.test.ts`: the icon tiles lead to the three sections; shelves appear in the stated order.
- End-to-end: the Library page shows the icon tiles, the "Recently added" shelf and the "Random albums" shelf
  for the sample library; a shelf tile opens its album; "See all" opens the grid and the back arrow returns
  to Library. Existing tests that tap the Albums, Artists or Playlists rows tap the icon tiles instead.
- End-to-end: Party mix from the Random albums header starts party mode, as the idle-bar test in
  `tests/e2e/queue.spec.ts` does for the idle bar. The Albums page no longer has the button.
- Sample library: the generator gives album files distinct modification dates, so "Recently added" has a
  testable order. Kodi takes `dateadded` from file modification time by default. Verify this in the Docker
  Kodi before relying on it.

## 5. Risks

- **Album play counts.** The "most-played song" rule in §3 is inferred from three albums. If "Most played"
  feels wrong on a real library, a later change can rank albums by the sum of their songs' play counts
  instead. That would need songs fetched per album and is out of scope here.
- **Random albums change on Back.** Coming back from an album shows a new random selection, so the album
  just visited is usually gone from the row. This was chosen knowingly.
- **Refresh traffic.** Reloading two lists on every song change adds two small requests per song. This is
  negligible over WebSocket and acceptable in HTTP polling mode.

## 6. Left to the builder

- Where the list queries live: new `KodiApi` methods plus a small store (for example `CachedList` instances
  in `createServices`), or a dedicated service.
- Exact tile width, and whether the shelf tile is `AlbumTile` with a width constraint or a thin wrapper.
- Exact sizes of the icon tiles and the Party mix pill, within the existing tokens.
- Message keys and wording in `messages/en.json` and `messages/de.json` (German titles proposed: Zuletzt
  gespielt, Neu hinzugefügt, Meistgespielt, Zufällige Alben, Alle anzeigen).
- How the "See all" route is typed in `Route`, for example `{ name: 'shelf'; shelf: 'played' | 'added' |
  'top' }`.
