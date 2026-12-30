# Tag Inspection for Unscanned Files Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Inspect audio tags of unscanned files server-side via Kodi's `xbmcvfs` and explain in the folder browser and track menu why each file is missing from Kodi's music library.

**Architecture:** A pure-stdlib Python parser in `addon/tags.py` is dispatched through the existing `addon/playlists.py` script extension point (`command == "inspect_tags"`) and streams bounded `TagReport` batches on `JSONRPC.NotifyAll` (`message: "tags"`, `Other.tags`). On the frontend, `TagInspector` in `src/lib/files/tag-inspector.svelte.ts` consumes `Other.tags`, chunks requests under Kodi's ~64 KB WebSocket limit, caches reports reactively in session memory, and feeds inline diagnostics in `Folders.svelte` plus a `TagDetailsSheet.svelte` opened from `TrackMenu.svelte`.

**Tech Stack:** Python 3 stdlib (`struct`, `io`, `os`, `traceback`), pytest via `uv`, TypeScript 7.1 (`tsrs`), Svelte 5 runes, Vitest, `@testing-library/svelte`, Paraglide i18n (`messages/en.json`, `messages/de.json`), Playwright + dockerized Kodi 21.

**Spec:** [docs/superpowers/specs/2026-12-30-tag-inspection-design.md](../specs/2026-12-30-tag-inspection-design.md)

## Global Constraints

- Single script extension point: keep `<extension point="xbmc.python.script" library="playlists.py"/>` in `addon/addon.xml.template`; dispatch `inspect_tags` from `addon/playlists.py` into `addon/tags.py`.
- No third-party Python dependencies in `addon/`: pure stdlib only (no `mutagen` or `script.module.*`).
- WebSocket request size limit: chunk `ExecuteAddon` payloads to stay within `MAX_REQUEST_BYTES = 60_000`.
- Push replies only: emit tag replies via `JSONRPC.NotifyAll` with `sender: "webinterface.musiccontrol"` and `message: "tags"` (`Other.tags`), separate from `Other.playlists`; disable/no-op when `connection.mode !== 'websocket'`.
- Preserve exact `file` URIs returned by `Files.GetDirectory`: do *not* call `unquote` in `addon/tags.py` before opening via `xbmcvfs.File`.
- Bounded I/O per file: `MAX_HEADER_BYTES = 262_144` (256 KB), `MAX_TAG_SKIP_BYTES = 4 * 1024 * 1024` (4 MB) for skipping ID3v2 `PIC`/`APIC` frames, `PROGRESS_BATCH = 10`, `MAX_PRESENT_KEYS = 32`, `MAX_FIELD_LENGTH = 512`.
- Architecture boundary (`oxlint.config.ts`): `src/routes/` and `src/ui/` must not import `src/lib/kodi` directly.
- Packaging: copy and verify `tags.py` in `scripts/write-addon-xml.mjs` and `scripts/package.mjs`.
- Existing playlist commands in `addon/playlists.py` and **Play next** / **Add to queue** actions in `TrackMenu.svelte` must remain unaffected.
- Hybrid trigger assumption (confirm during plan review): auto-inspect unscanned files when `0 < unscanned.length <= 25` (`AUTO_INSPECT_LIMIT = 25`); show a manual **Check tags** button in the folder header above 25.

## Review Focus

- **Double-unquoting percent-encoded URIs:** `http://host/foo%20bar.mp3` is percent-encoded once by the frontend (`foo%2520bar.mp3`) for Kodi's comma-splitting `ExecuteAddon`, decoded once by `playlists.py` back to `foo%20bar.mp3`, and must reach `open_file` verbatim without a second `unquote` (pinned in Task 2).
- **Malformed or truncated ID3v2 headers and synchsafe sizes:** frames claiming lengths past the remaining tag header, ID3v2.4 synchsafe vs ID3v2.3 big-endian frame sizes, and files ending mid-header must never raise or loop forever; they must stop cleanly and set `truncated: true` when applicable (pinned in Task 1).
- **Non-seekable `xbmcvfs.File` streams:** `seek()` returning `False` or raising and `size()` returning `0` or `-1` during `PIC`/`APIC` skipping or ID3v1 tail reads must degrade gracefully without turning readable files into `error` (pinned in Task 1).
- **Stale in-flight replies and foreign broadcasts:** replies arriving after `tagInspector.clear()` (e.g., after a library scan finishes) must not repopulate cleared entries, and `Other.tags` messages with a different `request` id or `sender` must be ignored (pinned in Task 4).
- **Large folders and oversized `ExecuteAddon` payloads:** folders with >25 unscanned files must wait for the manual **Check tags** button rather than auto-inspecting, and clicking it must split paths into chunked requests each `<= 60_000` bytes without dropping files (pinned in Tasks 4 and 5).

---

### Task 1: Pure-stdlib Python tag parser (`addon/tags.py`)

**Files:**
- Create: `addon/tags.py`
- Test: `tests/addon/test_tags.py`

**Interfaces:**
- Consumes: Python 3 stdlib only (`io`, `os`, `struct`, `traceback`, `typing`).
- Produces:
  - Constants: `MAX_HEADER_BYTES = 262_144`, `MAX_TAG_SKIP_BYTES = 4 * 1024 * 1024`, `PROGRESS_BATCH = 10`, `MAX_PRESENT_KEYS = 32`, `MAX_FIELD_LENGTH = 512`.
  - Protocol `FileReader`: `read(size: int) -> bytes`, `seek(offset: int, whence: int = 0) -> object`, `size() -> int`, `close() -> None`.
  - `class XbmcVfsReader`: wraps `xbmcvfs.File(path)` to satisfy `FileReader` (converts `readBytes` to `bytes`, guards `seek`/`size`).
  - `def empty_fields() -> dict[str, str | None]`: keys `title`, `artist`, `albumArtist`, `album`, `track`, `disc`, `year`, `genre` (all `None`).
  - `def derive_issues(status: str, tag_formats: list[str], tags: dict[str, str | None]) -> list[str]`.
  - `def inspect_file(path: str, open_file: Callable[[str], FileReader]) -> dict`: returns a `TagReport` dict matching the spec (`file`, `status`, `container`, `tagFormats`, `tags`, `presentKeys`, `issues`, `truncated`, `hasArtwork`).
  - `def inspect_tags(files: list[str], open_file: Callable[[str], FileReader], progress: Callable[[dict], None]) -> list[dict]`: inspects every file, emits `progress({"offset": start, "results": batch})` every `PROGRESS_BATCH` files, returns full `results` list.
  - `def handle_inspect(argv: list[str], open_file: Callable[[str], FileReader], notify: Callable[[dict], None], log: Callable[[str], None] = ...) -> None`: parses `[request, *raw_args]`, decodes each arg with `unquote` **once**, emits streaming progress and final reply (or `{"request": request, "ok": False, "error": "invalid_request" | "failed"}`).

- [ ] **Step 1: Write the failing unit tests in `tests/addon/test_tags.py`**

Build synthetic binary helpers in `test_tags.py` (no third-party packages) and write tests covering:
- `test_mp3_id3v22_with_pic_skip_missing_title`: mirrors the `Escape from the City 8 Bit.mp3` case — ID3v2.2 header with a 12 KB `PIC` frame placed *before* `TP1`, `TCM`, `TAL`, `TYE`, `TCO` and no `TT2`; asserts `status == "ok"`, `container == "mp3"`, `tagFormats == ["id3v2.2"]`, `tags["title"] is None`, `tags["artist"] == "Chip"`, `tags["album"] == "Retro"`, `tags["year"] == "2020"`, `tags["genre"] == "Chiptune"`, `hasArtwork is True`, `truncated is False`, `"PIC" in presentKeys`, `"TP1" in presentKeys`, `issues == ["missing_title"]`.
- `test_mp3_id3v23_utf16_and_id3v24_utf8_synchsafe`: verifies UTF-16 BOM (`\xff\xfe`) and UTF-8 (`\x03`) decoding, synchsafe frame sizes for ID3v2.4 vs big-endian uint32 for ID3v2.3, `TIT2`/`TPE1`/`TPE2`/`TALB`/`TRCK`/`TPOS`/`TYER`/`TDRC`/`TCON`/`APIC`, and `issues == []` when title, artist, and album are present (and `["missing_artist"]` cleared when only `TPE2`/`albumArtist` is set).
- `test_mp3_id3v1_fallback_and_no_tags`: ID3v1-only MP3 sets `tagFormats == ["id3v1"]` and populates fields; ID3v2 missing title falls back to ID3v1 title; raw MP3 sync bytes (`\xff\xfb...`) with no ID3v2/ID3v1 yields `status == "ok"`, `container == "mp3"`, `tagFormats == []`, `issues == ["no_tags"]`.
- `test_mp3_truncated_and_oversized_frame_bounds`: (a) ID3v2.4 tag whose header exceeds `MAX_HEADER_BYTES` without seekable picture skip sets `truncated is True` and preserves frames parsed so far; (b) `APIC` frame larger than `MAX_TAG_SKIP_BYTES` stops and sets `truncated is True`; (c) frame claiming size larger than remaining tag bytes or file truncated mid-frame stops cleanly without raising.
- `test_non_seekable_reader_degrades_gracefully`: wraps `BytesIO` in a fake reader whose `seek()` raises `OSError` and `size()` returns `-1`; verifies ID3v2.2 with small `PIC` reads through without error and ID3v1 tail read is silently skipped (`status == "ok"`, never `"error"`).
- `test_flac_vorbis_comment_and_picture`: minimal `fLaC` stream with `VORBIS_COMMENT` (type 4) and `PICTURE` (type 6) blocks; asserts `container == "flac"`, `tagFormats == ["vorbis"]`, `hasArtwork is True`, parsed fields including `albumArtist` (`ALBUMARTIST`), `track` (`TRACKNUMBER`), `disc` (`DISCNUMBER`), `year` (`DATE`), `genre` (`GENRE`), and uppercase keys in `presentKeys`.
- `test_m4a_ilst_atoms`: minimal `ftypM4A ` + `moov/udta/meta/ilst` tree with `©nam`, `©ART`, `aART`, `©alb`, `trkn`, `disk`, `©day`, `©gen`, `covr`; asserts `container == "m4a"`, `tagFormats == ["mp4"]`, `hasArtwork is True`, all parsed fields, and atom keys in `presentKeys`.
- `test_ogg_vorbis_and_opus_comments`: minimal `OggS` page containing `\x03vorbis` comment header and a separate `OpusTags` page; asserts `container == "ogg"` / `"opus"`, `tagFormats == ["vorbis"]` / `["opus"]`, and parsed comments.
- `test_unreadable_unsupported_and_caps`: `open_file` raising `OSError` → `status == "unreadable"`, `issues == ["unreadable"]`; unexpected parser exception → `status == "error"`, `issues == ["read_error"]`; `RIFF....WAVE` → `status == "unsupported"`, `container == "wav"`, `issues == ["unsupported_format"]`; unknown bytes → `status == "unsupported"`, `container == "unknown"`, `issues == ["unsupported_format"]`; >32 unique keys capped to `MAX_PRESENT_KEYS` (32) and >512-char value capped to `MAX_FIELD_LENGTH` (512).
- `test_inspect_tags_batches_and_isolates_errors`: 12 files emit progress at `offset: 0` (10 items) and `offset: 10` (2 items), and one unreadable file does not abort the batch.

- [ ] **Step 2: Run pytest to verify failure**

Run: `pnpm exec uv run --with pytest pytest tests/addon/test_tags.py -v`
Expected: FAIL with `ModuleNotFoundError: No module named 'tags'`.

- [ ] **Step 3: Implement `addon/tags.py`**

Key implementation details beyond the signature block above:
- Container detection order: `ID3` prefix → `mp3`; `fLaC` → `flac`; bytes `[4:8] == b"ftyp"` → `m4a`; `OggS` → inspect payload for `b"\x03vorbis"` (`ogg`) or `b"OpusTags"` (`opus`); `RIFF` + bytes `[8:12] == b"WAVE"` → `wav` (`unsupported`); MP3 frame sync (`0xFF` and `(b1 & 0xE0) == 0xE0`) or `.mp3` suffix with valid ID3v1 tail → `mp3`; otherwise `unknown` (`unsupported`).
- For ID3v2.2/2.3/2.4: handle synchsafe sizes for v2.4 headers and frames; handle big-endian 24-bit sizes for v2.2 headers/frames (wait: v2.2 header total size is synchsafe 28-bit per spec, frame sizes are 24-bit big-endian); decode encoding byte `0` = `latin-1`, `1` = `utf-16` (default to `utf-16-le` if no BOM), `2` = `utf-16-be`, `3` = `utf-8`, stripping trailing `\x00`. On `PIC`/`APIC` frames, set `hasArtwork = True` and try `seek()` past payload within `MAX_TAG_SKIP_BYTES`; fall back to bounded read if `seek()` fails and stop with `truncated = True` when exceeding `MAX_HEADER_BYTES` or `MAX_TAG_SKIP_BYTES`.
- For FLAC: walk 4-byte block headers (`last_flag = h[0] & 0x80`, `block_type = h[0] & 0x7F`, 24-bit big-endian `length`), skipping non-comment/non-picture blocks via `seek()` (or bounded read if non-seekable) within `MAX_TAG_SKIP_BYTES`.
- For M4A/MP4: walk atom boxes `(size, name)` (`size == 1` uses 64-bit extended size, `size == 0` stops at EOF) descending only into `moov`, `udta`, `meta` (skipping 4-byte version/flags), and `ilst`. Parse `data` child atoms (text type 1 UTF-8, type 2 UTF-16BE, binary `trkn`/`disk` big-endian uint16 pairs).
- For Ogg: read pages starting with `OggS` (respecting `MAX_HEADER_BYTES`), reassemble payload across the first few pages until the comment packet is complete (`\x03vorbis` or `OpusTags`, plus leading `OpusHead` check when page 0 arrives).
- Normalize `presentKeys` to unique insertion-ordered keys capped at `MAX_PRESENT_KEYS`, and every non-empty string field capped at `MAX_FIELD_LENGTH`.
- Keep `XbmcVfsReader` lightweight with lazy `import xbmcvfs` only in the production opener factory `open_xbmcvfs_file(path: str)`.
- Wait on `unquote`: `handle_inspect` calls `unquote(arg)` **once** (matching `playlists.handle`), and passes the resulting string verbatim to `inspect_tags` / `open_file`.

- [ ] **Step 4: Run pytest to verify `test_tags.py` passes**

Run: `pnpm exec uv run --with pytest pytest tests/addon/test_tags.py -v`
Expected: PASS (all tests green).

- [ ] **Step 5: Commit**

```bash
git add addon/tags.py tests/addon/test_tags.py
git commit -m "feat(addon): add stdlib audio tag parser"
```

---

### Task 2: `playlists.py` dispatch, packaging scripts, and shared protocol fixture

**Files:**
- Modify: `addon/playlists.py`
- Modify: `scripts/write-addon-xml.mjs`
- Modify: `scripts/package.mjs`
- Create: `tests/fixtures/tag-protocol.json`
- Create: `tests/addon/test_tag_protocol.py`
- Modify: `tests/addon/test_playlists.py` (add URI preservation + dispatch check)

**Interfaces:**
- Consumes: `tags.handle_inspect`, `tags.open_xbmcvfs_file` from Task 1.
- Produces:
  - `playlists.handle(argv, folder, rpc, notify, log=..., *, notify_tags=None, open_file=None) -> None`: routes `argv[0] == "inspect_tags"` to `tags.handle_inspect(argv[1:], open_file, notify_tags or notify, log)`.
  - `playlists.main()`: defines `notify_tags` emitting `JSONRPC.NotifyAll` with `message: "tags"` (separate from `message: "playlists"`) and passes `open_file=tags.open_xbmcvfs_file`.
  - `tests/fixtures/tag-protocol.json`: shared JSON cases consumed by both pytest and Vitest (Task 3).

- [ ] **Step 1: Write `tests/fixtures/tag-protocol.json` and failing tests**

`tests/fixtures/tag-protocol.json` contains:
- `files`: map of file path to fixture spec (kind: `"missing_title_mp3"`, `"no_tags_mp3"`, `"unreadable"`, `"unsupported_wav"`, or `"percent_encoded_ok"` where path is `"http://server/Unsorted/Track%201.mp3"`).
- `cases`:
  1. `inspect_single_missing_title`: request `["inspect_tags", "t1", "/music/escape.mp3"]` → 1 progress message (`offset: 0`, `partial: true`, `ok: true`, `results: [...]`) and final reply (`ok: true`, `results: [...]`).
  2. `inspect_mixed_errors`: request with `no_tags_mp3`, `unreadable`, and `unsupported_wav` → all 3 returned in one batch without aborting.
  3. `inspect_preserves_percent_encoded_uri`: request `["inspect_tags", "t3", "http://server/Unsorted/Track%25201.mp3"]` → report `file` is `"http://server/Unsorted/Track%201.mp3"` (decoded once, not `"Track 1.mp3"`).
  4. `inspect_invalid_request`: request `["inspect_tags"]` (missing request id) → `[{"request": "", "ok": False, "error": "invalid_request"}]`.

Write `tests/addon/test_tag_protocol.py` loading `tests/fixtures/tag-protocol.json`, building synthetic bytes for each fixture spec, recording `open_file` paths and emitted messages, and asserting `messages == case["messages"]` and exact `open_file` path preservation (including `http://server/Unsorted/Track%201.mp3`).
Add a test `test_handle_routes_inspect_tags_to_notify_tags` in `tests/addon/test_playlists.py` asserting `notify` receives 0 messages and `notify_tags` receives progress + final reply when `argv[0] == "inspect_tags"`.

- [ ] **Step 2: Run pytest to verify failure**

Run: `pnpm exec uv run --with pytest pytest tests/addon/test_tag_protocol.py tests/addon/test_playlists.py -v`
Expected: FAIL (`TypeError` for unexpected keyword `notify_tags` / `open_file`).

- [ ] **Step 3: Update `addon/playlists.py`, `scripts/write-addon-xml.mjs`, and `scripts/package.mjs`**

- In `addon/playlists.py`: add optional keyword-only `notify_tags` and `open_file` parameters to `handle()`. Before decoding playlist args, if `argv and argv[0] == "inspect_tags"`, import `tags` (lazy import keeps playlist unit tests fast and avoids coupling), default `open_file` to `tags.open_xbmcvfs_file`, call `tags.handle_inspect(argv[1:], open_file, notify_tags or notify, log)`, and return. In `main()`, define `notify_tags` sending `JSONRPC.NotifyAll` with `message: "tags"` and pass it to `handle()`.
- In `scripts/write-addon-xml.mjs`: add `copyFileSync('addon/tags.py', 'dist/tags.py');`.
- In `scripts/package.mjs`: add `'tags.py'` to the `required` array.

- [ ] **Step 4: Run pytest and verify build copies `tags.py`**

Run: `pnpm run test:addon && pnpm run build && test -f dist/tags.py`
Expected: all Python tests pass and `dist/tags.py` exists.

- [ ] **Step 5: Commit**

```bash
git add addon/playlists.py scripts/write-addon-xml.mjs scripts/package.mjs tests/fixtures/tag-protocol.json tests/addon/test_tag_protocol.py tests/addon/test_playlists.py
git commit -m "feat(addon): dispatch inspect_tags and package tags.py"
```

---

### Task 3: TypeScript `Other.tags` protocol types and fixture parity test

**Files:**
- Modify: `src/lib/kodi/api/types.ts`
- Create: `tests/unit/files/tag-protocol.test.ts`

**Interfaces:**
- Consumes: `tests/fixtures/tag-protocol.json` from Task 2.
- Produces (exported from `src/lib/kodi/api/types.ts`):
  - `TagContainer = 'mp3' | 'flac' | 'm4a' | 'ogg' | 'opus' | 'wav' | 'unknown'`
  - `TagIssue = 'missing_title' | 'missing_artist' | 'missing_album' | 'no_tags' | 'unsupported_format' | 'unreadable' | 'read_error'`
  - `TagFields = { title: string | null; artist: string | null; albumArtist: string | null; album: string | null; track: string | null; disc: string | null; year: string | null; genre: string | null }`
  - `TagReport = { file: string; status: 'ok' | 'unreadable' | 'unsupported' | 'error'; container: TagContainer; tagFormats: string[]; tags: TagFields; presentKeys: string[]; issues: TagIssue[]; truncated: boolean; hasArtwork: boolean }`
  - `TagErrorCode = 'invalid_request' | 'failed'`
  - `TagReply = { request: string; ok: true; results: TagReport[] } | { request: string; ok: false; error: TagErrorCode }`
  - `TagProgress = { request: string; ok: true; partial: true; offset: number; results: TagReport[] }`
  - `KodiNotifications['Other.tags'] = TagReply | TagProgress`

- [ ] **Step 1: Write the failing Vitest parity test in `tests/unit/files/tag-protocol.test.ts`**

Validate every message in `tests/fixtures/tag-protocol.json` satisfies the `TagReply | TagProgress` union type and passes a concise runtime shape assertion covering every `TagReport` key (`file`, `status`, `container`, `tagFormats`, `tags` with all 8 fields, `presentKeys`, `issues`, `truncated`, `hasArtwork`). Also assert `percent_encoded_ok` keeps `%20` intact.

- [ ] **Step 2: Run Vitest / type check to verify failure**

Run: `pnpm exec vitest run tests/unit/files/tag-protocol.test.ts && pnpm run check`
Expected: FAIL (`TagReply`, `TagProgress`, `'Other.tags'` not exported / missing).

- [ ] **Step 3: Add the `Tag*` types and `'Other.tags'` entry to `src/lib/kodi/api/types.ts`**

Add the exact types listed in Interfaces above next to the `Helper*` types in `src/lib/kodi/api/types.ts`, and add `'Other.tags': TagReply | TagProgress;` to `KodiNotifications`.

- [ ] **Step 4: Run Vitest and type check**

Run: `pnpm exec vitest run tests/unit/files/tag-protocol.test.ts && pnpm run check`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/kodi/api/types.ts tests/unit/files/tag-protocol.test.ts
git commit -m "feat(api): add Other.tags notification types"
```

---

### Task 4: `TagInspector` service module and app wiring

**Files:**
- Create: `src/lib/files/tag-inspector.svelte.ts`
- Modify: `src/app/services.ts`
- Modify: `tests/helpers/stub-services.ts`
- Create: `tests/unit/files/tag-inspector.test.ts`

**Interfaces:**
- Consumes: `KodiApi`, `MUSICCONTROL_ADDON_ID`, `TagProgress`, `TagReply`, `TagReport` from `src/lib/kodi/api/types.ts` (via `KodiApi`); `Connection` (`status`, `mode`).
- Produces:
  - `export const TAG_REQUEST_TIMEOUT_MS = 10_000;`
  - `export const TAG_MAX_REQUEST_BYTES = 60_000;`
  - `export class TagInspector`:
    - `constructor(api: KodiApi, options: { connection: { readonly status: string; readonly mode: string }; timeoutMs?: number; requestId?: () => string })`
    - `get available(): boolean` (`connection.status === 'connected' && connection.mode === 'websocket'`)
    - `get inspectingCount(): number`
    - `reportFor(file: string): TagReport | undefined`
    - `isInspecting(file: string): boolean`
    - `inspect(files: readonly string[], options?: { force?: boolean }): Promise<void>`
    - `clear(): void`
  - `Services.tagInspector: TagInspector` in `src/app/services.ts` (cleared in `maintenance.onJobFinished`).
  - `stub.tagInspector` on `stubServices()` in `tests/helpers/stub-services.ts` (with reactive `SvelteMap` backing `reportFor`/`isInspecting`, mocked `inspect` and `clear`).

- [ ] **Step 1: Write failing unit tests in `tests/unit/files/tag-inspector.test.ts`**

Using `FakeRpc`, `KodiApi`, and `JsonRpcClient` (mirroring `tests/unit/playlists/playlist-service.test.ts`):
- `streams progress batches into reactive reports before final reply`: emits `partial: true` batch 1, asserts `inspector.reportFor(f1)` is populated and `isInspecting(f2)` is still `true`, then emits final reply and asserts both reports are present and `inspectingCount === 0`.
- `chunks requests to stay within TAG_MAX_REQUEST_BYTES`: passes ~150 long file paths (>80 KB encoded), asserts every `Addons.ExecuteAddon` call has UTF-8 JSON byte length `<= 60_000` and all paths are covered exactly once without dropping any.
- `encodes commas and percent signs once for ExecuteAddon`: passes `http://host/a,b%20c.mp3`, asserts `params[2]` is `http://host/a%2Cb%2520c.mp3`.
- `caches completed reports unless force is true`: second `inspect([f1])` makes no RPC call; `inspect([f1], { force: true })` re-requests it.
- `no-ops when not connected over websocket`: `mode: 'http'` or `status: 'offline'` makes zero RPC calls and `available === false`.
- `ignores replies after clear and replies for other requests or senders`: emits a reply with wrong `sender`, wrong `request`, and a delayed reply after `inspector.clear()`; asserts none populate `reportFor()`.
- `clears pending state cleanly on timeout without throwing`: with fake timers and `timeoutMs: 100`, verifies `inspect()` resolves cleanly after timeout, clears `isInspecting(f1)`, and unsubscribes from `Other.tags`.

- [ ] **Step 2: Run Vitest to verify failure**

Run: `pnpm exec vitest run tests/unit/files/tag-inspector.test.ts`
Expected: FAIL (`Cannot find module '../../../src/lib/files/tag-inspector.svelte'`).

- [ ] **Step 3: Implement `src/lib/files/tag-inspector.svelte.ts` and wire into `src/app/services.ts` & `tests/helpers/stub-services.ts`**

- Use `SvelteMap<string, TagReport>` for `#reports` and `SvelteSet<string>` for `#pending`, plus an integer `#epoch` counter incremented on `clear()`. Any callback checks `epoch === this.#epoch` before writing `#reports` or deleting `#pending`.
- In `#inspectChunk(files, epoch)`: subscribe to `Other.tags` before `executeAddon` (same pattern as `PlaylistService`), restart the timeout timer on every matching `partial: true` progress message, ignore foreign `sender`/`request`, settle cleanly on final reply, `ok: false`, `executeAddon` rejection, or timeout (never rejecting out of `inspect()` so UI rows simply keep `Not in library`).
- Deduplicate input paths within `inspect()`, skip cached paths unless `force: true`, and skip already-pending paths.
- Use `encodeURIComponent(argument).replaceAll('%3A', ':').replaceAll('%2F', '/')` so `playlists.py`'s single `unquote` restores the exact Kodi URI.
- In `src/app/services.ts`: instantiate `tagInspector = new TagInspector(api, { connection })`, call `tagInspector.clear()` inside `maintenance.onJobFinished(...)`, and return `tagInspector` on `Services`.
- In `tests/helpers/stub-services.ts`: expose a stub `tagInspector` backed by `SvelteMap` so component tests can seed reports cleanly (and default `available` to match `connection.status === 'connected' && connection.mode === 'websocket'`).

- [ ] **Step 4: Run tests and type check**

Run: `pnpm exec vitest run tests/unit/files/tag-inspector.test.ts && pnpm run check`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/files/tag-inspector.svelte.ts src/app/services.ts tests/helpers/stub-services.ts tests/unit/files/tag-inspector.test.ts
git commit -m "feat(files): add TagInspector service and app wiring"
```

---

### Task 5: Localization, diagnostic subtitles, and `Folders.svelte` integration

**Files:**
- Modify: `messages/en.json`
- Modify: `messages/de.json`
- Modify: `src/routes/folder-view.ts`
- Modify: `src/routes/Folders.svelte`
- Create: `tests/unit/routes/folder-view.test.ts` (or extend if present)
- Modify: `tests/component/Folders.test.ts`

**Interfaces:**
- Consumes: `TagReport`, `TagIssue` (from `src/lib/files/tag-inspector.svelte.ts` re-export or type parameter — remember `src/routes/` must NOT import `src/lib/kodi` directly! Re-export `type { TagReport, TagIssue, TagContainer, TagFields }` from `src/lib/files/tag-inspector.svelte.ts`), `Services.tagInspector`.
- Produces:
  - `export const AUTO_INSPECT_LIMIT = 25;` in `src/routes/folder-view.ts`.
  - `export type DiagnosticLabels` and `export function fileSubtitle(file: FolderFile, notInLibraryLabel: string, report?: TagReport, diagnostics?: DiagnosticLabels): string` in `src/routes/folder-view.ts`.
  - Localization keys in `messages/en.json` and `messages/de.json` for row diagnostics, manual check button, `TrackMenu` action, and `TagDetailsSheet` labels (added once here so Task 6 uses them directly).

- [ ] **Step 1: Add failing unit and component tests**

- In `tests/unit/routes/folder-view.test.ts`, test `fileSubtitle` with:
  - `report = undefined` → unchanged `Not in library` / `Not in library · Artist — Title`.
  - `no_tags` → `Not in library · No tags`.
  - `missing_title` with artist & album → `Not in library · Missing title · Chip — Retro`.
  - `missing_title` with no artist/album → `Not in library · Missing title`.
  - `truncated: true` with `tags.title === null` → `Not in library · Title not found (header truncated)`.
  - `unreadable` → `Not in library · Could not read file`.
  - `unsupported_format` → `Not in library · Unsupported format`.
  - `read_error` → `Not in library · Could not read file`.
  - `status: 'ok'` with `tags.title` present → `Not in library · Has tags (rescan library?)`.
- In `tests/component/Folders.test.ts`, test:
  - When a folder opens on WebSocket with `<= 25` unscanned files, `tagInspector.inspect` is called automatically with only the `songId === null` paths.
  - When a folder opens on WebSocket with `26` unscanned files, `tagInspector.inspect` is NOT called automatically and a **Tags prüfen** button is rendered; clicking it calls `tagInspector.inspect` with all 26 paths.
  - When `connection.mode === 'http'`, `tagInspector.inspect` is not called and no **Tags prüfen** button is shown.
  - When `tagInspector` holds a `missing_title` report (artist `Chip`, album `Retro`, title `null`), the row displays `Nicht in der Bibliothek · Titel fehlt · Chip — Retro`.

- [ ] **Step 2: Run tests to verify failure**

Run: `pnpm exec vitest run tests/unit/routes/folder-view.test.ts tests/component/Folders.test.ts`
Expected: FAIL.

- [ ] **Step 3: Add messages, update `folder-view.ts`, and integrate into `Folders.svelte`**

- Add concise English and German keys to `messages/en.json` and `messages/de.json`:
  - `folders_tag_no_tags`, `folders_tag_missing_title`, `folders_tag_truncated_no_title`, `folders_tag_unreadable`, `folders_tag_unsupported`, `folders_tag_has_tags`, `folders_check_tags`, `folders_checking_tags`.
  - `tag_details_action`, `tag_details_title`, `tag_details_close`, `tag_details_reinspect`, `tag_details_loading`, `tag_details_container`, `tag_details_formats`, `tag_details_none`, `tag_details_artwork`, `tag_details_yes`, `tag_details_no`, `tag_details_raw_keys`, `tag_details_truncated_warning`, `tag_details_missing`, `tag_details_required_by_kodi`, `tag_details_field_title`, `tag_details_field_artist`, `tag_details_field_album_artist`, `tag_details_field_album`, `tag_details_field_track`, `tag_details_field_disc`, `tag_details_field_year`, `tag_details_field_genre`, `tag_details_unreadable`, `tag_details_unsupported`, `tag_details_read_error`, `tag_details_no_tags`.
- Re-export `type { TagContainer, TagFields, TagIssue, TagReport }` from `src/lib/files/tag-inspector.svelte.ts` so `src/routes/` stays clear of `src/lib/kodi` imports.
- Update `fileSubtitle` in `src/routes/folder-view.ts` to format diagnostic subtitles in the exact priority order: `unreadable`/`read_error` → `unsupported_format` → `no_tags` → `truncated && !tags.title` → `!tags.title` (`missing_title`, appending found `artist`/`album`) → `status === 'ok' && tags.title` (`has_tags`).
- In `src/routes/Folders.svelte`:
  - Compute `unscannedPaths = $derived(currentFolder?.value ? currentFolder.value.files.filter((f) => f.songId === null).map((f) => f.path) : [])`.
  - Add an `$effect` calling `tagInspector.inspect(unscannedPaths)` when `tagInspector.available && unscannedPaths.length > 0 && unscannedPaths.length <= AUTO_INSPECT_LIMIT`.
  - When `tagInspector.available && unscannedPaths.length > AUTO_INSPECT_LIMIT`, render a **Check tags** button in `.actions` (disabled while `tagInspector.inspectingCount > 0`, switching label to `folders_checking_tags`).
  - Pass `tagInspector.reportFor(file.path)` and diagnostic labels to `fileSubtitle`.

- [ ] **Step 4: Run tests, check, and lint**

Run: `pnpm exec vitest run tests/unit/routes/folder-view.test.ts tests/component/Folders.test.ts && pnpm run check && pnpm run lint`
Expected: PASS (note: Paraglide compiles messages automatically during Vitest/Vite/check; if `oxfmt` flags formatting in JSON, run `pnpm run fix` on changed files).

- [ ] **Step 5: Commit**

```bash
git add messages/en.json messages/de.json src/lib/files/tag-inspector.svelte.ts src/routes/folder-view.ts src/routes/Folders.svelte tests/unit/routes/folder-view.test.ts tests/component/Folders.test.ts
git commit -m "feat(folders): show inline tag diagnostics and hybrid trigger"
```

---

### Task 6: `TagDetailsSheet.svelte` and `TrackMenu.svelte` action

**Files:**
- Create: `src/routes/TagDetailsSheet.svelte`
- Modify: `src/routes/TrackMenu.svelte`
- Create: `tests/component/TagDetailsSheet.test.ts`
- Modify: `tests/component/TrackMenu.test.ts`

**Interfaces:**
- Consumes: `Sheet` (`src/ui/Sheet.svelte`), `Services.tagInspector`, `TagReport` re-exported from `src/lib/files/tag-inspector.svelte.ts`, i18n keys from Task 5.
- Produces:
  - `TagDetailsSheet.svelte` props: `{ file: FolderFile | null; onclose: () => void }`.
  - `TrackMenu.svelte`: adds **Tag details** action (with `divider` via `joinSections`) for `{ file }` targets when `folderFile.songId === null && tagInspector.available`, opening `<TagDetailsSheet>` directly (mirroring how `TrackMenu` owns `PlaylistPicker`).

- [ ] **Step 1: Write failing component tests**

- In `tests/component/TagDetailsSheet.test.ts`:
  - Renders container, tag formats (`id3v2.2`), parsed fields (highlighting missing `Title` with the required-by-Kodi hint while displaying `Chip`, `Retro`, `2020`, `Chiptune`), artwork `Ja`, raw keys (`TSS, COM, PIC, TP1, TCM, TAL, TYE, TCO`), and truncation warning when `truncated: true`.
  - Renders `Keine` for tag formats when `tagFormats` is empty and shows a clear status banner for `unreadable` / `unsupported` / `error`.
  - Calls `tagInspector.inspect([file.path])` on open when no report is cached, and `tagInspector.inspect([file.path], { force: true })` when clicking **Erneut prüfen**.
  - Closes on close button click and Escape key.
- In `tests/component/TrackMenu.test.ts`:
  - Shows **Tag-Details** for an unscanned `{ file }` target when connected over WebSocket, and keeps **Als Nächstes spielen** and **Zur Playlist hinzufügen…** unaffected.
  - Opens `TagDetailsSheet` when **Tag-Details** is clicked.
  - Omits **Tag-Details** for scanned `{ file }` targets (`songId !== null`), library `{ tracks }`, and when `connection.mode === 'http'`.

- [ ] **Step 2: Run component tests to verify failure**

Run: `pnpm exec vitest run tests/component/TagDetailsSheet.test.ts tests/component/TrackMenu.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `src/routes/TagDetailsSheet.svelte` and update `src/routes/TrackMenu.svelte`**

- `TagDetailsSheet.svelte` wraps `Sheet.svelte` (`open={file !== null}`, `label={m.tag_details_title()}`, `onclose`). Inside:
  - Header with filename, close button, and **Re-inspect** button.
  - When `report` is missing and `isInspecting` is true (or inspect just started via `$effect` on open), show `tag_details_loading`.
  - Metadata summary rows: Container, Tag formats (or `tag_details_none`), Embedded artwork (`tag_details_yes` / `tag_details_no`).
  - Status / truncation warning banner when `status !== 'ok'`, `issues.includes('no_tags')`, or `truncated === true`.
  - Definition list (`<dl>`) of all 8 fields (`Title`, `Artist`, `Album artist`, `Album`, `Track`, `Disc`, `Year`, `Genre`); missing fields display `tag_details_missing`, and a missing `Title` gets distinct warning styling plus `tag_details_required_by_kodi`.
  - Raw keys section rendering `presentKeys` in monospace chips/comma list when non-empty.
- `TrackMenu.svelte`:
  - Add `let inspectingFile = $state<FolderFile | null>(null);`.
  - When `folderFile && folderFile.songId === null && tagInspector.available`, append a section `[{ label: m.tag_details_action(), onselect: () => (inspectingFile = folderFile) }]` via `joinSections`.
  - Render `<TagDetailsSheet file={inspectingFile} onclose={() => (inspectingFile = null)} />` alongside `<PlaylistPicker />`.

- [ ] **Step 4: Run component tests, check, and lint**

Run: `pnpm exec vitest run tests/component/TagDetailsSheet.test.ts tests/component/TrackMenu.test.ts && pnpm run check && pnpm run lint`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/routes/TagDetailsSheet.svelte src/routes/TrackMenu.svelte tests/component/TagDetailsSheet.test.ts tests/component/TrackMenu.test.ts
git commit -m "feat(folders): add TagDetailsSheet and TrackMenu action"
```

---

### Task 7: Sample unscanned MP3 fixtures and Kodi 21 E2E test

**Files:**
- Modify: `tools/sample-library/generate.py`
- Create: `tests/e2e/tags.spec.ts`

**Interfaces:**
- Consumes: dockerized Kodi 21 (`pnpm run kodi:up sample && pnpm run kodi:scan`), `dist/tags.py` from Task 2, full UI from Tasks 5–6.
- Produces: two unscanned files under `tools/sample-library/out/Unsorted/` (verified omitted from `AudioLibrary.GetSongs`) and a Playwright test proving `xbmcvfs.File` + `Other.tags` works end to end against live Kodi 21.

- [ ] **Step 1: Add unscanned MP3 generator helper in `tools/sample-library/generate.py`**

At the end of `main()` (keeping existing scanned album counts unchanged), generate two files in `output_dir / "Unsorted"`:
1. `Missing Title.mp3`: 5-second silent MP3 tagged with `ID3()` containing `APIC` (>10 KB PNG generated via Pillow), `TPE1="Chip Artist"`, `TALB="Retro Album"`, `TDRC="2020"`, `TCON="Chiptune"` and **no `TIT2`**, saved with `tags.save(path, v2_version=3)` (so `TYER` is written and `id3v2.3` is guaranteed on disk).
2. `No Tags.mp3`: 5-second silent MP3 with no ID3 tags at all (strip tags via `ID3.delete` after `ffmpeg`, passing `-write_id3v1 0 -id3v2_version 0`).

- [ ] **Step 2: Write `tests/e2e/tags.spec.ts`**

Using the existing Playwright page objects (`app`, `folders`):
- Confirm via `rpc('AudioLibrary.GetSongs', { properties: ['file'] })` that neither `/music/Unsorted/Missing Title.mp3` nor `/music/Unsorted/No Tags.mp3` is in Kodi's music library.
- Navigate to `Ordner` → `Musik` → `Unsorted`.
- Assert `No Tags.mp3` updates to show `Nicht in der Bibliothek · Keine Tags`.
- Assert `Missing Title.mp3` updates to show `Nicht in der Bibliothek · Titel fehlt · Chip Artist — Retro Album` (proving `xbmcvfs.File` skipped the >10 KB `APIC` frame and returned `Other.tags`).
- Open the track menu on `Missing Title.mp3`, click `Tag-Details`, and assert the sheet shows `id3v2.3`, `Chip Artist`, `Retro Album`, `APIC`, and the missing-title warning.
- Also spot-check concurrency by reading playlists while opening `Unsorted` (verifying `Other.playlists` still replies promptly).

- [ ] **Step 3: Regenerate sample library and run full verification**

Run:
```bash
pnpm run sample:generate
pnpm run lint
pnpm run check
pnpm test
pnpm run build
pnpm run test:e2e:docker
```
Expected: all checks pass, including `tests/e2e/tags.spec.ts` against dockerized Kodi 21. (If `test:e2e:docker` already reuses a running container, run `pnpm run kodi:up sample && pnpm run kodi:scan` before it so Kodi rescans the updated `out/` directory.)

- [ ] **Step 4: Commit**

```bash
git add tools/sample-library/generate.py tests/e2e/tags.spec.ts
git commit -m "test(e2e): verify tag inspection on unscanned MP3s"
```
