# MusicControl — Queue & Party Mode Design (Sub-project 3)

Date: 2026-11-29
Status: Approved in brainstorming, pending spec review
Builds on: [Foundation design](2026-11-28-foundation-design.md), [Browsing breadth design](2026-11-29-browsing-breadth-design.md)

## 1. Context and goals

Today every play action replaces Kodi's music playlist (`Playlist.Clear` → `Playlist.Add` → `Player.Open`).
The users (the developer's parents) cannot see what comes next, cannot add a song without interrupting the
current one, and have no "just play something" button.

### Goals

- **Queue view**: see the current song and what comes after it, jump to a song, remove songs.
- **Play next / Add to queue** for single songs, whole albums and all of an artist's songs.
- **Reorder** the queue by touch drag (with accessible alternatives).
- **Party mode** ("Zufallsmix"): Kodi's endless random playback from the whole library.
- Kodi stays the single source of truth for the queue; changes from other clients (TV remote, second iPad,
  party mode refills) appear without special handling.

### Non-goals

- Saved playlists, play history.
- Queue actions on album tiles in the grid (only on the album page).
- Swipe-to-delete, long-press menus.
- "Shuffle all songs" as a finite list (party mode covers the use case without loading ~20k songs).

## 2. Decisions from brainstorming

| Topic | Decision |
|---|---|
| Scope | All four roadmap items: queue view, play next / add to queue, reorder, party mode. |
| Queue location | **Inside Now Playing**: a queue button swaps the hero cover for the queue list (Apple Music pattern). Tab bar stays at four tabs. |
| Song actions | **Visible ⋯ button per song row** opening an action sheet. Tapping the row still plays as today. No long-press. |
| "Play anything" | **Kodi party mode** only. |
| Party mode entry points | **Albums top bar** and an **idle bar** in the mini player slot when nothing is playing. |
| State model | **Mirror Kodi's playlist** (reload on notifications), not a client-owned queue and not incremental patching. |

## 3. Screens and behaviour

### 3.1 Now Playing: queue toggle

- A queue button (list icon, `aria-pressed`) sits at the right end of the sheet's top row (opposite the close button); the transport row has no room for a sixth button on small phones.
- When on, the hero cover area is replaced by the queue list; the title/artist, seek bar and transport
  controls stay. Toggling off brings the cover back. The toggle resets to "cover" when the sheet closes.
- While party mode is active, Now Playing shows a "Zufallsmix" label with an "End" button.

### 3.2 Queue list

- Shows the **current song** (highlighted, `aria-current`) followed by all **upcoming** songs. Already-played
  items are not shown; Previous still works.
- Row: thumbnail cover, title, artist, drag handle, ⋯ button.
- Tap a row → jump to that song (`Player.GoTo`).
- ⋯ on a row → action sheet: **Move up**, **Move down**, **Remove**. Move up/down are the keyboard/VoiceOver
  alternative to dragging; Move up is hidden on the first upcoming song, Move down on the last.
- The current song has no drag handle and no ⋯ (Kodi refuses to remove the playing item, and moving it is
  pointless).
- Drag: pointer events on the handle only (`touch-action: none` on the handle, list scrolls normally).
  The row follows the finger; on drop the list reorders optimistically and the move command is sent. Items
  can only be dropped among upcoming songs (not above the current song).
- Empty states: "Nothing playing" when there is no audio player; "No more songs" when the current song is
  the last one.
- Loading: the list shows a quiet loading state on first load only; reloads replace the list in place.

### 3.3 Song and collection actions

- `TrackRow` (album page) and the song rows in `MediaRow` (artist "Appears on", search results) get a ⋯
  button (48 × 48 px hit area, label "Weitere Aktionen", described by the song title via `aria-describedby` so the title still names only the play button). It opens an action sheet with
  **Play next** and **Add to queue**.
- The album page header and the artist page header get a ⋯ button next to Play/Shuffle with the same two
  actions, applied to the whole album (`album.tracks`) or all of the artist's songs (`ArtistDetail.tracks`).
- After a successful action a short toast confirms it ("Plays next" / "Added to queue").
- If no audio player is active, both actions start playback of the given tracks (same as Play).

### 3.4 Party mode

- **Albums top bar**: a "Zufallsmix" button (shuffle-sparkle style icon + text) next to the sort toggles.
- **Idle bar**: when nothing is playing, the mini player slot shows a slim bar "Nothing playing" with a
  "Zufallsmix" button. (Today the slot is empty when idle.)
- Starting party mode replaces whatever is playing (`Player.Open {item: {partymode: "music"}}`).
- Ending party mode (`Player.SetPartymode false`) keeps the current song playing; Kodi stops refilling.
- Play next / Add to queue during party mode insert into the party playlist as usual.

### 3.5 Shuffle

When shuffle is on, Kodi reorders its playlist; the queue shows the order returned by `Playlist.GetItems`.
This is expected to be play order and must be verified on real Kodi (see §6).

## 4. Architecture

### 4.1 `KodiApi` additions (`src/lib/kodi/api/`)

- `playlistGetItems()` — `Playlist.GetItems` on playlist 0 with properties `title, artist, displayartist,
  album, albumid, duration, thumbnail`.
- `playlistInsert(position, songids)` — `Playlist.Insert`.
- `playlistRemove(position)` — `Playlist.Remove`.
- `playlistSwap(a, b)` — `Playlist.Swap`.
- `playerGoToIndex(playerid, index)` — `Player.GoTo` with a number (alongside the existing next/previous).
- `startPartyMode()` — `Player.Open {item: {partymode: "music"}}`.
- `setPartyMode(playerid, on)` — `Player.SetPartymode`.
- `getPlayerProperties` additionally requests `partymode` and `position`.
- Notification types `Playlist.OnAdd`, `Playlist.OnRemove`, `Playlist.OnClear` (payloads carry
  `playlistid`; only playlist 0 is relevant).

### 4.2 Shared command serializer

`PlaybackService` today owns a private promise chain so overlapping `playTracks` calls run in order. This is
extracted into a small `CommandQueue` (`src/lib/playback/command-queue.ts`, `run(fn)`), shared by
`PlaybackService` and `QueueService`, so a play and a queue command can never interleave on Kodi.

### 4.3 `PlayerStore` changes

- New state `partyMode: boolean` only, filled from `getPlayerProperties` in resync and reset on stop.
  `Player.OnPropertyChanged` updates it when present. It does not depend on the queue view being open
  (Albums bar, idle bar and Now Playing need it). `QueueService` does not use a `PlayerStore.position`;
  it reads a fresh `position` from Kodi for each command.
- "Nothing playing" is debounced by `STOP_GRACE_MS` (1 s). A jump makes Kodi stop and restart the
  player, and Kodi answers `Player.GoTo` before that, so a resync can see no player for a moment. An
  `OnStop` or a resync that finds no player clears the item only if no resync finds a player within the
  grace period.

### 4.4 `QueueStore` (`src/lib/queue/queue-store.svelte.ts`)

- State: `items: QueueItem[]` (`$state.raw`), `currentIndex: number | null`, `status:
  'idle' | 'loading' | 'ready' | 'error'`.
- `upcoming` (derived): items from `currentIndex` on, each with its playlist index.
- `activate(): () => void` — called by the queue view on mount; ref-counted. While active it subscribes to
  `Playlist.OnAdd/OnRemove/OnClear` (playlist 0) and `Player.OnPlay`/`OnStop`, and reloads on connection
  recovery. Events trigger a **debounced (150 ms), single-flight reload** using the epoch/again pattern of
  `PlayerStore.resync`. Deactivation unsubscribes and drops state.
- Reload: `getActivePlayers` → if an audio player exists, `getPlayerProperties(position)` and
  `playlistGetItems()` in parallel; otherwise empty.
- `applyMove(from, to)` — optimistic local reorder used by the drag UI; the next reload overwrites it.

`QueueItem`: `{ key: string; index: number; trackId: TrackId | null; title: string; artist: string;
albumId: AlbumId | null; album: string; artwork?: ArtworkRef; duration: number }`. `key` combines index and
item id so duplicates are distinct in keyed `{#each}`. Mapped in `src/lib/queue/mappers.ts` (shares the
artist/artwork logic with `mapNowPlaying`).

### 4.5 `QueueService` (`src/lib/queue/queue-service.ts`)

All commands run through the shared `CommandQueue` and call the `onChanged` hook (wired to
`QueueStore`'s debounced reload in `services.ts`) when they finish.

- `playNext(tracks)` — active audio player: `playlistInsert(position + 1, songids)`; none: `playTracks`.
- `addToQueue(tracks)` — active audio player: `playlistAddSongs`; none: `playTracks`.
- `jumpTo(index)` — `Player.GoTo`.
- `remove(index)` — refuses the current index; `playlistRemove`.
- `move(from, to)` — refuses moves touching the current index or crossing above it. Adjacent moves use one
  `Playlist.Swap`; longer moves use `playlistRemove(from)` + `playlistInsert(to, songid)`. (Swap chains
  would need |from − to| calls.)
- `startPartyMode()` / `stopPartyMode()`.

Track ids are converted with `kodiNumericId` as in `PlaybackService`; non-Kodi ids throw.

### 4.6 UI

- `src/ui/ActionSheet.svelte` — a native `<dialog>` (top layer) with a title and a list of 56 px action
  buttons; closes on action. Escape is stopped from reaching the Now Playing window listener, and the
  dialog is marked `data-no-sheet-drag` so pointer events inside it never start the Now Playing
  close-drag.
- `TrackRow.svelte`, `MediaRow.svelte` — optional `onmore` prop renders the ⋯ button.
- `src/ui/QueueList.svelte` — queue rows, drag handling, row action sheet.
- `src/ui/IdleBar.svelte` — idle mini player slot with the party button.
- `NowPlaying.svelte` — queue toggle, party mode label/end button.
- `Albums.svelte` — party button in the header.
- `Album.svelte`, `Artist.svelte`, `Search.svelte` — wire ⋯ menus to `QueueService`.
- New i18n strings in `messages/de.json` and `messages/en.json` (German: "Als Nächstes spielen",
  "Zur Warteschlange hinzufügen", "Warteschlange", "Zufallsmix", "Entfernen", "Nach oben", "Nach unten").

### 4.7 Errors and connection

- Every command goes through `withErrorToast`. A failed move reverts by reloading the queue.
- While disconnected, queue commands and party buttons are disabled; the store reloads on reconnect.

## 5. Testing

- **Unit (vitest, fake RPC as in existing tests)**
  - `QueueService`: insert position for play next; idle fallback to play for both actions; swap vs.
    remove+insert selection; refusal of current-index moves/removes; serialization with `playTracks`;
    party mode start/stop.
  - `QueueStore`: debounce coalesces a burst into one reload; stale results dropped via epoch; ignores other
    playlist ids; reload on reconnect; `upcoming` derivation; teardown unsubscribes; ref-counted activate.
  - `CommandQueue`: order and error isolation.
  - Mappers: playlist item → `QueueItem` (duplicates get distinct keys).
  - `PlayerStore`: `partyMode` from properties and property-changed events.
- **Component**: ActionSheet actions; QueueList Move up/Move down/Remove wiring.
- **E2E (Docker Kodi, sample library; Chromium + WebKit)**: play an album then Add to queue from search →
  last in queue; Play next → right after current; Remove; drag reorder; start party mode → queue fills;
  end party mode.

## 6. To verify on real Kodi during implementation

Record outcomes as deviations in this spec (as with Various Artists in sub-project 2):

- Order returned by `Playlist.GetItems` while shuffle is on.
- Party mode behaviour with `Playlist.Insert` / `Playlist.Add`, and how far ahead Kodi fills.
- Whether `Playlist.Swap` and `Playlist.Remove` emit notifications. Regardless of the answer, every
  `QueueService` command calls an `onChanged` hook when it finishes (success or failure), and the
  `QueueStore` uses it to schedule a reload, so the view never depends on Kodi sending a notification.
- `Player.GoTo` with an index while shuffled.

### Outcomes (Kodi 21.2, JSON-RPC 13.5, 2026-11-29)

Checked against the dockerized sample Kodi with a WebSocket client watching notifications.

- **Shuffled order:** `Playlist.GetItems` returns the shuffled play order. `Player.GoTo next` plays
  the next item of that list and the player `position` indexes into it. The queue view needs no
  remapping (as designed).
- **`Player.GoTo` with an index while shuffled:** plays the item at that index of the `GetItems`
  list (as designed).
- **Deviation – sticky shuffle:** `Player.Open` on the playlist *without* `options.shuffled` keeps
  the shuffle state of the previous playback, so tapping a song after a shuffled play started a
  random song. `openPlaylist` now always sends `options: { shuffled }` (`false` for normal play).
- **Party mode:** `Player.Open {"item":{"partymode":"music"}}` fills the playlist with 10 songs
  (the playing one plus 9 upcoming) and emits one `Playlist.OnAdd` per song. Each finished song is
  removed from the front (`Playlist.OnRemove` position 0), so the playing song stays at position 0.
  With 11–12 songs queued (after inserts), skipping only removed the played song; no top-up was
  observed in that state. `Playlist.Insert` at `position + 1` accepts an
  array `item`, and the inserted songs play next. `Playlist.Add` appends after the party songs.
  `Player.SetPartymode false` keeps the remaining playlist and emits
  `Player.OnPropertyChanged {partymode:false}` (as designed).
- **Notifications:** `Playlist.Swap` emits **no** notification; `Playlist.Remove` emits
  `Playlist.OnRemove`; `Playlist.Insert`/`Playlist.Add` emit `Playlist.OnAdd` per song. The
  `onChanged` reload after every `QueueService` command covers the silent swap (as designed).
- **Deviation – optimistic move vs. reloads in flight:** a reload that read Kodi before a drag or
  menu move could land after `applyMove` and briefly restore the old order. A tap right after the
  move then jumped to the wrong song (seen as an intermittent E2E failure). `applyMove` now drops
  loads in flight and cancels a pending debounced reload; the move command's `onChanged` reload
  brings the real state.

Touch drag on iPhone/iPad is verified as part of the open real-device check (foundation Task 24).
