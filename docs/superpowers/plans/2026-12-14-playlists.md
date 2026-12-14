# MusicControl Saved Playlists Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Saved playlists stored as `.m3u` files on the Kodi box: create, add songs from the library, play,
remove, reorder, rename and delete, shared between devices, with the three most recently edited playlists on
top of the "Add to playlist…" sheet.

**Architecture:** Kodi's JSON-RPC can neither write files nor read playlists with fewer than two songs, so
a Python script bundled into the existing addon does both. The app starts it with `Addons.ExecuteAddon`
(command, request id, arguments); the script answers with a `JSONRPC.NotifyAll` broadcast that every
WebSocket client receives as `Other.playlists`. `PlaylistService` is the only module that talks to the
helper; routes and UI reach playlists only through it.

**Tech Stack:** Svelte 5 (runes), TypeScript (strict), Vite, Paraglide JS, @lucide/svelte, Vitest + jsdom +
@testing-library/svelte, Playwright (WebKit via Docker), Python 3.11 standard library + pytest via `uv`,
dockerized Kodi 21, mise.

**Spec:** `docs/superpowers/specs/2026-12-14-playlists-design.md` (revision 2). Section numbers below (§)
refer to it.

## Global Constraints

- Target: LibreELEC 12 / Kodi 21 "Omega", JSON-RPC v13. Dev Kodi: `mise run kodi:up sample`.
- Addon id `webinterface.musiccontrol`. Playlist folder `special://profile/playlists/music/`. Helper
  notification: sender `webinterface.musiccontrol`, message `playlists`, received as method
  `Other.playlists` with params `{ sender, data }`.
- Song properties: the helper requests exactly the TypeScript `SONG_PROPERTIES` of
  `src/lib/kodi/api/api.ts`: `title, displayartist, albumid, album, track, disc, duration, thumbnail`.
- Reply timeout 10 000 ms. Request size guard 60 000 bytes (UTF-8 length of the JSON-encoded `params`
  array). Recent playlists: at most 3, in memory only.
- Request ids: 16 lowercase hex characters from `crypto.getRandomValues` (not `crypto.randomUUID`, which
  needs a secure context).
- Name rules (§4.4): trimmed; refuse empty, containing `/` or `\`, starting with `.`, or equal
  case-insensitively to another playlist's name. The helper enforces the first three as well.
- Python helper: standard library only, Python 3.11 syntax, files opened with `encoding="utf-8"`, only
  `main()` imports `xbmc`/`xbmcvfs`.
- `src/routes/**` and `src/ui/**` never import `src/lib/kodi/**` (ESLint-enforced). `src/ui/**` imports only
  `src/lib/i18n` and other `src/ui` files.
- IDs are opaque `k:<number>` strings; only `src/lib/library/ids.ts` and code in `src/lib` that already uses
  `kodiNumericId`/`songIdsOf` convert them.
- Every user-facing string lives in `messages/de.json` and `messages/en.json` (table below).
- TDD for everything in `src/lib/`, `addon/playlists.py` and pure helpers in `src/ui/*.ts`/`src/routes/*.ts`.
- Before writing HTML/CSS in Tasks 9, 10 and 11, invoke the `modern-web-guidance` skill for the pattern at
  hand (dialog with a form field, grouped action sheet, drag-to-reorder list).
- After each task: `npm test`, `npm run check`, `npm run lint` pass; after Tasks 1 and 2 also
  `mise run test:addon`.
- Commits: conventional format `<type>(<scope>): <subject>`, no trailers.
- The Bash tool runs zsh: store multi-word commands in arrays, add `(N)` to globs that may match nothing.

## Strings

All new keys, German first (base locale), then English. Reuse existing keys where listed.

| Key | de | en |
|---|---|---|
| `nav_playlists` | Playlisten | Playlists |
| `playlists_new` | Neue Playlist | New playlist |
| `playlists_new_menu` | Neue Playlist… | New playlist… |
| `playlists_empty` | Noch keine Playlists | No playlists yet |
| `playlists_load_error` | Die Playlisten konnten nicht geladen werden. | The playlists could not be loaded. |
| `playlists_need_websocket` | Playlisten sind ohne Live-Verbindung zu Kodi nicht verfügbar. | Playlists need a live connection to Kodi. |
| `playlist_empty` | Diese Playlist ist leer | This playlist is empty |
| `playlist_empty_hint` | Füge Titel über „Weitere Aktionen“ bei Alben, Interpreten oder in der Suche hinzu. | Add songs with "More actions" on albums, artists or in search. |
| `playlist_gone` | Diese Playlist gibt es nicht mehr. | This playlist no longer exists. |
| `playlist_load_error` | Die Playlist konnte nicht geladen werden. | The playlist could not be loaded. |
| `playlist_not_in_library` | Nicht in der Bibliothek | Not in the library |
| `playlist_add` | Zur Playlist hinzufügen… | Add to playlist… |
| `playlist_picker_title` | Zur Playlist hinzufügen | Add to playlist |
| `playlist_recent` | Zuletzt bearbeitet | Recently edited |
| `playlist_all` | Alle Playlists | All playlists |
| `playlist_rename` | Umbenennen | Rename |
| `playlist_rename_title` | Playlist umbenennen | Rename playlist |
| `playlist_delete` | Löschen | Delete |
| `playlist_delete_confirm` | „{name}“ löschen? | Delete "{name}"? |
| `playlist_remove` | Aus Playlist entfernen | Remove from playlist |
| `playlist_name_label` | Name | Name |
| `playlist_name_empty` | Bitte einen Namen eingeben. | Please enter a name. |
| `playlist_name_separator` | Der Name darf kein „/“ oder „\“ enthalten. | The name must not contain "/" or "\\". |
| `playlist_name_dot` | Der Name darf nicht mit einem Punkt beginnen. | The name must not start with a dot. |
| `playlist_name_taken` | Es gibt schon eine Playlist mit diesem Namen. | A playlist with this name already exists. |
| `save` | Speichern | Save |
| `toast_playlist_added` | Zu „{name}“ hinzugefügt | Added to "{name}" |
| `toast_playlist_already` | Schon in „{name}“ | Already in "{name}" |
| `toast_playlist_failed` | Playlist konnte nicht gespeichert werden | Playlist could not be saved |
| `toast_playlist_too_large` | Playlist ist zu groß | Playlist is too large |

Reused: `cancel`, `back`, `retry`, `loading`, `more_actions`, `album_play`, `album_shuffle`,
`queue_play_next`, `queue_add`, `queue_move_up`, `queue_move_down`, `queue_reorder`, `trackCount()`.

## Review Focus

Inputs the spec implies but no screen-level test would naturally hit, most likely first. Each has a test in
the task named in brackets.

- Two additions from one device in quick succession (two songs, or a double tap): both songs end up in the
  playlist, because each edit reads what the previous one saved. [Task 6: `serializes concurrent adds`]
- A playlist deleted on the other device: adding to it fails visibly and does not recreate it; the picker
  leaves the remembered name out; its open page says it no longer exists. [Task 6: `add to a missing
  playlist`; Task 5: `drops remembered names that no longer exist`; Task 10: `shows the gone message`]
- The same song twice in one playlist: the rows have distinct keys, and removing or moving one occurrence
  leaves the other in place. [Task 4: `duplicate songs get distinct keys`; Task 6: `removes only the
  given occurrence`]
- A reply to the other device's request arriving while this device waits for its own: it neither
  resolves nor rejects this device's call, but it does announce the change. [Task 6: `ignores replies
  with other request ids`]
- Renaming a playlist to a different capitalisation of its own name ("oma" to "Oma") is allowed, while
  taking another playlist's name in any capitalisation is refused. [Task 4: `rename may change only the
  case`]

## File Structure

```
addon/playlists.py                          NEW helper script (commands, replies)
addon/addon.xml.template                    + xbmc.python import, xbmc.python.script extension
tests/addon/conftest.py, test_playlists.py  NEW pytest for the helper
mise.toml                                   + test:addon task, test runs both suites
scripts/write-addon-xml.mjs                 copies playlists.py into dist/
scripts/package.mjs                         requires playlists.py
scripts/kodi-rpc.mjs                        + callHelper() (WebSocket) for smoke checks and E2E
src/lib/kodi/api/types.ts                   + constants, KodiFileEntry, HelperEntry/HelperReply, Other.playlists
src/lib/kodi/api/api.ts                     + executeAddon(), getPlaylistFiles(); exports SONG_PROPERTIES
src/lib/playlists/types.ts                  NEW PlaylistEntry, PlaylistDetail
src/lib/playlists/names.ts                  NEW validateName(), nameFromFile()
src/lib/playlists/mappers.ts                NEW mapHelperEntries(), toDetail()
src/lib/playlists/errors.ts                 NEW PlaylistHelperError, PlaylistTimeoutError, PlaylistTooLargeError
src/lib/playlists/recent-playlists.svelte.ts NEW RecentPlaylists, splitRecent()
src/lib/playlists/playlist-service.ts       NEW PlaylistService
src/lib/router/router.svelte.ts             + playlists / playlist routes
src/app/services.ts                         wiring
src/ui/drag-reorder.svelte.ts               NEW DragReorder (extracted from QueueList)
src/ui/QueueList.svelte                     uses DragReorder
src/ui/action-sheet.ts, ActionSheet.svelte  + optional group headings
src/ui/NameDialog.svelte                    NEW
src/ui/playlist-tracks.ts, PlaylistTracks.svelte NEW playlist rows with drag handle
src/routes/on-visible.ts                    NEW onVisible()
src/routes/playlist-view.ts                 NEW pure helpers for the playlist screens
src/routes/playlist-command.ts              NEW runPlaylistCommand()
src/routes/PlaylistNameDialog.svelte        NEW NameDialog + validation against the playlist list
src/routes/Playlists.svelte, Playlist.svelte NEW
src/routes/TrackMenu.svelte                 renamed from QueueMenu.svelte, + "Add to playlist…"
src/routes/PlaylistPicker.svelte            NEW
src/routes/Album.svelte, Artist.svelte, Search.svelte  TrackMenu import
src/App.svelte                              fifth tab, routes
messages/de.json, messages/en.json          strings
tests/e2e/playlists.spec.ts                 NEW
docs/deploy.md                              rollout note
```

---

### Task 1: Helper script with its tests

**Files:**
- Create: `addon/playlists.py`
- Create: `tests/addon/conftest.py`, `tests/addon/test_playlists.py`
- Modify: `mise.toml`

**Interfaces:**
- Produces (Python, in `addon/playlists.py`):
  - `SONG_PROPERTIES: list[str]` (the eight properties from Global Constraints).
  - `class RpcError(Exception)` raised by the injected `rpc` function on a JSON-RPC error.
  - `handle(argv: list[str], folder: str, rpc: Callable[[str, dict], dict], notify: Callable[[dict], None], log: Callable[[str], None] = lambda _message: None) -> None`.
    `argv` is `sys.argv[1:]`: `[command, request_id, *args]`. Calls `notify` exactly once with the reply
    dict of §5.1. Commands: `read <id> <name>`, `create <id> <name> <entry>…`,
    `save <id> <name> <entry>…`, `rename <id> <old> <new>`, `delete <id> <name>`.
    `create` is `save` that replies `exists` when the file exists (so two devices creating the same name
    cannot overwrite each other); this command is a plan-level addition to §5.1.
    Unknown command or missing arguments reply `failed`. Any exception replies `failed` and passes its
    traceback to `log` (`main` wires `log` to `xbmc.log` at `LOGERROR`; tests leave the default).
  - Entry dicts in replies: `{"file": str, "song": dict | None}`; `song` is the `Files.GetFileDetails`
    result with `id` renamed to `songid` and `type` and `label` kept, so it has the shape of TypeScript
    `KodiSong`.
  - `main() -> None`: wires `xbmcvfs.translatePath("special://profile/playlists/music/")` (created if
    missing), `rpc` via `xbmc.executeJSONRPC`, `notify` via `JSONRPC.NotifyAll`
    (`sender: "webinterface.musiccontrol"`, `message: "playlists"`), and calls `handle(sys.argv[1:], …)`.
    The module ends with `if __name__ == "__main__": main()`.
- Produces (mise): task `test:addon` running `uv run --with pytest pytest -q tests/addon`; task `test`
  runs `npm test` and then `test:addon`.

- [ ] **Step 1: Write the failing tests**

`tests/addon/conftest.py` puts `addon/` on `sys.path`. `tests/addon/test_playlists.py` uses a fake
`rpc` backed by a dict of known songs and a list that records `notify` calls:

```python
SONGS = {
    1: {"id": 1, "type": "song", "label": "Daddy Cool", "title": "Daddy Cool", "file": "/music/a/01.mp3"},
    3: {"id": 3, "type": "song", "label": "Come Together", "title": "Come Together", "file": "/music/b/01 Come Together.mp3"},
}

def fake_rpc(method, params):
    if method == "AudioLibrary.GetSongDetails":
        song = SONGS.get(params["songid"])
        if not song: raise playlists.RpcError("no such song")
        return {"songdetails": {"songid": song["id"], "file": song["file"]}}
    if method == "Files.GetFileDetails":
        song = next((s for s in SONGS.values() if s["file"] == params["file"]), None)
        if not song: raise playlists.RpcError("Invalid params.")
        return {"filedetails": dict(song)}
    raise AssertionError(method)

def run(folder, *argv):
    replies = []
    playlists.handle(list(argv), str(folder), fake_rpc, replies.append)
    assert len(replies) == 1
    return replies[0]
```

Tests (each asserts the reply dict exactly unless noted):
- `test_save_writes_m3u_and_replies_entries`: `run(tmp, "save", "r1", "Sonntagsfrühstück", "song:3", "file:/x/weg.mp3")`
  writes `Sonntagsfrühstück.m3u` with content `"#EXTM3U\n/music/b/01 Come Together.mp3\n/x/weg.mp3\n"` (read
  with `encoding="utf-8"`), and replies `{"request": "r1", "ok": True, "changed": ["Sonntagsfrühstück"],
  "entries": [{"file": "/music/b/01 Come Together.mp3", "song": {"songid": 3, "type": "song", "label": "Come Together", "title": "Come Together", "file": "/music/b/01 Come Together.mp3"}}, {"file": "/x/weg.mp3", "song": None}]}`.
- `test_read_single_song_playlist`: after saving one song, `read` replies `ok` with `changed == []` and one
  entry.
- `test_read_skips_comment_lines`: a file `"#EXTM3U\n#EXTINF:60,X\n/music/a/01.mp3\n\n"` yields one entry.
- `test_read_missing_replies_not_found`: `{"request": "r1", "ok": False, "error": "not_found"}`.
- `test_save_with_unknown_song_writes_nothing`: existing file content unchanged; reply error
  `unknown_song`.
- `test_save_replaces_atomically`: monkeypatch `os.replace` to raise; the old file content is unchanged,
  no `*.tmp` file remains, and the reply is `failed`.
- `test_create_refuses_existing`: reply error `exists`, file unchanged.
- `test_rename`: `rename r1 A B` moves the file, reply `changed == ["A", "B"]`; renaming onto an
  existing `B` replies `exists`; renaming a missing `A` replies `not_found`.
- `test_delete_missing_succeeds`: reply `{"request": "r1", "ok": True, "changed": ["X"]}`.
- `test_invalid_names`: for each of `""`, `"  "`, `"a/b"`, `"a\\b"`, `".hidden"`, every command replies
  `invalid_name`.
- `test_lookup_failure_replies_failed`: an `rpc` that raises `RuntimeError` on `Files.GetFileDetails`
  makes `read` reply `failed` (and does not raise).
- `test_unknown_command_replies_failed`.

- [ ] **Step 2: Run the tests to verify they fail**

Run: `uv run --with pytest pytest -q tests/addon`
Expected: FAIL with `ModuleNotFoundError: No module named 'playlists'`.

- [ ] **Step 3: Implement `addon/playlists.py`**

Writes go to `tempfile.NamedTemporaryFile(dir=folder, suffix=".tmp", delete=False, mode="w", encoding="utf-8")`
followed by `os.replace`; on any exception the temporary file is removed. `read` strips each line,
skips empty lines and lines starting with `#`, and calls `Files.GetFileDetails` with `media: "music"` and
`SONG_PROPERTIES` per path; an `RpcError` gives `song: None`, any other exception propagates to `handle`
and becomes `failed`. Only `main()` imports `xbmc` and `xbmcvfs`.

- [ ] **Step 4: Add the mise tasks**

`[tasks."test:addon"]` with description "Helper script tests (pytest via uv)"; `[tasks.test]` becomes
`run = ["npm test", "mise run test:addon"]` with description "Unit, component and helper tests".

- [ ] **Step 5: Run the tests to verify they pass**

Run: `mise run test:addon`
Expected: all tests in `tests/addon/test_playlists.py` PASS.

- [ ] **Step 6: Commit**

```bash
git add addon/playlists.py tests/addon mise.toml
git commit -m "feat(addon): playlist helper script with replies"
```

### Task 2: Ship the helper in the addon

**Files:**
- Modify: `addon/addon.xml.template`, `scripts/write-addon-xml.mjs`, `scripts/package.mjs`, `scripts/kodi-rpc.mjs`
- Test: `tests/unit/scripts/addon-xml.test.ts`

**Interfaces:**
- Consumes: `addon/playlists.py` (Task 1).
- Produces: `callHelper(command: string, ...args: string[]): Promise<HelperReply-shaped object>` in
  `scripts/kodi-rpc.mjs`. It opens a WebSocket to `WS_URL`, sends `Addons.ExecuteAddon` with
  `params: [command, requestId, ...args]`, resolves with `params.data` of the first `Other.playlists`
  notification whose `data.request` matches, and rejects after 10 s.

- [ ] **Step 1: Write the failing test**

In `tests/unit/scripts/addon-xml.test.ts`, extend `fills in the version`:

```ts
expect(xml).toContain('<import addon="xbmc.python" version="3.0.0"/>');
expect(xml).toContain('<extension point="xbmc.python.script" library="playlists.py"/>');
expect(xml.indexOf('point="xbmc.webinterface"')).toBeLessThan(xml.indexOf('point="xbmc.python.script"'));
```

- [ ] **Step 2: Run it to verify it fails**

Run: `npx vitest run tests/unit/scripts/addon-xml.test.ts`
Expected: FAIL on the `xbmc.python` import.

- [ ] **Step 3: Implement**

Add the import and the extension point (after `xbmc.webinterface`) to the template.
`write-addon-xml.mjs` copies `addon/playlists.py` to `dist/playlists.py`. `package.mjs` adds
`'playlists.py'` to its required files. Add `callHelper` to `scripts/kodi-rpc.mjs`.

- [ ] **Step 4: Run the test to verify it passes**

Run: `npx vitest run tests/unit/scripts/addon-xml.test.ts`
Expected: PASS.

- [ ] **Step 5: Smoke check against the dockerized Kodi**

Run: `npm run build && docker restart musiccontrol-kodi-sample-1`, wait for Kodi, then
`node -e "import('./scripts/kodi-rpc.mjs').then(async ({ callHelper }) => { console.log(await callHelper('save', 'Probe', 'song:1')); console.log(await callHelper('read', 'Probe')); console.log(await callHelper('delete', 'Probe')); })"`
Expected: three replies with `ok: true`; the `read` reply has one entry whose `song.songid` is 1.
If `callHelper` times out, check that Kodi restarted after the build (the addon manifest is read only at
startup) and look for errors in `~/.kodi/temp/kodi.log` inside the container.

- [ ] **Step 6: Commit**

```bash
git add addon/addon.xml.template scripts/write-addon-xml.mjs scripts/package.mjs scripts/kodi-rpc.mjs tests/unit/scripts/addon-xml.test.ts
git commit -m "feat(addon): ship the playlist helper as a script extension"
```

### Task 3: Kodi API for the helper and the playlist folder

**Files:**
- Modify: `src/lib/kodi/api/types.ts`, `src/lib/kodi/api/api.ts`
- Test: `tests/unit/kodi/api/api.test.ts`

**Interfaces:**
- Produces (types.ts): `MUSICCONTROL_ADDON_ID = 'webinterface.musiccontrol'`,
  `MUSIC_PLAYLIST_DIR = 'special://profile/playlists/music/'`,
  `type KodiFileEntry = { file: string; filetype: 'file' | 'directory'; label: string }`,
  `type HelperErrorCode = 'not_found' | 'exists' | 'invalid_name' | 'unknown_song' | 'failed'`,
  `type HelperEntry = { file: string; song: KodiSong | null }`,
  `type HelperReply = { request: string; ok: true; changed: string[]; entries?: HelperEntry[] } | { request: string; ok: false; error: HelperErrorCode }`,
  notification `'Other.playlists': { sender: string; data: HelperReply }`.
- Produces (api.ts): `export const SONG_PROPERTIES` (now exported, unchanged),
  `executeAddon(addonid: string, params: readonly string[]): Promise<unknown>`,
  `getPlaylistFiles(): Promise<KodiFileEntry[]>`.

- [ ] **Step 1: Write the failing tests**

Add to the `cases` table:
`['executeAddon', (a) => a.executeAddon('webinterface.musiccontrol', ['read', 'r1', 'X']), 'Addons.ExecuteAddon', { addonid: 'webinterface.musiccontrol', params: ['read', 'r1', 'X'] }]`
and `['getPlaylistFiles', (a) => a.getPlaylistFiles(), 'Files.GetDirectory', { directory: 'special://profile/playlists/music/', media: 'music' }]`.
New tests:
- `getPlaylistFiles keeps .m3u files of both filetypes`: responder returns files `A.m3u` (directory),
  `B.M3U` (file), `notes.txt` (file); result has the two playlists in the given order.
- `getPlaylistFiles treats a missing folder as empty`: responder throws
  `new KodiRpcError('Files.GetDirectory', -32602, 'Invalid params.')`; result `[]`.
- `getPlaylistFiles rethrows other errors`: code `-32603` rejects.

- [ ] **Step 2: Run them to verify they fail**

Run: `npx vitest run tests/unit/kodi/api/api.test.ts`
Expected: FAIL, `a.executeAddon is not a function`.

- [ ] **Step 3: Implement the types and both methods**

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npx vitest run tests/unit/kodi/api/api.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/kodi/api tests/unit/kodi/api/api.test.ts
git commit -m "feat(kodi): addon execution and playlist folder listing"
```

### Task 4: Playlist names, entries and errors

**Files:**
- Create: `src/lib/playlists/types.ts`, `names.ts`, `mappers.ts`, `errors.ts`
- Test: `tests/unit/playlists/names.test.ts`, `tests/unit/playlists/mappers.test.ts`

**Interfaces:**
- Consumes: `HelperEntry`, `HelperErrorCode`, `MUSIC_PLAYLIST_DIR` (Task 3); `mapTrack`, `Track`.
- Produces:
  - types.ts: `type PlaylistEntry = { kind: 'track'; key: string; file: string; track: Track } | { kind: 'missing'; key: string; file: string; label: string }`;
    `type PlaylistDetail = { name: string; entries: PlaylistEntry[]; tracks: Track[]; totalDuration: number }`.
  - names.ts: `type NameProblem = 'empty' | 'separator' | 'dot' | 'taken'`;
    `validateName(name: string, existing: readonly string[], current?: string): NameProblem | null`
    (trims `name`; `current` is the playlist being renamed and is excluded from the `taken` check);
    `nameFromFile(file: string): string` (base name without a case-insensitive `.m3u`).
  - mappers.ts: `mapHelperEntries(entries: readonly HelperEntry[]): PlaylistEntry[]` with
    `key = \`${position}:${file}\``, a `track` entry when `song` is non-null (via `mapTrack`), otherwise
    `missing` with `label` = the file's base name; `toDetail(name: string, entries: readonly HelperEntry[]): PlaylistDetail`
    (`tracks` = the track entries' tracks in order, `totalDuration` = their summed duration).
  - errors.ts: `class PlaylistHelperError extends Error { readonly code: HelperErrorCode }`,
    `class PlaylistTimeoutError extends Error`, `class PlaylistTooLargeError extends Error`, each setting
    `name`.

- [ ] **Step 1: Write the failing tests**

names.test.ts:
- `refuses empty, separators and leading dots`: `validateName('  ', [])` is `'empty'`;
  `'a/b'` and `'a\\b'` are `'separator'`; `'.x'` is `'dot'`; `' Oma '` with `[]` is `null`.
- `refuses another playlist's name in any case`: `validateName('oma', ['Oma'])` is `'taken'`.
- `rename may change only the case`: `validateName('Oma', ['oma', 'Opa'], 'oma')` is `null`;
  `validateName('opa', ['oma', 'Opa'], 'oma')` is `'taken'`.
- `nameFromFile`: `'special://profile/playlists/music/Sonntagsfrühstück.m3u'` gives `'Sonntagsfrühstück'`;
  `'…/Nr. #1.M3U'` gives `'Nr. #1'`.

mappers.test.ts:
- `maps songs and missing files`: one song entry (shape of `KodiSong`, songid 3) and one
  `{ file: '/x/weg.mp3', song: null }` give a `track` entry with `track.id === 'k:3'` and a `missing` entry
  with `label: 'weg.mp3'`.
- `duplicate songs get distinct keys`: the same song twice gives keys `'0:/m/a.mp3'` and `'1:/m/a.mp3'`.
- `toDetail sums only available tracks`: two songs of 60 s and one missing file give `tracks.length === 2`
  and `totalDuration === 120`.

- [ ] **Step 2: Run them to verify they fail**

Run: `npx vitest run tests/unit/playlists`
Expected: FAIL, modules not found.

- [ ] **Step 3: Implement the four modules**

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npx vitest run tests/unit/playlists`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/playlists tests/unit/playlists
git commit -m "feat(playlists): names, entries and error types"
```

### Task 5: Recently edited playlists

**Files:**
- Create: `src/lib/playlists/recent-playlists.svelte.ts`
- Test: `tests/unit/playlists/recent-playlists.test.ts`

**Interfaces:**
- Produces: `RECENT_LIMIT = 3`; `class RecentPlaylists { names: readonly string[] ($state.raw, newest first); touch(name: string): void; rename(from: string, to: string): void; forget(name: string): void }`;
  `splitRecent(all: readonly string[], recent: readonly string[]): { recent: string[]; rest: string[] }`
  (`recent` keeps the remembered order and drops names missing from `all`; `rest` is `all` without them,
  in the order of `all`).

- [ ] **Step 1: Write the failing tests**

- `touch moves a name to the front and caps at three`: touch A, B, C, D, then B gives `['B', 'D', 'C']`.
- `rename keeps the position`: `['A', 'B']`, rename B to X gives `['A', 'X']`; renaming an unknown name
  changes nothing.
- `forget removes a name`.
- `drops remembered names that no longer exist`: `splitRecent(['A', 'C'], ['B', 'C'])` is
  `{ recent: ['C'], rest: ['A'] }`.
- `repeats no name`: every name of `all` appears exactly once across both groups.

- [ ] **Step 2: Run them to verify they fail**

Run: `npx vitest run tests/unit/playlists/recent-playlists.test.ts`
Expected: FAIL, module not found.

- [ ] **Step 3: Implement**

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npx vitest run tests/unit/playlists/recent-playlists.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/playlists/recent-playlists.svelte.ts tests/unit/playlists/recent-playlists.test.ts
git commit -m "feat(playlists): remember recently edited playlists"
```

### Task 6: PlaylistService

**Files:**
- Create: `src/lib/playlists/playlist-service.ts`
- Test: `tests/unit/playlists/playlist-service.test.ts`

**Interfaces:**
- Consumes: Tasks 3 to 5; `CommandQueue`; `songIdsOf` (`src/lib/playback/start-tracks.ts`).
- Produces:

```ts
export const REPLY_TIMEOUT_MS = 10_000;
export const MAX_REQUEST_BYTES = 60_000;
type Options = { recent: RecentPlaylists; timeoutMs?: number; requestId?: () => string };
export class PlaylistService {
  constructor(api: KodiApi, options: Options);
  /** Subscribes to helper broadcasts; returns the unsubscribe function. */
  start(): () => void;
  /** Listener for names changed by any device; returns the unsubscribe function. */
  onChange(listener: (names: readonly string[]) => void): () => void;
  list(): Promise<string[]>;                       // sorted with compareKeys (src/lib/library/sort.ts)
  get(name: string): Promise<PlaylistDetail>;
  create(name: string, tracks: readonly Track[]): Promise<void>;
  add(name: string, tracks: readonly Track[]): Promise<number>;
  remove(name: string, position: number): Promise<void>;
  move(name: string, from: number, to: number): Promise<void>;
  rename(from: string, to: string): Promise<void>;
  delete(name: string): Promise<void>;
}
```

Behaviour that the tests pin: every helper call subscribes to `Other.playlists` before sending
`Addons.ExecuteAddon` with `params: [command, id, ...args]`; it settles only on a reply from sender
`webinterface.musiccontrol` with its own `request` id. `create`, `add`, `remove`, `move`, `rename` and
`delete` run on one internal `CommandQueue`. Edits send `read` first, then `save` with `song:<songid>` for
track entries and `file:<path>` for missing ones. `add` drops songs already present and duplicates within
`tracks`. After a successful edit: `create`, `add` (when it added songs), `remove`, `move` call
`recent.touch(name)`; `rename` calls `recent.rename`; `delete` calls `recent.forget`. Every `ok` reply
with a non-empty `changed`, received while `start()` is active and whoever sent the request, calls the
`onChange` listeners once.

- [ ] **Step 1: Write the failing tests**

Set-up: a `FakeRpc` whose `Addons.ExecuteAddon` responder returns `'OK'` and, in a `queueMicrotask`,
emits `Other.playlists` with a reply computed by a small in-memory fake helper (a `Map<string, HelperEntry[]>`
of playlists that implements read/create/save/rename/delete like Task 1). `requestId` yields `'r1'`,
`'r2'`, …. Tests:

- `list returns sorted names`: folder files `B.m3u`, `a.m3u` give `['a', 'B']`.
- `get maps the read reply`: `toDetail` result for a two-song playlist.
- `get of a missing playlist rejects with not_found`: `PlaylistHelperError` with `code === 'not_found'`.
- `add appends new songs and skips present ones`: playlist with song 1; `add('P', [track(1), track(2), track(2)])`
  resolves `1`; the `save` params are `['save', 'r2', 'P', 'song:1', 'song:2']`.
- `add with nothing new sends no save and touches nothing`: resolves `0`; no `save` call; `recent.names` is `[]`.
- `serializes concurrent adds`: `Promise.all([add('P', [track(2)]), add('P', [track(3)])])` leaves the fake
  playlist with songs 1, 2, 3.
- `add to a missing playlist`: rejects with `not_found`; no `save` or `create` call is sent.
- `keeps entries that are not in the library`: a playlist with a missing file; `add` sends
  `'file:/x/weg.mp3'` in its place.
- `removes only the given occurrence`: songs 1, 2, 1; `remove('P', 2)` saves `song:1`, `song:2`.
- `move reorders`: songs 1, 2, 3; `move('P', 0, 2)` saves `song:2`, `song:3`, `song:1`.
- `create sends create and touches recent`: `recent.names` is `['P']` afterwards.
- `rename and delete update recent`: after create P, rename P to Q gives `['Q']`; delete Q gives `[]`.
- `failed edits leave recent alone`: an error reply to `save` rejects with `PlaylistHelperError` code
  `'failed'` and `recent.names` stays `[]`.
- `ignores replies with other request ids`: while `get('P')` waits, emit a reply for request `'other'`
  with `changed: ['X']`; the call stays pending until its own reply, and the `onChange` listener receives
  `['X']`.
- `ignores replies from other senders`.
- `rejects after the timeout`: with fake timers and a helper that never replies,
  `vi.advanceTimersByTimeAsync(10_000)` makes the call reject with `PlaylistTimeoutError`.
- `refuses oversized requests before sending`: `add` with 10 000 tracks rejects with
  `PlaylistTooLargeError`, and the only `ExecuteAddon` call is the `read`.
- `stop unsubscribes`: after the function returned by `start()` runs, broadcasts no longer reach
  `onChange` listeners.

- [ ] **Step 2: Run them to verify they fail**

Run: `npx vitest run tests/unit/playlists/playlist-service.test.ts`
Expected: FAIL, module not found.

- [ ] **Step 3: Implement `PlaylistService`**

The default `requestId` reads 8 bytes from `crypto.getRandomValues` and hex-encodes them. The size guard
measures `new TextEncoder().encode(JSON.stringify(params)).length`.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npx vitest run tests/unit/playlists/playlist-service.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/playlists/playlist-service.ts tests/unit/playlists/playlist-service.test.ts
git commit -m "feat(playlists): PlaylistService talks to the helper"
```

### Task 7: Routes and service wiring

**Files:**
- Modify: `src/lib/router/router.svelte.ts`, `src/app/services.ts`
- Create: `src/routes/on-visible.ts`
- Test: `tests/unit/router/router.test.ts`, `tests/unit/routes/on-visible.test.ts`

**Interfaces:**
- Produces (router): `Route` gains `{ name: 'playlists' }` and `{ name: 'playlist'; playlist: string }`;
  `hrefFor` gives `'#/playlists'` and `` `#/playlist/${encodeURIComponent(name)}` ``; `parseHash` maps
  `#/playlists` and `#/playlist/<encoded>` back, and `#/playlist/` without a name to `playlists`.
- Produces (`Services`): `playlistService: PlaylistService`, `playlists: CachedList<string>` (loads
  `playlistService.list()`), `recentPlaylists: RecentPlaylists`. `createServices` calls
  `playlistService.start()` and adds its stop function to `stops`; an `onChange` listener calls
  `playlists.refreshIfLoaded()`; `onVisibility` (when visible) and `connection.onConnected` also call it.
- Produces: `onVisible(win: Window, callback: () => void): () => void` (calls back on `visibilitychange`
  to visible; returns the remover).

- [ ] **Step 1: Write the failing tests**

Router: `round-trips playlist names` for `'Sonntagsfrühstück'`, `"Omas Hits & Co #1 100% ?"` and
`"Rock'n'Roll"` (`parseHash(hrefFor(route))` equals `route`); `#/playlist/` parses to `{ name: 'playlists' }`.
on-visible: fires on `visibilitychange` with `visibilityState === 'visible'`, not when hidden, and not
after removal.

- [ ] **Step 2: Run them to verify they fail**

Run: `npx vitest run tests/unit/router tests/unit/routes/on-visible.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement router changes, `onVisible`, and the wiring in `services.ts`**

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npm test && npm run check`
Expected: PASS, no type errors.

- [ ] **Step 5: Commit**

```bash
git add src/lib/router src/app/services.ts src/routes/on-visible.ts tests/unit
git commit -m "feat(playlists): routes and service wiring"
```

### Task 8: Extract drag-to-reorder from the queue list

A pure refactor so the playlist page can reuse the drag handling. Behaviour of the queue must not change.

**Files:**
- Create: `src/ui/drag-reorder.svelte.ts`
- Modify: `src/ui/QueueList.svelte`
- Test: `tests/component/QueueList.test.ts` (unchanged, must keep passing)

**Interfaces:**
- Produces:

```ts
export class DragReorder<Row extends { key: string }> {
  /** Must be constructed during component initialisation (installs window listeners via $effect). */
  constructor(options: {
    rows: () => readonly Row[];
    first: number;                      // lowest list position that can be dragged or dropped on
    disabled: () => boolean;
    onmove: (from: number, to: number) => void; // list positions
  });
  readonly shown: readonly Row[];        // rows in display order, with the dragged row at its drop position
  start(event: PointerEvent, key: string): void;
  isDragging(key: string): boolean;
  offset(key: string): string | undefined; // CSS transform for the dragged row
}
```

It keeps today's rules from `QueueList.svelte`: drag state follows the row key, a vanished or disabled
row cancels the drag, pointer capture plus window listeners, `dropIndex`/`moved` from `queue-list.ts`.
`QueueList` constructs it with `first: 1` and maps positions to Kodi indexes in `onmove` as today.

- [ ] **Step 1: Run the existing queue tests as the baseline**

Run: `npx vitest run tests/component/QueueList.test.ts`
Expected: PASS.

- [ ] **Step 2: Move the drag logic into `DragReorder` and use it in `QueueList.svelte`**

- [ ] **Step 3: Run the queue tests again**

Run: `npx vitest run tests/component/QueueList.test.ts && npm run check`
Expected: PASS, including the "rows changing underneath" cases.

- [ ] **Step 4: Commit**

```bash
git add src/ui/drag-reorder.svelte.ts src/ui/QueueList.svelte
git commit -m "refactor(ui): extract drag-to-reorder from QueueList"
```

### Task 9: UI building blocks

**Files:**
- Modify: `src/ui/action-sheet.ts`, `src/ui/ActionSheet.svelte`
- Create: `src/ui/NameDialog.svelte`, `src/ui/playlist-tracks.ts`, `src/ui/PlaylistTracks.svelte`
- Modify: `messages/de.json`, `messages/en.json` (`save`, `playlist_name_label`)
- Test: `tests/component/ActionSheet.test.ts`, `tests/component/NameDialog.test.ts`, `tests/component/PlaylistTracks.test.ts`

**Interfaces:**
- Produces:
  - `SheetAction` gains `group?: string`. `ActionSheet` renders a non-interactive heading before the first
    action of each group whose name differs from the previous action's group.
  - `NameDialog.svelte` props:
    `{ open: boolean; title: string; initial: string; error: string | null; onsubmit: (raw: string) => void; oncancel: () => void }`.
    A native `<dialog>` with one text field labelled `m.playlist_name_label()`, prefilled with `initial`;
    `error` is shown under the field and linked with `aria-describedby`; buttons `m.cancel()` and
    `m.save()`; Enter submits. Escape cancels without reaching the Now Playing listener (as in
    `ActionSheet`).
  - `playlist-tracks.ts`: `type PlaylistRow = { key: string; title: string; artist: string; duration: number; available: boolean }`.
  - `PlaylistTracks.svelte` props:
    `{ rows: readonly PlaylistRow[]; disabled?: boolean; playingKey?: string | null; onplay: (position: number) => void; onmore: (position: number) => void; onmove: (from: number, to: number) => void }`.
    Each row: a play button (title, artist, duration; disabled for unavailable rows), the ⋯ button
    (`m.more_actions()`, described by the title), and a drag handle using `DragReorder` with `first: 0`.

- [ ] **Step 1: Write the failing tests**

- ActionSheet `renders group headings once per group`: actions with groups `undefined, 'R', 'R', 'A'`
  show the headings `R` and `A` in order, and four buttons.
- NameDialog `submits the typed text`, `shows the error and links it to the field`, `cancel calls oncancel`.
- PlaylistTracks `plays a row by position`, `unavailable rows cannot be played but keep ⋯ and the handle`,
  `drags a row by its handle` (as in the QueueList drag test, from position 0 to 2 calls `onmove(0, 2)`),
  `⋯ reports the position`.

- [ ] **Step 2: Run them to verify they fail**

Run: `npx vitest run tests/component/ActionSheet.test.ts tests/component/NameDialog.test.ts tests/component/PlaylistTracks.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement** (invoke `modern-web-guidance` first: dialog with a form field, action sheet
  groups, drag list)

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npm test && npm run check && npm run lint`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/ui messages tests/component
git commit -m "feat(ui): name dialog, playlist rows and grouped action sheets"
```

### Task 10: Playlists tab and playlist page

**Files:**
- Create: `src/routes/playlist-view.ts`, `src/routes/playlist-command.ts`, `src/routes/PlaylistNameDialog.svelte`,
  `src/routes/Playlists.svelte`, `src/routes/Playlist.svelte`
- Modify: `src/App.svelte`, `messages/de.json`, `messages/en.json`
- Test: `tests/unit/routes/playlist-view.test.ts`, `tests/component/Playlist.test.ts`

**Interfaces:**
- Consumes: `Services.playlistService`, `playlists`, `connection`, `playback`, `queueService`, `router`
  (Task 7); `NameDialog`, `PlaylistTracks`, `ActionSheet` (Task 9); `validateName`, `PlaylistEntry`
  (Task 4); errors (Task 4).
- Produces:
  - playlist-view.ts: `playlistErrorMessage(error: unknown): string` (`PlaylistTooLargeError` gives
    `m.toast_playlist_too_large()`, `PlaylistHelperError` with `not_found` gives `m.playlist_gone()`,
    anything else `m.toast_playlist_failed()`); `nameProblemMessage(problem: NameProblem): string`;
    `playlistRows(entries: readonly PlaylistEntry[], notInLibrary: string): PlaylistRow[]` (missing
    entries get `title = label`, `artist = notInLibrary`, `available: false`);
    `trackIndexAt(entries: readonly PlaylistEntry[], position: number): number | null` (index into
    `PlaylistDetail.tracks`, `null` for a missing entry).
  - playlist-command.ts: `runPlaylistCommand<T>(action: () => Promise<T>): Promise<T | undefined>`; logs,
    shows `playlistErrorMessage(error)` as an error toast, never rejects.
  - `PlaylistNameDialog.svelte` props:
    `{ open: boolean; mode: 'create' | 'rename'; current?: string; onsubmit: (name: string) => void; oncancel: () => void }`.
    Loads `playlists` if needed, validates with `validateName(raw, playlists.items ?? [], current)`,
    shows `nameProblemMessage`, and calls `onsubmit` with the trimmed name only when valid.
  - `Playlists.svelte`: §4.1. `Playlist.svelte` (prop `name: string`): §4.2, header ⋯ actions
    Play next / Add to queue / Rename / Delete (delete confirmation is an `ActionSheet` titled
    `m.playlist_delete_confirm({ name })` with one action `m.playlist_delete()`), row ⋯ actions Play next /
    Add to queue / Move up / Move down / Remove from playlist. Reloads on mount, `onVisible`, reconnect
    and `playlistService.onChange` names containing `name`. After rename: `router.replace` to the new
    name. After delete: `router.replace({ name: 'playlists' })`.
  - App: fifth tab (`ListMusic`, `m.nav_playlists()`, after Interpreten), active for `playlists` and
    `playlist`; routes render the two screens. When `connection.mode === 'http'` both screens show only
    `m.playlists_need_websocket()`.

- [ ] **Step 1: Write the failing tests**

playlist-view.test.ts: the three message mappings; `playlistRows` for a track and a missing entry;
`trackIndexAt` for entries `[track, missing, track]` gives `0`, `null`, `1`.
Playlist.test.ts (component, with a stub services context in the style of the existing route tests):
`shows the gone message` when `get` rejects with `not_found`; `failed reorder shows the toast and
reloads` (a rejecting `move` leads to `toast_playlist_failed` and a second `get`).

- [ ] **Step 2: Run them to verify they fail**

Run: `npx vitest run tests/unit/routes/playlist-view.test.ts tests/component/Playlist.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement** (strings from the Strings table)

- [ ] **Step 4: Run the tests and check the screens by hand**

Run: `npm test && npm run check && npm run lint`, then `mise run dev` against the dockerized Kodi (rebuilt
and restarted as in Task 2): create a playlist from the tab, open it, see the empty state.
Expected: all PASS; the tab and page behave as in §4.1 and §4.2.

- [ ] **Step 5: Commit**

```bash
git add src/routes src/App.svelte messages tests
git commit -m "feat(playlists): Playlists tab and playlist page"
```

### Task 11: Add to playlist from the library

**Files:**
- Rename: `src/routes/QueueMenu.svelte` to `src/routes/TrackMenu.svelte` (type `QueueTarget` to `TrackMenuTarget`)
- Create: `src/routes/PlaylistPicker.svelte`
- Modify: `src/routes/Album.svelte`, `Artist.svelte`, `Search.svelte`, `messages/de.json`, `messages/en.json`
- Test: `tests/component/PlaylistPicker.test.ts`

**Interfaces:**
- Consumes: `playlistService`, `playlists`, `recentPlaylists` (Task 7); `splitRecent` (Task 5);
  `PlaylistNameDialog`, `runPlaylistCommand` (Task 10); `SheetAction.group` (Task 9).
- Produces: `TrackMenu.svelte` (props unchanged apart from the type name) with a third action
  `m.playlist_add()`, disabled unless connected over WebSocket, which opens `PlaylistPicker`.
  `PlaylistPicker.svelte` props `{ target: TrackMenuTarget | null; onclose: () => void }`: an
  `ActionSheet` titled `m.playlist_picker_title()` with `m.playlists_new_menu()` first, then the recent
  group (`m.playlist_recent()`) and the rest (`m.playlist_all()`) from `splitRecent`; without recent
  names, no groups. Choosing a playlist runs `add` and toasts `toast_playlist_added` or, for 0 added,
  `toast_playlist_already` (kind `info`); "New playlist…" opens `PlaylistNameDialog` (mode `create`) and
  runs `create` with the target's tracks.

- [ ] **Step 1: Write the failing test**

PlaylistPicker.test.ts: `lists recent playlists first without repeating them` (recent `['B']`, all
`['A', 'B', 'C']` gives buttons New playlist…, B, A, C and headings Zuletzt bearbeitet, Alle Playlists);
`without recent playlists there are no headings`; `reports songs already present` (`add` resolving 0
shows `Schon in „B“`).

- [ ] **Step 2: Run it to verify it fails**

Run: `npx vitest run tests/component/PlaylistPicker.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement the rename, the picker and the wiring**

- [ ] **Step 4: Run all checks**

Run: `npm test && npm run check && npm run lint`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/routes messages tests/component/PlaylistPicker.test.ts
git commit -m "feat(playlists): add songs to a playlist from the library"
```

### Task 12: End-to-end tests and rollout

**Files:**
- Create: `tests/e2e/playlists.spec.ts`
- Modify: `tests/e2e/global-setup.ts`, `docs/deploy.md`, `package.json` (version `0.5.0`),
  `docs/superpowers/specs/2026-12-14-playlists-design.md` (deviations)

**Interfaces:**
- Consumes: `callHelper`, `rpc` (`scripts/kodi-rpc.mjs`).

- [ ] **Step 1: Make the global setup check the helper**

`global-setup.ts` calls `Addons.GetAddonDetails` for `webinterface.musiccontrol` with
`properties: ['dependencies']` and throws "Rebuild and restart Kodi so it loads the playlist helper:
mise run build && mise run kodi:down && mise run kodi:up sample" unless the dependencies contain
`xbmc.python`.

- [ ] **Step 2: Write the E2E tests**

`test.beforeEach` deletes every playlist (`rpc('Files.GetDirectory', …)` then `callHelper('delete', name)`).
Tests, using the sample album "Zwei Seiten" and the song "Fernando" as `queue.spec.ts` does:
- `create a playlist from an album and open it`: album ⋯, Zur Playlist hinzufügen…, Neue Playlist…, name
  `Sonntagsfrühstück`, Speichern; toast `Zu „Sonntagsfrühstück“ hinzugefügt`; the Playlisten tab lists
  it; the page shows the album's five titles.
- `a playlist with one song opens and plays`: create from the "Fernando" search result; the page shows
  one title; Abspielen makes "Fernando" the playing song.
- `recent playlists come first and duplicates are skipped`: with playlists `Autofahrt` and
  `Sonntagsfrühstück`, add Fernando to `Sonntagsfrühstück`; the next picker lists it under
  "Zuletzt bearbeitet"; adding Fernando again shows `Schon in „Sonntagsfrühstück“`.
- `reorder, remove, rename and delete`: Nach unten, drag, Aus Playlist entfernen, then reload the page and
  see the order from Kodi; rename to `Frühstück`; delete returns to the tab without it.
- `another device sees changes without reloading`: a second `browser.newContext()` page shows the
  Playlisten tab; creating a playlist in the first page makes it appear in the second.

- [ ] **Step 3: Build, restart Kodi and run the E2E tests**

Run: `mise run build && mise run kodi:down && mise run kodi:up sample && mise run kodi:scan && mise run test:e2e:docker`
Expected: all specs PASS, including the existing ones.

- [ ] **Step 4: Rollout note, version, spec deviations**

`docs/deploy.md`: after updating to 0.5.0 install the zip once or restart Kodi after `mise run deploy`,
because Kodi reads the changed `addon.xml` only at startup. Bump `package.json` to `0.5.0`. Record in the
spec's §8 anything found during implementation that differs from the spec, and the `create` command added
in Task 1.

- [ ] **Step 5: Commit**

```bash
git add tests/e2e docs package.json package-lock.json
git commit -m "test(e2e): saved playlists; bump version to 0.5.0"
```

### After the last task

On the real Pi (spec §8): measure `read` and `save` for a playlist of a few hundred songs with
`KODI_WS_URL=ws://<pi>:9090/jsonrpc node -e "…callHelper…"` and confirm umlauts in names; adjust
`REPLY_TIMEOUT_MS` if needed and record the numbers in the spec.
