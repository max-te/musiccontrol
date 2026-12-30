# MusicControl — Tag Inspection for Unscanned Files Design

Date: 2026-12-30
Status: Draft
Builds on: [Folder browsing design](2026-12-30-folder-browsing-design.md),
[Saved playlists design](2026-12-14-playlists-design.md),
[Streaming playlist read design](2026-12-15-streaming-playlist-read-design.md)

## 1. Intent and goals

In the folder browser, files absent from Kodi's music library are labeled **Not in library**. When
auditing a folder to fix tags, that label alone does not tell the user *why* Kodi skipped a file.

Empirical check against the user's Kodi instance (`http://elec`) on
`http://192.168.100.113/music/Unsorted/` (45 files, 7 unscanned):

- All 7 unscanned files were genuinely absent from `AudioLibrary.GetSongs` and returned
  `type: "unknown"` with empty `title`, `artist`, `album`, `duration`, and `mimetype` from
  `Files.GetDirectory`.
- Every one of the 7 lacked a **title** tag (`TT2` / `TIT2` / ID3v1 title):
  - 1 had no tags at all (raw MP3 frames).
  - 5 had only software/encoding/year/custom frames (`TSS`/`TSSE`, iTunes `COM`, `TXXX`, `TYER`,
    `TENC`, `TBPM`).
  - 1 (`Escape from the City 8 Bit.mp3`) had artist (`TP1`), composer (`TCM`), album (`TAL`),
    year (`TYE`), genre (`TCO`), and an embedded PNG (`PIC`), yet Kodi still omitted it because
    `TT2` was missing—and `Files.GetDirectory` exposed none of those partial tags.
- Files in the same folder with empty artist and album tags *were* scanned as long as they carried
  a title tag.

### Goals

- Explain *why* an unscanned file is missing from Kodi's library without leaving MusicControl.
- Inspect tags server-side through Kodi's own filesystem layer (`xbmcvfs`), so HTTP, SMB, NFS,
  local paths, and `zip://` archives all work without browser CORS failures.
- Surface concrete tag findings both inline (concise issue summary on the file row) and in a
  detail view (container, tag versions, values actually found, missing fields, raw frame/atom IDs).
- Keep browsing, playback, and HTTP-mode operation completely unaffected when tag inspection is
  unavailable or slow.

### Non-goals

- Editing, writing, or stripping tags on disk.
- Full audio decoding, CRC/integrity checks, or detecting corrupt frames deep inside a file.
- Scanning the whole music source recursively in the background.
- Running tag inspection over HTTP-only connections (no `NotifyAll` push channel).
- Inspecting files that are already scanned into Kodi's music library (unless explicitly requested
  later).

### Anti-goals

- Blocking folder listing, playback, or playlist commands while reading tags.
- Reading entire multi-megabyte audio files into memory on a low-power Kodi host (e.g. Raspberry Pi).
- Adding unbundled binary dependencies or breaking existing `playlists.py` commands.
- Importing `src/lib/kodi` from `src/routes/` or `src/ui/` (enforced by `oxlint.config.ts`).

## 2. Constraints

- **Single script extension point:** `addon/addon.xml.template` declares one
  `<extension point="xbmc.python.script" library="playlists.py"/>`. Dispatching the new command
  through `playlists.py` into a dedicated `addon/tags.py` module avoids relying on multiple
  `xbmc.python.script` entries in Kodi 21.
- **No third-party Python dependencies:** Kodi ships Python 3 without `mutagen`. Pure stdlib
  parsing keeps installation self-contained (zero extra `script.module.*` requirements).
- **WebSocket request size limit:** Kodi closes WebSocket connections on requests above roughly
  64 KB (`MAX_REQUEST_BYTES = 60_000` in `src/lib/playlists/playlist-service.ts`). Large folders
  must chunk file lists across requests or stream progress replies.
- **Push replies only:** Like playlists, script results arrive through `JSONRPC.NotifyAll`
  (`sender: "webinterface.musiccontrol"`), which requires WebSocket mode.
- **VFS seek behavior:** `xbmcvfs.File` supports HTTP, SMB, NFS, local files, and `zip://`
  archives, but `seek()` and `size()` may fail or be slow on non-seekable streams (such as HTTP
  servers without range support or compressed zip entries). ID3v1 tail reads must degrade
  gracefully when seeking fails.
- **Oversized embedded artwork:** Files like `Escape from the City 8 Bit.mp3` place a ~10 KB PNG
  frame *before* `TP1`/`TAL`/`TYE`. The read cap must be generous enough to skip common cover art
  (or skip `PIC`/`APIC` payloads by seeking past their declared byte length when possible), while
  still bounding memory and network I/O strictly.

## 3. Approaches

| Approach | Trade-off | Outcome |
| --- | --- | --- |
| A. Stdlib-only Python tag reader in `addon/tags.py`, dispatched via `playlists.py`, replying on `Other.tags` | Works across HTTP/SMB/NFS/local/`zip://` with zero extra dependencies; requires WebSocket and modest hand-written header parsers | Chosen |
| B. Require `script.module.mutagen` addon dependency | Broad format coverage out of the box, but complicates packaging, Kodi repository installs, and offline/unit testing | Rejected |
| C. Parse tags in the browser with `fetch(..., { headers: { Range } })` | Fails on SMB/NFS/local/`zip://` paths and hits CORS blocks on cross-origin HTTP music servers | Rejected |

## 4. Design

### Helper protocol

- Command dispatched via `Addons.ExecuteAddon`:
  `["inspect_tags", "<requestId>", "<file1>", "<file2>", ...]`
  - Existing playlist commands in `addon/playlists.py` remain unchanged.
  - `addon/playlists.py` routes `command == "inspect_tags"` to `addon/tags.py` and emits replies
    via `JSONRPC.NotifyAll` with `message: "tags"` (`Other.tags` in TypeScript), keeping tag
    inspection traffic separate from `Other.playlists` listeners.
- URL-encoded or raw paths: accept the exact `file` string Kodi's `Files.GetDirectory` returns
  (do *not* `unquote` HTTP/archive URIs before opening via `xbmcvfs.File`).
- Streaming progress (same pattern as `look_up`):
  - Progress message after each batch (e.g. `PROGRESS_BATCH = 10`, smaller than playlists because
    each file performs disk/network I/O):
    `{ request, ok: true, partial: true, offset, results: TagReport[] }`
  - Final reply:
    `{ request, ok: true, results: TagReport[] }`
  - Fatal request-level failure (e.g. malformed arguments):
    `{ request, ok: false, error: "invalid_request" | "failed" }`
  - Per-file failures never abort the batch; they produce a `TagReport` with `status: "unreadable"`
    or `"error"`.

### `TagReport` shape

```ts
type TagContainer = 'mp3' | 'flac' | 'm4a' | 'ogg' | 'opus' | 'wav' | 'unknown';

type TagIssue =
  | 'missing_title'
  | 'missing_artist'
  | 'missing_album'
  | 'no_tags'
  | 'unsupported_format'
  | 'unreadable'
  | 'read_error';

type TagFields = {
  title: string | null;
  artist: string | null;
  albumArtist: string | null;
  album: string | null;
  track: string | null;
  disc: string | null;
  year: string | null;
  genre: string | null;
};

type TagReport = {
  file: string;
  status: 'ok' | 'unreadable' | 'unsupported' | 'error';
  container: TagContainer;
  tagFormats: string[]; // e.g. ['id3v2.2'], ['id3v2.3', 'id3v1'], ['vorbis'], ['mp4']
  tags: TagFields;
  /** Capped list of raw frame/atom/comment keys present (e.g. ['TSS', 'COM', 'PIC', 'TP1']). */
  presentKeys: string[];
  issues: TagIssue[];
  /** True when the parser stopped at the byte budget before reaching the end of the tag header. */
  truncated: boolean;
  /** True when at least one embedded picture frame/atom was detected. */
  hasArtwork: boolean;
};
```

Issue derivation rules:

- `status === 'unreadable'` → `['unreadable']`.
- `status === 'unsupported'` → `['unsupported_format']`.
- `status === 'error'` → `['read_error']`.
- `status === 'ok'`:
  - If `tagFormats` is empty → `['no_tags']`.
  - Otherwise include `'missing_title'` when `!tags.title`, `'missing_artist'` when
    `!tags.artist && !tags.albumArtist`, and `'missing_album'` when `!tags.album`.
  - Notice `missing_title` is highlighted distinctly in the UI because Kodi requires a title tag
    to index a song in its music library (verified on `Unsorted/`).

### Bounded I/O and v1 parser scope

- Abstract file access behind a minimal reader protocol (`read(size)`, `seek(offset, whence)`,
  `size()`, `close()`) injected into `addon/tags.py`. Production wires `xbmcvfs.File`; unit tests
  wire `io.BytesIO` or temp files.
- **Byte budget per file:**
  - Read cap for metadata headers: e.g. `MAX_HEADER_BYTES = 262_144` (256 KB).
  - For ID3v2 `PIC`/`APIC` frames, seek past the image payload when `seek()` succeeds and the
    remaining tag size stays within a hard ceiling (`MAX_TAG_SKIP_BYTES = 4 * 1024 * 1024`, 4 MB);
    otherwise stop and mark `truncated: true`.
  - For ID3v1, attempt `seek(-128, SEEK_END)` (or `size() - 128`); silently skip if unsupported.
  - Cap `presentKeys` (e.g. 32 unique keys) and string lengths per tag field (e.g. 512 chars).
- **Supported formats in v1:**
  - **MP3:** ID3v2.2 (`TT2`, `TP1`, `TP2`, `TAL`, `TRK`, `TPA`, `TYE`, `TCO`, `PIC`), ID3v2.3/2.4
    (`TIT2`, `TPE1`, `TPE2`, `TALB`, `TRCK`, `TPOS`, `TYER`/`TDRC`, `TCON`, `APIC`), including
    Latin-1, UTF-16 (with/without BOM), and UTF-8 text encodings, plus ID3v1 fallback (for fields
    missing from ID3v2).
  - **FLAC:** metadata block walk (`VORBIS_COMMENT` block type 4, `PICTURE` block type 6).
  - **M4A / MP4:** `ftyp` check and shallow `moov.udta.meta.ilst` walk (`©nam`, `©ART`, `aART`,
    `©alb`, `trkn`, `disk`, `©day`, `©gen`, `covr`).
  - **Ogg Vorbis / Opus:** first pages containing `vorbis` type-3 comment header or `OpusTags`.
  - **Other extensions / unknown magic bytes:** return `status: 'unsupported'` with best-effort
    `container` (`wav` for RIFF/WAVE, else `unknown`).

### Frontend module and UI

- New module `src/lib/files/tag-inspector.ts` (wired in `src/app/services.ts`, keeping
  `src/routes/` free of `src/lib/kodi` imports):
  - Listens on `Other.tags` (matching `sender === MUSICCONTROL_ADDON_ID`).
  - Chunks file lists to stay under `MAX_REQUEST_BYTES = 60_000`.
  - Applies streaming progress batches reactively so rows update as each batch completes.
  - Caches `TagReport` entries in memory by `file` path for the session; clears or refreshes on
    explicit re-inspect or after a library scan finishes.
  - Uses a request timeout mirroring `PlaylistService` (`REPLY_TIMEOUT_MS`), rejecting cleanly
    without disturbing folder browsing or playback.
  - Disabled / unavailable when `connection.mode !== 'websocket'`.
- **`Folders.svelte` integration:**
  - Only unscanned files (`songId === null`) are inspected.
  - File row subtitle upgrades from generic `Not in library` to a concise diagnostic when a report
    is available:
    - `no_tags` → `Not in library · No tags`
    - `missing_title` (with artist/album found) → `Not in library · Missing title` (plus any found
      artist/album)
    - `truncated` with no title found → `Not in library · Title not found (header truncated)`
    - `unreadable` → `Not in library · Could not read file`
    - `unsupported_format` → `Not in library · Unsupported format`
    - `ok` with title present → `Not in library · Has tags (rescan library?)`
  - While inspection is running, keep showing `Not in library` (or a subtle spinner/status in the
    folder header).
- **Detail sheet (`TagDetailsSheet.svelte` or action in `TrackMenu.svelte`):**
  - `TrackMenu` adds **Tag details** (or **Inspect tags**) for `{ file }` targets with
    `songId === null` when WebSocket is connected.
  - Opens a sheet listing: filename, container, tag formats found (or *None*), parsed fields
    (`Title`, `Artist`, `Album artist`, `Album`, `Track`, `Disc`, `Year`, `Genre` — highlighting
    missing ones, especially `Title`), embedded artwork yes/no, raw frame/atom keys found (e.g.
    `TSS, COM, PIC, TP1, TCM, TAL, TYE, TCO`), and truncation warning if `truncated` is true.
  - Keeps **Play next** and **Add to queue** unaffected.
- **Localization:** add English and German message keys to `messages/en.json` and
  `messages/de.json`.

### Testing

- **Python unit tests (`tests/addon/test_tags.py`):**
  - Synthetic fixtures for ID3v2.2, ID3v2.3 (UTF-16), ID3v2.4 (UTF-8 + synchsafe sizes), ID3v1,
    `PIC`/`APIC` skipping past 10 KB+ embedded images, truncated headers, raw MP3 with no tags,
    FLAC Vorbis comments + picture block, M4A `ilst` atoms, Ogg Vorbis/Opus comment headers,
    unreadable files, and unsupported formats.
  - Streaming progress batching and per-file error isolation in `playlists.py` dispatch.
- **Shared protocol fixture:** extend `tests/fixtures/helper-protocol.json` (or add
  `tests/fixtures/tag-protocol.json`) tested by both pytest and Vitest.
- **TypeScript unit tests:** `TagInspector` chunking, progress merging, caching, timeout handling,
  and HTTP-mode gating.
- **Component tests:** `Folders.svelte` subtitle diagnostics and `TrackMenu.svelte` / detail
  sheet rendering for unscanned files (including the `Escape from the City` case: artist/album
  present, title missing).
- **End-to-end test:** add a sample unscanned MP3 with no title tag (and one with no tags at all)
  against dockerized Kodi 21 to verify `xbmcvfs.File` reads and `Other.tags` replies end to end.

## 5. Open questions / left to the builder

- **Trigger mode:** auto-inspect unscanned files whenever a folder opens (on WebSocket), vs. an
  explicit **Check tags** button in the folder header. Auto-inspect gives immediate answers on
  small folders like `Unsorted/` (7 files); a manual button avoids extra I/O on huge network
  shares. A hybrid (auto-inspect up to e.g. 25 unscanned files, button above that) is a sensible
  compromise—confirm before implementing.
- **Additional formats:** whether APEv2, WAV `LIST/INFO`, or ASF/WMA tags are needed in v1.
- **Exact `xbmcvfs.File` behavior in Kodi 21:** verify `seek()` and `size()` return values on
  HTTP (with and without `Range`), SMB, and `zip://` sources during implementation.
- **Message wording** in `messages/en.json` and `messages/de.json`, and sheet visual layout.
- **Shared `playlists.py` / `tags.py` concurrency:** note Kodi runs `Addons.ExecuteAddon` script
  invocations concurrently; verify slow tag inspection does not stall playlist reads on low-power
  hosts.
