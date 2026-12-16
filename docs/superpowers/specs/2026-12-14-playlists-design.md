# MusicControl — Saved Playlists Design

Date: 2026-12-14
Status: Approved (revision 2: helper reply channel)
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
| Reading and replies | **The helper reads playlists too and answers every command with a broadcast** (`JSONRPC.NotifyAll`), decided after the first plan draft found that Kodi cannot read playlists with fewer than two songs (§3). Playlists therefore need the WebSocket connection. |
| Where in the app | A fifth tab "Playlisten" (proposed, not contested). |
| Adding songs | "Add to playlist…" in the existing ⋯ menus for songs, albums and artists (proposed, not contested). |
| Concurrency | Last write wins (proposed, not contested). |
| Recent playlists | The "Add to playlist…" sheet shows the 3 playlists most recently edited on this device at the top, remembered in memory for the session only (amendment by the developer, inspired by YouTube Music's save-to-playlist sheet). Makes building up one playlist over many additions quick. |

## 3. Approaches considered

Kodi 21's JSON-RPC (v13.5.0, checked with `JSONRPC.Introspect`) can list and read playlists but has no
method that saves a playlist or writes a file.

- **A. Script bundled into the existing addon (chosen).** The addon declares a second extension point,
  `xbmc.python.script`. The app runs the script with `Addons.ExecuteAddon`, passing the command and the
  whole new playlist as arguments. One zip, nothing runs between calls. Kodi answers `"OK"` before the
  script has run, so the script reports its result itself (A2 below).
- **Reading and the result of a command (revision 2).** Kodi cannot read a playlist with fewer than two
  songs (§3), so the app cannot read every playlist with `Files.GetDirectory`. Two ways around it were
  measured:
  - **A2. The helper reads too and replies with a broadcast (chosen).** A `read` command returns the
    playlist's entries, and every command reports success or failure, through `JSONRPC.NotifyAll`.
    One mechanism covers reading, confirmation and telling the other device about changes. Playlists need
    the WebSocket connection, because HTTP clients receive no notifications.
  - **A1. A second copy with two placeholder lines**, which Kodi can always read. Works over HTTP, but relies
    on undocumented entry counting, keeps two files per playlist in step, and still needs polling to
    confirm a write. Rejected.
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
- **Deviation – file names:** Kodi's embedded Python also uses ASCII for file names, so saving a playlist
  named with an umlaut failed with `UnicodeEncodeError`. The helper passes UTF-8-encoded `bytes` paths to
  every file operation (open, exists, replace, rename, remove, the temporary file's folder).
- `Files.GetDirectory` on the playlist folder lists every `.m3u` file, with `filetype: "directory"` when
  Kodi can open it as a playlist and `filetype: "file"` otherwise. Names with umlauts, `&`, `#`, `%` and `?`
  are listed and read correctly.
- **Kodi reads a `.m3u` as a playlist only when it holds at least two entries.** With zero or one entry,
  `Files.GetDirectory` on the file fails with `-32602 Invalid params`, exactly as for a missing file. With
  two or more it returns the entries in file order, songs with their library details.
- Kodi's web server refuses to serve the raw playlist file (`Files.PrepareDownload`, then a GET on the
  returned `vfs/…` path answers `401 Unauthorized`), because it only serves files from media sources.
- `Files.GetFileDetails` with `media: "music"` and `SONG_PROPERTIES` (`src/lib/kodi/api/api.ts`) maps a
  file path to its library song: `type: "song"`, `id` and all requested properties. For a path that is not
  in the library it fails with `-32602`.
- A script can call `JSONRPC.NotifyAll` through `xbmc.executeJSONRPC`. Every WebSocket client then receives a
  notification with method `Other.<message>` and params `{ sender, data }`. In the sample container the
  notification arrived 150 to 250 ms after `Addons.ExecuteAddon`, including a 195 KB message with 3,000
  entries. The 64 KB limit applies only to requests sent to Kodi.

## 4. Screens and behaviour

### 4.1 Playlists tab

- New fifth tab "Playlisten" (lucide `ListMusic` icon), placed after "Künstler". The builder may change the
  order if five tabs crowd the iPhone layout.
- Lists all playlists by name, sorted with `localeCompare(…, 'de')` as in `src/lib/library/sort.ts`.
  Tapping one opens the playlist page.
- A "Neue Playlist" button at the top opens the name dialog (§4.4).
- Empty state: "Noch keine Playlists" with the same button.
- The list reloads whenever the tab is shown, when the app becomes visible again, on reconnect, and
  whenever a helper broadcast reports a change, from this device or the other one (§5.3). The reloads on
  visibility and reconnect catch broadcasts missed while the app was in the background.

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
- The page reloads when shown, when the app becomes visible again, on reconnect, and when a broadcast
  reports a change to this playlist. When the playlist no longer exists (deleted on the other device), the
  page says "Diese Playlist gibt es nicht mehr." with a link back to the Playlists tab.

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

Every failed playlist command shows an error toast, and the list or page reloads from Kodi, so the screen
shows what is actually stored. A failure is never silent, including a failed drag reorder. The messages
*(my call)*:

- the helper replied with an error, or did not reply within the timeout: "Playlist konnte nicht gespeichert
  werden";
- the request would be too large to send (§5.3): "Playlist ist zu groß";
- the playlist does not exist any more: "Diese Playlist gibt es nicht mehr."

### 4.6 Disconnected and HTTP mode

While the connection is down, every playlist action is disabled, as queue actions are today. When the app
runs on its HTTP fallback (`connection.mode === 'http'`), it receives no notifications and therefore no
replies. The Playlists tab then shows "Playlisten sind ohne Live-Verbindung zu Kodi nicht verfügbar." and
the "Add to playlist…" action is disabled.

## 5. Architecture

### 5.1 Addon and helper script

- `addon/addon.xml.template` gains `<import addon="xbmc.python" version="3.0.0"/>` (accepted by Kodi 21 in
  the probe) and `<extension point="xbmc.python.script" library="playlists.py"/>` after the webinterface
  extension point. The webinterface extension must stay first so Kodi keeps treating the addon as a web
  interface.
- `addon/playlists.py` is copied into `dist/` by the post-build step, next to `addon.xml`. `package.mjs`
  checks for it like the other required files.

**Request.** `Addons.ExecuteAddon` with `addonid: "webinterface.musiccontrol"` and
`params: [command, requestId, …arguments]` (the script sees them as `sys.argv[1:]`). `requestId` is a random
string chosen by the app.

**Deviation – encoded arguments:** Kodi 21 splits ExecuteAddon arguments at commas, so the app
percent-encodes each argument (`encodeURIComponent`, with `:` and `/` left readable) and the script decodes
it with `urllib.parse.unquote`. Names and file paths with commas, `%` and quotes then arrive intact.

**Reply.** When the command has finished, the script calls `JSONRPC.NotifyAll` with
`sender: "webinterface.musiccontrol"`, `message: "playlists"` and the reply as `data`. Every WebSocket
client receives it as the notification `Other.playlists`:

```ts
type HelperReply =
  | { request: string; ok: true; changed: string[]; entries?: HelperEntry[] }
  | { request: string; ok: false; error: 'not_found' | 'exists' | 'invalid_name' | 'unknown_song' | 'bad_position' | 'failed' };
type HelperEntry = { file: string; song: KodiSongDetails | null }; // null: path not in the library
```

`changed` lists the playlist names the command changed (empty for `read`). The script catches every
exception, logs it with `xbmc.log` and replies `failed`, so a missing reply means the script did not run.

**Commands.**

- `read <id> <name>` replies with the playlist's `entries`, in file order. The script reads the `.m3u`
  itself (skipping `#` lines) and looks up each path with `Files.GetFileDetails` (`media: "music"`,
  `SONG_PROPERTIES`) through `xbmc.executeJSONRPC`; a failed lookup gives `song: null`. A missing file
  gives `not_found`. **Deviation – progress:** `read` sends progress messages before its reply; see the
  [streaming read design](2026-12-15-streaming-playlist-read-design.md). **Deviation – mirror:** with a
  library mirror the app sends `paths` and `look_up` instead; see the
  [mirror lookup design](2026-12-16-mirror-playlist-lookup-design.md).
- `save <id> <name> <entry>…` writes `<name>.m3u` with an `#EXTM3U` header and one path per line, creating
  or replacing it. An entry is `song:<songid>` for a library song or `file:<path>` for an entry that is not
  in the library (kept from the current file). The script resolves song ids to paths with
  `AudioLibrary.GetSongDetails` (property `file`). If any id does not resolve, it writes nothing and
  replies `unknown_song`. It writes to a temporary file in the same folder and renames it over the target,
  so a crash never leaves half a file.
  **Deviation – no read-back:** the reply carries no `entries`. Reading the written file back cost one
  `Files.GetFileDetails` per entry, and the app never used the result, because it reloads the playlist
  on the change broadcast anyway.
- The app sends song ids rather than paths because of Kodi's request size limit (§3): an id costs about
  eight bytes in the request, a path about a hundred. This fits several thousand songs into one call,
  where paths would stop near 600.
- **Deviation – `create <id> <name> <entry>…`:** an added command that works like `save` but replies
  `exists` when the playlist already exists, so "Neue Playlist…" never replaces a playlist of the same
  name made on the other device.
- `rename <id> <old> <new>` renames the file. It replies `exists` when `<new>` exists and `not_found` when
  `<old>` does not.
- `delete <id> <name>` deletes the file. Deleting a missing file succeeds, so a repeated tap does no harm.
- **Deviation – `remove <id> <name> <position>` and `move <id> <name> <from> <to>`:** added commands that
  edit the paths in the file and write it back like `save`. They look up no songs, because `read` and
  `save` cost one JSON-RPC call per entry and an edit needs only the paths. A position counts entries in
  file order, skipping `#` lines. A position past the end replies `bad_position`; a malformed one replies
  `failed`. The reply carries no `entries`.
- Every command replies `invalid_name` for a name that breaks the rules of §4.4.
- The script resolves the folder with `xbmcvfs.translatePath("special://profile/playlists/music/")`,
  creates it if missing, and opens files with `encoding="utf-8"`.
- The command logic lives in plain functions that take the folder, a JSON-RPC function and a notify
  function as arguments; only `main()` imports `xbmc` and `xbmcvfs`. This keeps the logic testable outside
  Kodi (§6).

### 5.2 `KodiApi` additions

- `executeAddon(addonid, params: string[])` — `Addons.ExecuteAddon`. The `wait` flag has no effect (§3),
  so it is left out.
- `getPlaylistFiles()` — `Files.GetDirectory` on `special://profile/playlists/music/` with `media: "music"`,
  keeping entries with the `.m3u` extension of either `filetype` (§3). A missing folder counts as no
  playlists.
- Notification type `Other.playlists` with params `{ sender: string; data: HelperReply }`.
- **Deviation – notification sender:** the RPC client hands notification handlers only `params.data`.
  It now passes the notification's `sender` as a second argument (`handler(data, sender)`), so
  `Other.playlists` is typed `HelperReply` and `PlaylistService` checks the sender argument. Existing
  one-argument handlers are unaffected.

### 5.3 `PlaylistService` (`src/lib/playlists/playlist-service.ts`)

The only place that talks to the helper.

- **Calls.** `#call(command, args)` subscribes to `Other.playlists`, sends `ExecuteAddon` with a fresh
  request id, and resolves with the reply that carries that id. It rejects with `PlaylistHelperError`
  on an `ok: false` reply (carrying the error code) and with `PlaylistTimeoutError` when no reply arrives
  within 10 s. The request id is 16 hex characters from `crypto.getRandomValues`, because
  `crypto.randomUUID` needs a secure context and the app runs on a plain-HTTP LAN origin.
  **Deviation – timeout:** the 10 s timer restarts with every message for the request id, progress
  messages included, so it measures how long the helper stays silent rather than how long the command
  takes; see the [streaming read design](2026-12-15-streaming-playlist-read-design.md).
- **Size guard.** Before sending, the service measures the serialized request. Above 60 KB it throws
  `PlaylistTooLargeError` without sending, because an oversized request makes Kodi close the WebSocket.
  At roughly eight bytes per song this allows several thousand songs, well beyond any realistic playlist.
- **Edits** run one at a time on the service's own `CommandQueue`, separate from playback. `add` sends
  `read`, computes the new entry list, and sends `save`. Reading fresh first keeps the window for lost
  concurrent edits to a fraction of a second. `remove` and `move` send their own command (§5.1), so the
  window shrinks to the moment between the helper reading and writing the file.
- `list()`, `get(name)`, `create(name, tracks)`, `add(name, tracks)` (skips songs already present, returns
  how many it added; sends no `save` when that is zero), `remove(name, position)`,
  `move(name, from, to)`, `rename(old, new)`, `delete(name)`.
- **Change events.** Every `ok` reply with a non-empty `changed`, whether it answers this device or another
  one, calls the `onChanged(names)` hook. `services.ts` wires it to reload the playlist list; an open
  playlist page reloads when its name is among `names`.
- `validateName(name, existing)` is a pure function returning a reason or `null` (§4.4).

### 5.4 Stores and mapping

- `RecentPlaylists` (`src/lib/playlists/recent-playlists.svelte.ts`) holds the names of up to three
  recently edited playlists in `$state`, newest first, in memory only. `PlaylistService` updates it after
  each confirmed edit: `touch(name)` moves a name to the front, `rename(old, new)` replaces it in place,
  `forget(name)` removes it. The picker splits the current playlist list into the recent group and the rest
  with a pure function, which drops remembered names missing from the list.
- The playlist list and the playlist page load through `PlaylistService` (playlists are not part of the
  library mirror). Song entries map to `Track` with `mapTrack` (`src/lib/library/mappers.ts`); other
  entries become an "unavailable" row type.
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
  each command (`song:` and `file:` entries); it resolves on the reply with its own request id and ignores
  others; an error reply rejects with its code; no reply rejects after 10 s; replies for other devices
  trigger `onChanged`; the size guard throws before sending; `add` skips duplicates; `validateName` cases;
  entry mapping including entries that are not songs.
  `RecentPlaylists`: order after touches, cap at three, rename keeps the position, forget; only confirmed
  edits touch it (a failed save does not). The picker split drops missing names and repeats none.
- **Component**: playlist page rows with Move up/Move down/Remove wiring; name dialog validation messages.
- **E2E (Docker Kodi, sample library)**: create a playlist from an album's ⋯ menu; add a song from search;
  reorder; remove; rename; delete; play it and see the queue match. A second browser context sees a
  playlist created in the first without reloading (stands in for the second device and its broadcast).
  A playlist with a single song opens and plays. The playlist folder is emptied before each test.
- **Helper (pytest, run with `uv`)**: the command functions against a temporary folder with a fake JSON-RPC
  function and a recording notify function: read, save with unresolvable ids, atomic replace, rename onto
  an existing name, delete of a missing file, invalid names, and a reply `failed` when a lookup raises.
  *(My call: the helper now carries enough logic to deserve its own tests.)*

## 7. Rollout

The changed `addon.xml` only takes effect after Kodi reloads the addon. On the real box, install the new zip
once (or copy with `mise run deploy` and restart Kodi). The docker compose setup mounts `dist/` as the addon,
so `mise run kodi:up` picks it up after a container restart.

## 8. To verify during implementation

Record outcomes as deviations in this spec:

- How long `read` and `save` take on the Pi for a few hundred songs (one `Files.GetFileDetails` per entry),
  so the 10 s timeout fits.
- The same behaviour on LibreELEC 12 on the real Pi, in particular the file encoding.

### Outcomes (dockerized Kodi 21, 2026-12-14)

- **Open:** the measurements on the real Pi (`read` and `save` for a few hundred songs, umlauts in names on
  LibreELEC 12) are still to do. `REPLY_TIMEOUT_MS` stays at 10 s until then.
- The file name encoding (§3), the `create` command and the encoded arguments (§5.1) and the notification
  sender (§5.2) are recorded as deviations where they apply.
- **Deviation – stale positions:** the helper rejects a `remove` or `move` position outside the current
  playlist with `bad_position` and writes nothing, because a position from a page that the other device has
  since shortened would otherwise save a wrong list. The page shows the generic save error and reloads.
- **Deviation – row keys:** a playlist row's key is its file plus its occurrence (`/m/a.mp3#0`), not its
  position, so a reload during a drag keeps the dragged row.
