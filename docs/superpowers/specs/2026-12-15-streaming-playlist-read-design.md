# MusicControl — Streaming Playlist Read Design

Date: 2026-12-15
Status: Approved
Builds on: [Saved playlists design](2026-12-14-playlists-design.md)

## 1. Context and goals

The helper's `read` command looks up every playlist entry with its own `Files.GetFileDetails` call and only
then sends one reply. On a long playlist the playlist page shows "Loading…" until the last lookup is done.
The aim is a page that feels ready a moment after opening: every row appears at once, and titles and artists
fill in as the helper looks the songs up.

### Goals

- The playlist page shows all rows, in order, as soon as the helper has read the file's paths.
- Rows fill in with song details in batches while the helper works.
- A reload (after a drag, a removal or an edit from the other device) shows every song known from the
  previous read at once; only new songs wait.
- A long playlist no longer fails merely because its read takes longer than 10 s.

### Non-goals

- Playing, queueing, dragging or removing before the read completes.
- Looking up paths in the library mirror instead of through the helper. **Later added:** see the
  [mirror lookup design](2026-12-16-mirror-playlist-lookup-design.md).
- Moving `add` into the helper.

### Anti-goals

- The page must never end up showing a wrong list, even if a progress message is lost.
- A reload must not blank out rows that were already filled.
- Consumers that do not care about progress (`add`, the end-to-end helpers) must keep working with at most a
  filter change.

## 2. Approaches

1. **Progress messages plus the unchanged final reply (chosen).** `read` first broadcasts extra messages
   marked `partial`, then the same complete reply as today. The final reply stays authoritative, so a lost
   progress message costs nothing, and consumers only have to skip partial messages. The cost is that the
   entries travel twice, which is negligible on a LAN (the spec records a 195 KB notification arriving
   intact).
2. **Chunked replies, assembled by the client.** The entries travel once, but the client has to detect gaps
   by offset and every consumer has to assemble the chunks. A lost message leaves a broken read.
3. **Paths-only read plus a lookup in the mirror.** Nearly instant, but it needs a mirror schema change, which
   makes every device download the mirror again, and it does not help Kodi live mode.

What the page allows during the read: **view only (chosen)**. Early dragging and removing would work with the
helper-side `move` and `remove`, but a read already under way would have to cope with edits made during it.

## 3. Design

### 3.1 Helper protocol

`read <id> <name>` sends, in order:

1. `{ request, ok: true, partial: true, changed: [], files: [<path>, …] }` once the file is read: every path in
   file order, `#` lines skipped. It is sent even for an empty playlist.
2. `{ request, ok: true, partial: true, changed: [], offset, entries: [<HelperEntry>, …] }` after every 25
   looked-up entries (`PROGRESS_BATCH = 25`), with `offset` the file position of the batch's first entry. The
   last batch may be shorter.
3. The final reply, unchanged: `{ request, ok: true, changed: [], entries: [<all>] }`, or `ok: false` with an
   error code as today. A failure after some progress messages still ends with the `ok: false` reply.

All other commands keep sending exactly one reply. A message without `partial` is always the final one.

### 3.2 Types

`Other.playlists` carries `HelperReply | HelperProgress`, where `HelperProgress` is
`{ request; ok: true; partial: true; changed: []; files?: string[]; offset?: number; entries?: HelperEntry[] }`.

### 3.3 `PlaylistService`

- `#call` resolves only on the final message for its request id. Every message for that id, partial or final,
  restarts the 10 s timer, so the timeout means "the helper has been silent for 10 s".
- `get(name, onProgress?)` passes an assembled `PlaylistDetail` to `onProgress` after each progress message
  and resolves with the final one. Entries not yet looked up have the new kind `pending`.
- `#readArgs` (used by `add`) ignores progress.
- The change listener already ignores replies with an empty `changed`, so progress messages never trigger it.

### 3.4 Entries and mapping

- `PlaylistEntry` gains `{ kind: 'pending'; key; file; label }`, with the label made from the file's base name,
  like a `missing` entry.
- Keys are computed from the path list with the existing rule (file plus occurrence), so a pending row keeps
  its key when it fills in.
- A pure function fills pending entries from a previous `PlaylistDetail`, matched by file. Both `track` and
  `missing` entries count as known. The final reply then replaces everything, which corrects anything the
  library changed meanwhile.
- `tracks` and `totalDuration` count only filled `track` entries. The page treats them as final only once the
  read is complete.

### 3.5 Playlist page

- `DetailResource` gains an optional way for its load function to publish interim values:
  `load: (show: (partial: T) => void) => Promise<T>`. `value` follows each `show`, and `loading` stays true
  until the load resolves. Album, Artist and Genre pass no `show`.
- `readSettled` passes progress on only while no edit is pending and none happened since the read started
  (the same epoch check it already applies to the final read), filled from the previous value.
- While any entry is pending: Play, Shuffle, Play next, Add to queue, row menus, drag and remove are disabled.
  The header shows the song count at once and the total duration when the read completes.
- A pending row looks like a missing row (file name, no duration, not playable), with a new message
  `playlist_loading_entry` ("Wird geladen…" / "Loading…") where a missing row says "Nicht in der Bibliothek".

### 3.6 End-to-end helpers

`callHelper` in `scripts/kodi-rpc.mjs` skips messages marked `partial`.

## 4. Testing

- Helper (pytest): the order and content of the messages for empty, short and multi-batch playlists. A
  failure after progress ends with the `ok: false` reply. Other commands still send one reply.
- `PlaylistService` (Vitest): `onProgress` snapshots with pending entries; the timer restarts on progress;
  `add` and the change listener ignore progress; a final reply without any progress still works.
- Mapping: keys stay stable from pending to filled; filling from a previous read.
- Playlist page (component test): pending rows render and actions are disabled until the read completes;
  progress from a read that overlapped an edit is not shown.
- End-to-end: the existing playlists spec must stay green.

## 5. Left to the builder

- Whether `get` builds the snapshots itself or a small assembler in `mappers.ts` does it.
- How the pending marker looks within the existing row styles.
- Where the saved playlists spec (§5.1, §5.3) refers to this document.
