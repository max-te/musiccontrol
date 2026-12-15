# Streaming Playlist Read Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The playlist page shows every row as soon as the helper has read the file's paths, and fills in song
details in batches while the helper looks them up.

**Architecture:** The helper's `read` broadcasts progress messages marked `partial` before its unchanged final
reply. `PlaylistService` skips progress for plain calls, restarts its timeout on every message and, for `get`,
assembles progress into `PlaylistDetail` snapshots with `pending` entries. `DetailResource` lets a load publish
interim values, and the Playlist page shows them while gating every action until the read completes.

**Tech Stack:** Python 3 helper (pytest via uv), Svelte 5 runes, TypeScript, Vitest, Testing Library, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-15-streaming-playlist-read-design.md`

## Global Constraints

- `PROGRESS_BATCH = 25` entries per progress message.
- The final `read` reply is unchanged: `{ request, ok: true, changed: [], entries: [<all>] }` or `ok: false`.
- A message without `partial` is always the final one; every command except `read` sends exactly one message.
- The 10 s timeout (`REPLY_TIMEOUT_MS`) restarts on every message for the request id.
- New message `playlist_loading_entry`: de "Wird geladen…", en "Loading…".
- `src/routes/` and `src/ui/` must not import `src/lib/kodi` (lint-enforced); route code works on `PlaylistEntry`.
- Run Python through `uv run --with pytest pytest -q tests/addon`; do not weaken `pnpm-workspace.yaml`.
- Do not run `mise run build` while the end-to-end tests run: Kodi uses `dist/` as the addon directory.

## Review Focus

- A playlist that lists the same file twice: both rows keep distinct keys (`#0`, `#1`) and both fill in. Tests in Task 2 and Task 4.
- A final reply that arrives with no progress before it: `get` still resolves with the full detail. Test in Task 2.
- Progress for another request id: no snapshot, no timer restart. Test in Task 2.
- A reload of a complete list after a reorder: no row goes back to pending. Test in Task 4.
- A read that fails after progress was shown: the page shows the load error with Retry. Test in Task 3.

---

### Task 1: Helper sends progress; consumers skip it

**Files:**
- Modify: `addon/playlists.py`
- Modify: `src/lib/kodi/api/types.ts`
- Modify: `src/lib/playlists/playlist-service.ts`
- Modify: `scripts/kodi-rpc.mjs`
- Modify: `docs/superpowers/specs/2026-12-14-playlists-design.md`
- Test: `tests/addon/test_playlists.py`, `tests/unit/playlists/playlist-service.test.ts`

**Interfaces:**
- Produces (Python): `PROGRESS_BATCH = 25`; `read_entries(path: bytes, rpc, progress: Callable[[dict], None]) -> list[dict]`;
  `run_command(command, args, folder, rpc, progress: Callable[[dict], None]) -> dict`. `handle` builds `progress`
  so that it notifies `{"request": request, "ok": True, "partial": True, "changed": [], **body}`.
- Produces (TS): `export type HelperProgress = { request: string; ok: true; partial: true; changed: []; files?: string[]; offset?: number; entries?: HelperEntry[] }`;
  `KodiNotifications['Other.playlists']` becomes `HelperReply | HelperProgress`.

- [ ] **Step 1: Write the failing helper tests**

Add `run_all(folder, *argv, rpc=fake_rpc) -> list[dict]` next to `run`. Change `run` to return the last reply
and assert every earlier reply has `partial: True`. Add:

```python
def paths(count):
    return "".join(f"/x/{i}.mp3\n" for i in range(count))

def test_read_sends_paths_then_batches_then_final(tmp_path):
    write(tmp_path, "X", "#EXTM3U\n" + paths(26))
    replies = run_all(tmp_path, "read", "r1", "X")
    progress = {"request": "r1", "ok": True, "partial": True, "changed": []}
    assert replies[0] == {**progress, "files": [f"/x/{i}.mp3" for i in range(26)]}
    assert replies[1] == {**progress, "offset": 0, "entries": [{"file": f"/x/{i}.mp3", "song": None} for i in range(25)]}
    assert replies[2] == {**progress, "offset": 25, "entries": [{"file": "/x/25.mp3", "song": None}]}
    assert replies[3] == {"request": "r1", "ok": True, "changed": [], "entries": replies[1]["entries"] + replies[2]["entries"]}
    assert len(replies) == 4

def test_read_of_empty_playlist_sends_paths_then_final(tmp_path):
    write(tmp_path, "X", "#EXTM3U\n")
    assert run_all(tmp_path, "read", "r1", "X") == [
        {"request": "r1", "ok": True, "partial": True, "changed": [], "files": []},
        {"request": "r1", "ok": True, "changed": [], "entries": []},
    ]

def test_read_failure_after_progress_ends_with_failed(tmp_path):
    write(tmp_path, "X", "/x/0.mp3\n")

    def broken_rpc(method, params):
        raise RuntimeError("boom")

    replies = []
    playlists.handle(["read", "r1", "X"], str(tmp_path), broken_rpc, replies.append)
    assert replies == [
        {"request": "r1", "ok": True, "partial": True, "changed": [], "files": ["/x/0.mp3"]},
        {"request": "r1", "ok": False, "error": "failed"},
    ]

@pytest.mark.parametrize("argv", [["save", "r1", "X", "song:3"], ["create", "r1", "Y", "song:3"], ["rename", "r1", "X", "Z"], ["delete", "r1", "X"]])
def test_other_commands_send_one_reply(tmp_path, argv):
    write(tmp_path, "X", "#EXTM3U\n/x/0.mp3\n")
    assert len(run_all(tmp_path, *argv)) == 1
```

- [ ] **Step 2: Run them and see them fail**

Run: `uv run --with pytest pytest -q tests/addon`
Expected: the three new `read` tests FAIL (one reply only); the rest PASS.

- [ ] **Step 3: Implement progress in `addon/playlists.py`**

`read_entries` calls `progress({"files": files})` after `read_paths`, then `progress({"offset": start, "entries": batch})`
after every `PROGRESS_BATCH` lookups and after the last partial batch. `run_command` passes `progress` only to `read`.

- [ ] **Step 4: Run the helper tests**

Run: `uv run --with pytest pytest -q tests/addon`
Expected: all PASS.

- [ ] **Step 5: Write the failing service test**

In `playlist-service.test.ts`, add `it('resolves with the final read reply after progress')`: emit, for the
request id `r1`, a `HelperProgress` with `files: ['/m/1.mp3']` before the final reply; assert
`(await service.get('P')).entries` has one `track` entry.

- [ ] **Step 6: Run it and see it fail**

Run: `vp test run tests/unit/playlists/playlist-service.test.ts`
Expected: FAIL, `entries` is empty because `#call` resolved on the progress message.

- [ ] **Step 7: Skip progress in `#call`, add the types, skip progress in `callHelper`**

`#call` returns early on a message with `partial`. `callHelper` in `scripts/kodi-rpc.mjs` accepts only
`data?.request === request && !data.partial`. Add `HelperProgress` to `src/lib/kodi/api/types.ts`.

- [ ] **Step 8: Run the service tests and the playlists end-to-end spec**

Run: `vp test run tests/unit/playlists` then `mise run build && scripts/e2e-docker.sh tests/e2e/playlists.spec.ts`
Expected: all PASS (14 end-to-end tests).

- [ ] **Step 9: Point the saved playlists spec at the new design**

In §5.1 under `read`, add one sentence: "**Deviation – progress:** `read` sends progress messages before its
reply; see the [streaming read design](2026-12-15-streaming-playlist-read-design.md)."

- [ ] **Step 10: Commit**

```bash
git add addon/playlists.py src/lib/kodi/api/types.ts src/lib/playlists/playlist-service.ts scripts/kodi-rpc.mjs docs/superpowers/specs/2026-12-14-playlists-design.md tests/addon/test_playlists.py tests/unit/playlists/playlist-service.test.ts
git commit -m "feat(playlists): send read progress from the helper"
```

### Task 2: Service assembles progress into snapshots

**Files:**
- Modify: `src/lib/playlists/types.ts`, `src/lib/playlists/mappers.ts`, `src/lib/playlists/playlist-service.ts`
- Check: `src/routes/playlist-view.ts` compiles unchanged; its `missing` branch also covers `pending` until Task 4
- Test: `tests/unit/playlists/mappers.test.ts` (create if missing), `tests/unit/playlists/playlist-service.test.ts`

**Interfaces:**
- Consumes: `HelperProgress` (Task 1).
- Produces: `PlaylistEntry` gains `{ kind: 'pending'; key: string; file: string; label: string }`.
  `pendingEntries(files: readonly string[]): PlaylistEntry[]`;
  `fillEntries(entries: readonly PlaylistEntry[], offset: number, batch: readonly HelperEntry[]): PlaylistEntry[]`;
  `detailOf(name: string, entries: readonly PlaylistEntry[]): PlaylistDetail` (`toDetail` uses it);
  `PlaylistService.get(name: string, onProgress?: (detail: PlaylistDetail) => void): Promise<PlaylistDetail>`.

- [ ] **Step 1: Write the failing mapper tests**

- `pendingEntries(['/m/a.mp3', '/m/b.mp3', '/m/a.mp3'])` has kinds all `pending`, keys `['/m/a.mp3#0', '/m/b.mp3#0', '/m/a.mp3#1']`, labels from the base name.
- `fillEntries` of those with offset 1 and batch `[songEntry(2), songEntry(1)]` (files `/m/b.mp3`, `/m/a.mp3`) yields kinds `['pending', 'track', 'track']` and the same keys.
- A batch entry with `song: null` becomes `missing` with the same key.
- `detailOf` counts only `track` entries in `tracks` and `totalDuration`.

- [ ] **Step 2: Run them and see them fail**

Run: `vp test run tests/unit/playlists/mappers.test.ts`
Expected: FAIL, functions not exported.

- [ ] **Step 3: Implement the mappers and the `pending` kind**

`pendingEntries` and `mapHelperEntries` share one key rule (file plus occurrence). `fillEntries` keeps each
replaced entry's key.

- [ ] **Step 4: Run the mapper tests**

Run: `vp test run tests/unit/playlists/mappers.test.ts`
Expected: PASS.

- [ ] **Step 5: Write the failing service tests**

Make the test `FakeHelper` able to emit, for `read`, the paths message, batches of 25 and then the final reply
(an option on `setup`, off by default). Add:
- `it('reports progress as snapshots with pending entries')`: 26 entries; `onProgress` receives 3 snapshots; the first has 26 `pending` entries, the last has 26 `track` entries; `get` resolves with the final detail.
- `it('restarts the timeout on each progress message')`: fake timers, `timeoutMs: 100`; progress at 80 ms, final reply at 160 ms; `get` resolves.
- `it('ignores progress for another request')`: a progress message for `r9` calls no `onProgress`, and the call still times out at 100 ms with `PlaylistTimeoutError`.
- `it('resolves without progress')`: final reply only; `onProgress` never called.
- `it('add ignores progress')`: progress on; `add('P', [track(2)])` saves as before.
- `it('progress never reaches change listeners')`: progress on; a listener from `onChange` is not called during `get('P')`.

- [ ] **Step 6: Run them and see them fail**

Run: `vp test run tests/unit/playlists/playlist-service.test.ts`
Expected: the snapshot and timer tests FAIL.

- [ ] **Step 7: Implement progress in `PlaylistService`**

`#call(command, args, onProgress?: (progress: HelperProgress) => void)` restarts its timer on every message for
its request id and passes progress to `onProgress`. `get` keeps the entries so far, starting from
`pendingEntries(files)` and applying `fillEntries`, and calls its own `onProgress` with `detailOf(name, entries)`.

- [ ] **Step 8: Run the unit tests and checks**

Run: `vp test run tests/unit/playlists && vp check && mise run check`
Expected: all PASS, no errors.

- [ ] **Step 9: Commit**

```bash
git add src/lib/playlists tests/unit/playlists
git commit -m "feat(playlists): assemble read progress into snapshots"
```

### Task 3: DetailResource publishes interim values

**Files:**
- Modify: `src/routes/detail-resource.svelte.ts`
- Test: `tests/unit/routes/detail-resource.test.ts`

**Interfaces:**
- Produces: `new DetailResource<T>(load: (show: (partial: T) => void) => Promise<T>)`; `value` follows `show`
  while `loading` is true; `show` after the load settled is ignored. Existing callers that ignore `show` compile unchanged.

- [ ] **Step 1: Write the failing tests**

- `it('shows interim values while loading')`: the load calls `show('part')` and waits on a deferred; assert `value === 'part'` and `loading === true`; resolve with `'whole'`; assert `value === 'whole'`, `loading === false`.
- `it('ignores show after the load settled')`: keep the `show` function, call it after resolve; `value` stays the final value.
- `it('keeps the error after interim values')`: the load calls `show('part')` then rejects; assert `error` is set and `loading === false`.

- [ ] **Step 2: Run them and see them fail**

Run: `vp test run tests/unit/routes/detail-resource.test.ts`
Expected: the first two FAIL.

- [ ] **Step 3: Implement `show` in `DetailResource.load`**

- [ ] **Step 4: Run the tests**

Run: `vp test run tests/unit/routes/detail-resource.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/routes/detail-resource.svelte.ts tests/unit/routes/detail-resource.test.ts
git commit -m "feat(routes): let a detail load show interim values"
```

### Task 4: Playlist page shows pending rows

**Files:**
- Modify: `src/lib/playlists/mappers.ts`, `src/routes/Playlist.svelte`, `src/routes/playlist-view.ts`, `src/ui/PlaylistTracks.svelte` (marker style only if needed)
- Modify: `messages/de.json`, `messages/en.json`
- Test: `tests/unit/playlists/mappers.test.ts`, `tests/unit/routes/playlist-view.test.ts`, `tests/component/Playlist.test.ts`

**Interfaces:**
- Consumes: `PlaylistService.get(name, onProgress)` (Task 2), `DetailResource` with `show` (Task 3).
- Produces: `withKnown(entries: readonly PlaylistEntry[], previous: readonly PlaylistEntry[]): PlaylistEntry[]` in `mappers.ts`;
  `playlistRows(entries, notInLibrary: string, loading: string): PlaylistRow[]`.

- [ ] **Step 1: Write the failing unit tests**

- `withKnown`: pending `/m/a.mp3#0`, `/m/b.mp3#0`, `/m/a.mp3#1` with previous `[track a, missing c]` fills both `a` rows as `track` (keeping their pending keys) and leaves `b` pending.
- `playlistRows`: a `pending` entry gives `{ title: label, artist: 'Wird geladen…', duration: 0, available: false }`.

- [ ] **Step 2: Write the failing component tests**

In `Playlist.test.ts`, with `get` implemented as `(name, onProgress) => { onProgress?.(partial); return final.promise; }`:
- `it('shows pending rows and disables actions until the read completes')`: one `track` and two `pending` entries; three rows render; Play, Shuffle and every "Weitere Aktionen" button are disabled; after resolving, Play is enabled.
- `it('fills known songs at once on a reload')`: first load complete (Eins, Zwei, Drei); a broadcast reload sends progress with all three pending in the order Drei, Eins, Zwei; `shownTitles` is `['Drei', 'Eins', 'Zwei']` before the final reply.
- `it('does not show progress from a read that overlapped an edit')`: start a reload, move a row (edit pending), emit progress; the list shows the moved order, not the progress.

- [ ] **Step 3: Run them and see them fail**

Run: `vp test run tests/unit/playlists tests/unit/routes/playlist-view.test.ts tests/component/Playlist.test.ts`
Expected: the new tests FAIL.

- [ ] **Step 4: Implement**

- Add `playlist_loading_entry` to both message files.
- `readSettled` receives `show` and passes `playlistService.get(name, (snapshot) => ...)` progress to it only while
  `epoch === editEpoch && pendingSaves === 0`, as `detailOf(name, withKnown(snapshot.entries, previous))` with
  `previous` the entries shown when the read started. (Route code imports `withKnown` and `detailOf` from
  `src/lib/playlists/mappers`, which is allowed.)
- `const complete = $derived(entries.every((entry) => entry.kind !== 'pending'))` gates Play, Shuffle, the header menu,
  the `PlaylistTracks` `disabled` prop and the row actions. The header shows `formatDuration(totalDuration)` only when `complete`.

- [ ] **Step 5: Run the tests**

Run: `vp test run tests/unit/playlists tests/unit/routes/playlist-view.test.ts tests/component/Playlist.test.ts`
Expected: PASS.

- [ ] **Step 6: Run the whole checklist and the playlists end-to-end spec**

Run: `vp check && mise run check && mise run test`, then `mise run build && scripts/e2e-docker.sh tests/e2e/playlists.spec.ts`
Expected: no errors; all tests PASS; 14 end-to-end tests PASS.

- [ ] **Step 7: Commit**

```bash
git add src messages tests
git commit -m "feat(playlists): show pending rows while a playlist loads"
```
