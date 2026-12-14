# MusicControl — Saved Playlists Design

Date: 2026-12-14
Status: Approved
Builds on: [Foundation design](2026-11-28-foundation-design.md), [Queue design](2026-11-29-queue-design.md),
[Library mirror design](2026-11-29-library-mirror-design.md)

## 1. Context and goals

The queue design (sub-project 3) left saved playlists out. The users (the developer's parents, on an iPhone
and an iPad) now want to keep their own collections of songs: make a playlist, add songs to it while
browsing the library, and play it later. A playlist made on one device must be visible on the other.

### Goals

- Create a playlist, add songs to it from the library, play it.
- Remove songs, reorder songs, rename a playlist, delete a playlist.
- Playlists are shared between all devices, because they are stored on the Kodi box.

### Non-goals

- Smart playlists (`.xsp`), and playlists made outside the app. The real box has none that matter.
- Saving the current queue as a playlist.
- Playlist artwork, descriptions, folders, sharing outside the household.
- Merging concurrent edits. Two devices editing the same playlist at the same moment: last write wins.

### Anti-goals

- The app reports a change as saved when Kodi did not save it. A lost edit must always surface as an error.
- A second addon to install, or any setup step for the users beyond installing the new zip once.
- A permanently running process on the Pi.

## 2. Decisions from brainstorming

| Topic | Decision |
|---|---|
| Scope | Create, add songs, play, remove songs, reorder, rename, delete (all decided by the developer). |
| Sharing | Shared between devices (decided). Rules out storage in the browser. |
| Existing playlists on the box | None to care about (decided). The app only needs to read files the helper wrote. |
| Storage | `.m3u` files in Kodi's music playlist folder `special://profile/playlists/music/` (proposed, not contested). Kodi's TV interface lists them too. |
| Writing | **Approach A** (decided): a Python script bundled into the existing addon, run through `Addons.ExecuteAddon`. See §3. |
| Where in the app | A fifth tab "Playlisten" (proposed, not contested). |
| Adding songs | "Add to playlist…" in the existing ⋯ menus for songs, albums and artists (proposed, not contested). |
| Concurrency | Last write wins (proposed, not contested). |
| Recent playlists | The "Add to playlist…" sheet shows the 3 playlists most recently edited on this device at the top, remembered in memory for the session only (amendment by the developer, inspired by YouTube Music's save-to-playlist sheet). Makes building up one playlist over many additions quick. |

## 3. Approaches considered

Kodi 21's JSON-RPC (v13.5.0, checked with `JSONRPC.Introspect`) can list and read playlists but has no
method that saves a playlist or writes a file.

- **A. Script bundled into the existing addon (chosen).** The addon declares a second extension point,
  `xbmc.python.script`. The app runs the script with `Addons.ExecuteAddon` and passes the whole new
  playlist as arguments. One zip, a few dozen lines of Python, nothing runs between calls. The cost: Kodi
  answers `"OK"` before the script has run and even when it fails, so the app has to poll the result to
  know whether the write happened.
- **B. Resident service addon with its own HTTP endpoint.** Real success and error replies, but a process
  that runs all the time on the Pi, a second port, and much more code. Only worth it if the helper grows
  well beyond writing files.
- **C. Separate script addon.** Same mechanism as A, but a second zip to install and update on the box, and
  Kodi cannot resolve the dependency from a zip without a repository. No benefit over A. Rejected.
- **Playlists in the browser (IndexedDB).** Not shared between devices. Rejected by the sharing goal.

### Facts established with the dockerized Kodi 21 (2026-12-14)

- One addon can declare both `xbmc.webinterface` and `xbmc.python.script`. Kodi reports the addon's type as
  `xbmc.webinterface` and still serves the web interface. `Addons.ExecuteAddon` runs the script, and the
  arguments arrive in `sys.argv` unchanged, umlauts included.
- `Addons.ExecuteAddon` returns `"OK"` even when the script raises an exception, also with `wait: true`.
- `wait: true` does not wait. A script that sleeps 1.5 s before writing was answered after 12 ms. The
  file appears only when the script has finished.
- Two calls sent back to back both run, in parallel. A running script does not block or drop the next call.
- Kodi refuses JSON-RPC requests above roughly 64 KB on both transports. A 60 KB request (580 paths of
  ~100 characters) went through. A 73 KB request got HTTP 413 over HTTP, and over WebSocket Kodi closed the
  connection (code 1006), which the app would treat as a connection loss.
- Python in the Kodi container writes files as ASCII unless told otherwise. The helper must open files with
  `encoding="utf-8"`.
- `Files.GetDirectory` on the playlist folder lists `.m3u` files (`filetype: "directory"`). On a single
  `.m3u` file with `media: "music"` it returns the entries in file order. Entries that are library songs
  come back with `type: "song"`, the song `id`, the `file` path and any requested song properties.

## 4. Screens and behaviour

### 4.1 Playlists tab

- New fifth tab "Playlisten" (lucide `ListMusic` icon), placed after "Künstler". The builder may change the
  order if five tabs crowd the iPhone layout.
- Lists all playlists by name, sorted with `localeCompare(…, 'de')` as in `src/lib/library/sort.ts`.
  Tapping one opens the playlist page.
- A "Neue Playlist" button at the top opens the name dialog (§4.4).
- Empty state: "Noch keine Playlists" with the same button.
- The list reloads whenever the tab is shown, when the app becomes visible again, on reconnect, and after
  every playlist command from this device. Kodi sends no notification when a file changes, so this is how a
  change from the other device appears.

### 4.2 Playlist page

```
 ‹ Playlisten
 Sonntagsfrühstück          ⋯
 23 Titel · 1 Std. 32 Min.
 [ ▶ Abspielen ] [ ⤨ Zufall ]
 ─────────────────────────────
 Come Together   Beatles  ⋯ ≡
 Daddy Cool      Boney M. ⋯ ≡
```

- Laid out like the album page: name, song count and total duration, Play and Shuffle, then the track
  list. Tapping a song plays the playlist starting at that song, the same as on the album page.
- Header ⋯: **Play next**, **Add to queue** (whole playlist), **Rename**, **Delete**. Delete asks for
  confirmation and then returns to the Playlists tab.
- Row ⋯: **Play next**, **Add to queue**, **Move up**, **Move down**, **Remove from playlist**.
- Drag handle per row reorders, with the same pointer handling as the queue list (`QueueList.svelte`).
  The list reorders optimistically. The save follows (§5.3), and a failed save shows an error and reloads
  the playlist (§4.5).
- An empty playlist shows "Diese Playlist ist leer" with a hint to add songs from the library.
- Entries that are no longer library songs (the file was moved or removed from the library) are shown
  greyed out as "Nicht in der Bibliothek", can be removed and moved, and are skipped when playing.
  *(Builder's call how to label them; the helper never writes such entries, but a rescan can produce them.)*
- The page reloads when shown, when the app becomes visible again, and on reconnect.

### 4.3 Add to playlist

- The existing ⋯ action sheet (`QueueMenu.svelte`) for songs, the album header and the artist header gets a
  third action, **Zur Playlist hinzufügen…**. It opens a second sheet with **Neue Playlist…** at the top,
  then up to three recently edited playlists, then all other playlists sorted by name:

  ```
   Zur Playlist hinzufügen
   ＋ Neue Playlist…
   ── Zuletzt bearbeitet ──────
   Sonntagsfrühstück
   Autofahrt
   ── Alle Playlists ──────────
   Geburtstag Oma
   Weihnachten
  ```

- **Recently edited** means the playlist was the target of a confirmed edit made on this device in this
  session: created, songs added, removed or moved, or renamed. The most recent comes first; at most three
  are shown. A playlist in the recent group is not repeated in "Alle Playlists". *(My call, so no name
  appears twice; with few playlists a repeated name looks like a second playlist.)* When nothing was edited
  yet in this session, the sheet shows only "Neue Playlist…" and the sorted list, without group headings.
- The memory is device-local and not persisted: it starts empty whenever the app loads. Edits made on the
  other device do not count. Renaming a remembered playlist keeps its place under the new name; deleting
  it removes it; a remembered name that no longer exists on Kodi (deleted on the other device) is left out.
- Picking a playlist appends the songs. Songs already in that playlist are skipped, so adding an album twice
  does not double it. *(My call, so that a mistaken second tap does no harm.)* The toast says
  "Zu „Sonntagsfrühstück" hinzugefügt", or "Schon in „Sonntagsfrühstück"" when every song was already in it.
- **Neue Playlist…** asks for a name (§4.4), creates the playlist with the songs in it, and shows the same
  toast.

### 4.4 Names

- A small dialog with a text field, used for new playlists and for renaming. It is prefilled with the
  current name when renaming.
- The name is the file name without `.m3u`. The app trims whitespace and refuses an empty name, a name
  containing `/` or `\`, a name starting with `.`, and a name that another playlist already uses
  (compared case-insensitively). The dialog shows the reason under the field.

### 4.5 Errors

Every playlist command goes through the existing `withErrorToast`. When a save cannot be confirmed, the
toast says "Playlist konnte nicht gespeichert werden" and the list or page reloads from Kodi, so the
screen shows what is actually stored. A failure is never silent, including a failed drag reorder.
A playlist too large to save gets its own message ("Playlist ist zu groß"). *(My call.)*

### 4.6 Disconnected

While the connection is down, every playlist action is disabled, as queue actions are today.

## 5. Architecture

### 5.1 Addon and helper script

- `addon/addon.xml.template` gains `<import addon="xbmc.python" version="3.0.0"/>` (accepted by Kodi 21 in
  the probe) and `<extension point="xbmc.python.script" library="playlists.py"/>` after the webinterface
  extension point. The webinterface extension must stay first so Kodi keeps treating the addon as a web
  interface.
- `addon/playlists.py` is copied into `dist/` by the post-build step, next to `addon.xml`. `package.mjs`
  checks for it like the other required files.
- Commands, passed as the `params` string array of `Addons.ExecuteAddon` (`sys.argv[1:]`):
  - `save <name> <entry>…` writes `<name>.m3u` with an `#EXTM3U` header and one path per line, creating or
    replacing it. An entry is `song:<songid>` for a library song or `file:<path>` for an entry that is not
    in the library (kept from the current file). The script resolves song ids to paths in-process with
    `xbmc.executeJSONRPC` (`AudioLibrary.GetSongDetails`, property `file`). If any id does not resolve, it
    writes nothing, so the read-back reports the failure. It writes to a temporary file in the same folder
    and renames it over the target, so a crash never leaves half a file.
  - The app sends song ids rather than paths because of Kodi's request size limit (§3): an id costs about
    eight bytes in the request, a path about a hundred. This fits several thousand songs into one call,
    where paths would stop near 600.
  - `rename <old> <new>` renames the file. It does nothing when `<new>` exists, which the app checks for
    first; the read-back then reports the failure.
  - `delete <name>` deletes the file.
- The script resolves the folder with `xbmcvfs.translatePath("special://profile/playlists/music/")`,
  creates it if missing, opens files with `encoding="utf-8"`, and rejects names with path separators.
- The script returns nothing to the app. It logs failures to the Kodi log with `xbmc.log`.

### 5.2 `KodiApi` additions

- `executeAddon(addonid, params: string[])` — `Addons.ExecuteAddon`. The `wait` flag has no effect (§3),
  so it is left out.
- `getPlaylistFiles()` — `Files.GetDirectory` on `special://profile/playlists/music/` with `media: "music"`,
  filtered to `.m3u` files.
- `getPlaylistEntries(file)` — `Files.GetDirectory` on one playlist file with `media: "music"` and
  `SONG_PROPERTIES` (`src/lib/kodi/api/api.ts`), so song entries can go through `mapTrack`.
  Whether `Files.GetDirectory` accepts every property in that list must be checked (§8).

### 5.3 `PlaylistService` (`src/lib/playlists/playlist-service.ts`)

The only place that writes playlists. Each command runs on its own `CommandQueue`, separate from playback,
so quick successive edits never interleave.

- Each edit reads the playlist fresh from Kodi, computes the new entry list, and sends `save`. Reading
  fresh first keeps the window for lost concurrent edits to a fraction of a second.
- **Read-back.** Because `ExecuteAddon` returns before the script runs (§3), the service polls the
  playlist (every 250 ms, for up to 5 s) until it matches the expected list, and throws
  `PlaylistSaveError` if it never does. A match means the same length and, position by position, the same
  song id for library songs and the identical `file` string for other entries. Comparing song ids makes
  the check independent of how Kodi spells paths, which may differ on the Pi (`smb://`, URL-encoding).
  *(My call; the interval and timeout are the builder's to tune.)*
- **Size guard.** Before sending, the service measures the serialized request. Above 60 KB it throws
  `PlaylistTooLargeError` without sending, because an oversized request makes Kodi close the WebSocket.
  At roughly eight bytes per song this allows several thousand songs, well beyond any realistic playlist.
- `create(name, tracks)`, `add(name, tracks)` (skips songs already present, returns how many it added),
  `remove(name, index)`, `move(name, from, to)`, `rename(old, new)`, `delete(name)`.
  Rename and delete verify by polling the folder listing in the same way.
- `validateName(name, existing)` is a pure function returning a reason or `null` (§4.4).
- Every command calls an `onChanged` hook when it settles, which reloads the playlist list and an open
  playlist page.

### 5.4 Stores and mapping

- `RecentPlaylists` (`src/lib/playlists/recent-playlists.svelte.ts`) holds the names of up to three
  recently edited playlists in `$state`, newest first, in memory only. `PlaylistService` updates it after
  each confirmed edit: `touch(name)` moves a name to the front, `rename(old, new)` replaces it in place,
  `forget(name)` removes it. The picker splits the current playlist list into the recent group and the rest
  with a pure function, which drops remembered names missing from the list.
- `PlaylistListStore` and a playlist page resource load through `KodiApi` directly (playlists are not part
  of the library mirror). The page maps song entries to `Track` with `mapTrack`
  (`src/lib/library/mappers.ts`); other entries become an "unavailable" row type.
- Playback reuses `PlaybackService.playTracks` with the available tracks, which keeps foundation rule 2
  (playback is built from track lists).

### 5.5 Routing and UI

- Routes `{ name: 'playlists' }` and `{ name: 'playlist'; playlist: string }`, the playlist name encoded in
  the URL. Rename replaces the URL in history.
- New: `src/routes/Playlists.svelte`, `src/routes/Playlist.svelte`, the playlist picker sheet, the name
  dialog. The drag logic in `QueueList.svelte`/`queue-list.ts` is shared with the playlist page rather than
  copied.
- `QueueMenu.svelte` gains the "add to playlist" action (and probably a more general name).
- New i18n strings in `messages/de.json` and `messages/en.json`.

## 6. Testing

- **Unit (vitest, fake RPC, fake timers)**: `PlaylistService` builds the right `ExecuteAddon` arguments for
  each command (`song:` and `file:` entries); the read-back succeeds when the match appears on a later poll
  and throws `PlaylistSaveError` after the timeout; the size guard throws before sending; `add` skips
  duplicates; `validateName` cases; entry mapping including entries that are not songs.
  `RecentPlaylists`: order after touches, cap at three, rename keeps the position, forget; only confirmed
  edits touch it (a failed save does not). The picker split drops missing names and repeats none.
- **Component**: playlist page rows with Move up/Move down/Remove wiring; name dialog validation messages.
- **E2E (Docker Kodi, sample library)**: create a playlist from an album's ⋯ menu; add a song from search;
  reorder; remove; rename; delete; play it and see the queue match. A second browser context sees a
  playlist created in the first (stands in for the second device). The global setup empties the playlist
  folder before the run.
- The helper script is tested through the E2E tests against real Kodi. It is short enough that a separate
  Python test setup is not worth it.

## 7. Rollout

The changed `addon.xml` only takes effect after Kodi reloads the addon. On the real box, install the new zip
once (or copy with `mise run deploy` and restart Kodi). The docker compose setup mounts `dist/` as the addon,
so `mise run kodi:up` picks it up after a container restart.

## 8. To verify during implementation

Record outcomes as deviations in this spec:

- How long the script takes on the Pi for a few hundred songs, so the read-back timeout fits.
- That `Files.GetDirectory` on a playlist file accepts all of `SONG_PROPERTIES` and fills them like
  `AudioLibrary.GetSongs` does.
- Whether `Files.GetDirectory` on an empty `.m3u` (header only) returns an empty list or an error.
- The same behaviour on LibreELEC 12 on the real Pi, in particular the file encoding.
