# MusicControl — Playlist Lookup in the Library Mirror

Date: 2026-12-16
Status: Approved
Builds on: [Streaming playlist read](2026-12-15-streaming-playlist-read-design.md),
[Library mirror](2026-11-29-library-mirror-design.md)

## 1. Context and goals

The streaming read shows rows at once, but the helper still calls `Files.GetFileDetails` once per entry,
and the page stays incomplete until the last call returns. These calls cost most of a read's time. The
streaming read design deferred a lookup in the library mirror until it was needed; it is needed now.

### Goals

- With a mirror, opening or reloading a playlist costs one helper call when the mirror knows every path.
- `add` profits in the same way, because it reads the playlist before it saves.
- Paths the mirror does not know still resolve correctly.

### Non-goals

- Kodi live mode (no mirror yet, or a device without IndexedDB) keeps the streaming `read`.
- An IndexedDB index on the file path. The mirror is loaded into memory as a whole, so an in-memory map
  answers the lookup.

## 2. Design

### 2.1 Mirror

- Mirrored songs gain `file`, Kodi's `file` property. `getSongsPage` requests it.
- `SCHEMA_VERSION` becomes 2, so every device downloads the mirror once more.
- `MirrorRepository.tracksByFile()` returns a map from file to song. When several songs share a file,
  the first one wins. `FallbackRepository.tracksByFile()` waits for the stored mirror like every other
  call and returns null while it answers live.

A path matches only if it is the same string as Kodi's `file`. The helper writes playlists from
`AudioLibrary.GetSongDetails(...).file`, so every entry the app adds matches. Playlists written elsewhere
may hold other forms (relative or percent-encoded paths); those fall through to `look_up`.

### 2.2 Helper protocol

- `paths <id> <name>` replies once with `{ request, ok: true, changed: [], files }`, in file order, with
  `#` lines skipped. It looks up nothing. A missing playlist gives `not_found`.
- `look_up <id> <file>…` looks up the given files like `read` does. It sends a progress message
  `{ offset, entries }` after every 25 entries, then the final reply with all `entries`. The progress
  keeps the client's silence timeout from firing on long lookups.

### 2.3 `PlaylistService`

- The service takes an optional `tracksByFile` source. When it yields a map, `get` sends `paths`, fills
  every entry the map knows and leaves the rest pending. When nothing is pending, `get` resolves without
  any progress. Otherwise it reports one snapshot and sends the pending files to `look_up`, filling rows
  from each progress batch.
- `look_up` requests are split so that each stays within `MAX_REQUEST_BYTES`. Paths cost about a hundred
  bytes each, so a playlist of unknown paths needs several requests.
- When the source yields null, `get` uses the streaming `read` unchanged.
- `add` reads through `get`, so it uses the mirror too. It still sends `song:<id>` for known songs,
  because ids keep the `save` request small.

## 3. Testing

- Helper (pytest): `paths` looks up nothing and skips comments. `look_up` sends batches, then the final
  reply, and decodes its arguments.
- Mirror (Vitest): the mapper keeps `file`, the repository finds songs by file, and the fallback returns
  null while live.
- `PlaylistService` (Vitest): only `paths` when the mirror knows every song; `look_up` for the rest, with
  progress; splitting within the size limit; the streaming `read` while live; `add` without lookups for
  known songs.
- Against dockerized Kodi: the paths of an app-made playlist equal `AudioLibrary.GetSongs`' `file`, and
  `look_up` resolves them.
