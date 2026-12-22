# Desktop Layout Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Wide windows (desktop browsers, iPad in landscape) get a sidebar, a full player bar and a queue
beside the page. Phones keep their layout.

**Architecture:** `App.svelte` picks the shell from two media queries: tab bar and mini player, or sidebar,
player bar and queue panel. The page keeps scrolling in the window; the new bars are `position: fixed`, and
CSS variables reserve their space. The controls and the queue move out of `NowPlaying.svelte` into shared
components, so the sheet and the new bars run the same code.

**Tech Stack:** Svelte 5 (runes, `MediaQuery` from `svelte/reactivity`), TypeScript, Vitest with Testing
Library, Playwright (WebKit), Paraglide messages, Lucide icons.

**Spec:** `docs/superpowers/specs/2026-12-22-desktop-layout-design.md`

## Global Constraints

- Wide: `(min-width: 900px) and (min-height: 500px)`. Docked queue: `(min-width: 1200px) and (min-height: 500px)`.
- Sidebar 240 px, queue panel 360 px, player bar 104 px plus the bottom safe area.
- Window scrolling stays. No new scroll container around `<main>`, and no `transform`, `filter` or layout
  containment on `<main>` or its ancestors, because the A–Z scrubber inside it is `position: fixed`.
- Touch targets are at least 48 px (`--touch`). Nothing depends on hover.
- Components that call `getServices()` live in `src/routes/`; `src/ui/` takes props only. Neither imports
  `src/lib/kodi`.
- Messages go into both `messages/en.json` and `messages/de.json`. Tests run in German.
- Import icons from `@lucide/svelte/icons/<name>`. Use `motionMs()` for Svelte transition durations.
- Before each commit: `pnpm run lint`, `pnpm run check`, `pnpm test`. Commit subjects follow
  `<type>(<scope>): <subject>`, at most 50 characters.

## Review Focus

1. **A large phone in landscape (932 × 430)** is wider than 900 px. It must keep the tab bar. Test in Task 6.
2. **Escape in the "clear queue" confirmation inside the drawer** must close the confirmation, not the
   drawer. Test in Task 4.
3. **The window shrinks from docked to drawer width and grows again.** The queue must not cover the page
   unasked, and the stored choice must survive. Test in Task 4.
4. **A docked queue with nothing loaded.** It must say so, not show "Loading" forever. Test in Task 4.
5. **Very long titles and playlist names.** They are cut off and never widen the page. Test in Task 6.

---

### Task 1: Share the playback controls

A pure move. `tests/component/NowPlaying.test.ts` must pass without edits.

**Files:**
- Create: `src/routes/SeekBar.svelte`, `src/routes/TransportControls.svelte`, `src/routes/VolumeControls.svelte`
- Modify: `src/routes/NowPlaying.svelte`

**Interfaces:**
- Produces (all read `player`, `playback`, `connection`, `volumeControl` from `getServices()`):
  - `SeekBar` with props `{ active?: boolean }` (default `true`). Owns `now`, `preview`, `seekHold` and the
    250 ms timer. The timer runs only while `active`. Preview and hold reset when not `active` or disabled.
  - `TransportControls` without props: shuffle, previous, play/pause, next, repeat.
  - `VolumeControls` without props: mute, then slider or down/up buttons. Owns `volumeHold`.
  - Each uses `withErrorToast(action, m.toast_action_failed())`, and "disabled" keeps its present meaning
    (volume: not connected; the rest: not connected or no item).

- [ ] **Step 1:** Run `pnpm exec vitest run tests/component/NowPlaying.test.ts`. Expected: PASS (baseline).
- [ ] **Step 2:** Move markup, state and styles into the three components. `NowPlaying` renders
  `<SeekBar active={open} />`, `<TransportControls />` and `<VolumeControls />` in the same order.
- [ ] **Step 3:** Run the command of Step 1 again. Expected: PASS, test file unchanged.
- [ ] **Step 4:** Commit `refactor(now-playing): extract playback controls`.

### Task 2: Share the queue content

Also a pure move with unchanged `NowPlaying` tests.

**Files:**
- Create: `src/routes/QueueContent.svelte`, `src/routes/ClearQueueButton.svelte`
- Modify: `src/routes/NowPlaying.svelte`

**Interfaces:**
- Produces:
  - `QueueContent` with props `{ sectioned?: boolean }` (used from Task 4). Calls `queue.activate()` in an
    `$effect` for as long as it is mounted. Renders the error, loading and list states and "nothing after
    this". The scroll container stays with the parent.
  - `ClearQueueButton` without props: the `ListX` icon button and its confirming `ActionSheet`. Disabled when
    not connected, when no item is loaded, or when `queue.upcoming.length <= 1`.

- [ ] **Step 1:** Move the code. `NowPlaying` mounts `QueueContent` only while `showQueue` is true and an item
  is loaded, which replaces its own activation effect.
- [ ] **Step 2:** Run `pnpm exec vitest run tests/component/NowPlaying.test.ts tests/component/QueueList.test.ts`.
  Expected: PASS, both files unchanged.
- [ ] **Step 3:** Commit `refactor(queue): extract the queue content`.

### Task 3: Player bar

**Files:**
- Create: `src/ui/PlayingTrack.svelte`, `src/routes/PlayerBar.svelte`
- Modify: `src/ui/MiniPlayer.svelte`, `src/routes/SeekBar.svelte`, `src/routes/TransportControls.svelte`, `src/ui/tokens.css`,
  `src/App.svelte` and `src/ui/AlphabetScrubber.svelte` (token rename only)
- Test: `tests/component/PlayerBar.test.ts`

**Interfaces:**
- Consumes: the components from Task 1.
- Produces:
  - `PlayingTrack` (`src/ui`): props `{ title, artist, coverSrc?, placeholder, onopen }`. It is the `.open`
    button with the crossfading cover and text, moved from `MiniPlayer`, which now uses it. Keep the class
    names `open`, `title` and `artist`, because the e2e models use them.
  - `SeekBar` gains `inline?: boolean` (default `false`). Inline: elapsed time, slider and total duration in
    one row, instead of elapsed and remaining time below the slider.
  - `TransportControls` gains `compact?: boolean` (default `false`). Compact: all buttons size `m`, centred
    with a `--space-2` gap instead of spread out.
  - `PlayerBar` (`src/routes`): props `{ queueOpen: boolean; onopen: () => void; ontogglequeue: () => void }`.
    A `<section aria-label={m.now_playing()}>`; renders nothing without `player.item`.
  - Token rename `--miniplayer-height` to `--player-height` in all uses (64 px, unchanged).

- [ ] **Step 1: Write the failing tests** with `renderWithServices`. The item has the title "Dancing Queen" and
  the artist "ABBA"; the clock is `{ base: 30, at: Date.now(), playing: false, duration: 200 }`:

```ts
it('renders nothing while no item is loaded', …)
  expect(screen.queryByRole('region', { name: 'Läuft gerade' })).toBeNull();
it('shows elapsed time and total duration', …)
  expect(region).toHaveTextContent('0:30');
  expect(region).toHaveTextContent('3:20');
it('opens Now Playing from the track', …)      // click button /Dancing Queen/
  expect(onopen).toHaveBeenCalledOnce();
it('toggles the queue and shows its state', …) // queueOpen: true
  expect(queueButton).toHaveAttribute('aria-pressed', 'true');  // name 'Warteschlange'
  // after a click
  expect(ontogglequeue).toHaveBeenCalledOnce();
it('seeks, skips and sets the volume', …)
  expect(stub.playback.seek).toHaveBeenCalledExactlyOnceWith(90);
  expect(stub.playback.next).toHaveBeenCalledOnce();
  expect(stub.playback.setVolume).toHaveBeenCalledExactlyOnceWith(70);
```

- [ ] **Step 2:** Run `pnpm exec vitest run tests/component/PlayerBar.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3:** Implement. The bar is a grid of
  `minmax(0, 1fr) minmax(0, 560px) minmax(0, 1fr)`: track; `TransportControls compact` above `SeekBar inline`;
  queue button (`ListMusic`) and `VolumeControls` at the end, with the volume at most 200 px wide. Height
  `calc(var(--player-height) + var(--safe-bottom))`. Background and blur are those of `TabBar`.
- [ ] **Step 4:** Run `pnpm exec vitest run tests/component`. Expected: PASS, `MiniPlayer.test.ts` and
  `NowPlaying.test.ts` unchanged.
- [ ] **Step 5:** Commit `feat(player): add a full player bar`.

### Task 4: Queue panel

**Files:**
- Create: `src/ui/queue-panel.svelte.ts`, `src/routes/QueuePanel.svelte`
- Modify: `src/ui/QueueList.svelte`, `src/routes/QueueContent.svelte`, `messages/en.json`, `messages/de.json`
- Test: `tests/unit/ui/queue-panel.test.ts`, `tests/component/QueuePanel.test.ts`, `tests/component/QueueList.test.ts`

**Interfaces:**
- Consumes: `QueueContent` and `ClearQueueButton` from Task 2.
- Produces:
  - `QUEUE_PANEL_STORAGE_KEY = 'mc.queuePanel'`
  - `class QueuePanelState { constructor(storage: Storage, isDocked: () => boolean); get open(): boolean; toggle(): void; close(): void; closeDrawer(): void }`.
    Docked and drawer have separate open states. Docked is open unless the storage holds `'closed'`; opening
    it removes the key. The drawer starts closed and is never stored. `toggle` and `close` act on the
    current mode; `closeDrawer` acts on the drawer in either mode.
  - `QueuePanel` with props `{ docked: boolean; onclose: () => void }`: an `<aside aria-label={m.queue_title()}>`.
  - `QueueList` gains `sectioned?: boolean` (default `false`): an `<h3>` in its own `<li class="heading">`
    before the first row (`m.now_playing()`) and before the second (`m.queue_next_up()`).
  - Message `queue_next_up`: "Next up" / "Als Nächstes".

- [ ] **Step 1: Write the failing unit tests** (clear `localStorage` before each; `docked` is a `let`):

```ts
it('is open when docked and closed as a drawer', …)
  expect(new QueuePanelState(localStorage, () => true).open).toBe(true);
  expect(new QueuePanelState(localStorage, () => false).open).toBe(false);
it('remembers a closed docked panel', …)
  new QueuePanelState(localStorage, () => true).close();
  expect(new QueuePanelState(localStorage, () => true).open).toBe(false);
it('does not store the drawer', …)              // toggle() as drawer
  expect(localStorage.getItem(QUEUE_PANEL_STORAGE_KEY)).toBeNull();
it('starts closed as a drawer after shrinking, and is docked again after growing', …)
  const panel = new QueuePanelState(localStorage, () => docked); // docked = true
  docked = false; expect(panel.open).toBe(false);
  docked = true;  expect(panel.open).toBe(true);
```

- [ ] **Step 2: Write the failing component tests:**

```ts
// QueueList.test.ts, sectioned with the existing four rows
expect(screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual([
  'Läuft gerade', 'Als Nächstes']);
// sectioned with only the playing row: one heading, 'Läuft gerade'

// QueuePanel.test.ts
it('says that nothing is playing and leaves the queue alone', …)   // item: null
  expect(screen.getByText('Gerade läuft nichts.')).toBeVisible();
  expect(stub.queue.activate).not.toHaveBeenCalled();
it('mirrors the queue while mounted', …)                            // item loaded
  expect(stub.queue.active).toBe(true);  // after unmount(): false
it('jumps to a song', …)                                            // click /Song 2/
  expect(stub.queue.jumpTo).toHaveBeenCalledWith(1);
it('closes the drawer with Escape, but not the docked panel', …)    // keyDown on the close button
  expect(onclose).toHaveBeenCalledOnce();     // docked: false
  expect(onclose).not.toHaveBeenCalled();     // docked: true
it('keeps the drawer open when Escape closes the confirmation', …)  // keyDown inside the ActionSheet
  expect(onclose).not.toHaveBeenCalled();
```

- [ ] **Step 3:** Run the three test files. Expected: FAIL.
- [ ] **Step 4:** Implement. The panel is fixed to the right edge from the top safe area to
  `bottom: var(--player-inset)` and `var(--queue-panel-width)` wide (both from Task 6; use the fallbacks `0px`
  and `360px`). The header is an `<h2>`, `ClearQueueButton` and a close button (`m.close()`); the list
  below it scrolls with `overscroll-behavior: contain`. Docked: transparent with a left border. Drawer:
  `--color-surface` background and a shadow. The Escape handler sits on the `<aside>`, not on the window.
- [ ] **Step 5:** Run the three files again. Expected: PASS.
- [ ] **Step 6:** Commit `feat(queue): add a queue panel`.

### Task 5: Sidebar

**Files:**
- Create: `src/routes/Sidebar.svelte`, `src/routes/sidebar-current.ts`, `src/routes/CreatePlaylist.svelte`
- Modify: `src/routes/Playlists.svelte`
- Test: `tests/unit/routes/sidebar-current.test.ts`, `tests/component/Sidebar.test.ts`

**Interfaces:**
- Produces:
  - `CreatePlaylist` with props `{ open: boolean; onclose: () => void }`: the `PlaylistNameDialog` in `create`
    mode with the `create()` function moved from `Playlists.svelte`, which now uses it.
  - `currentHref(route: Route): string`: the `hrefFor` of the sidebar link to mark. `library` and `shelf`:
    `#/library`; `albums` and `album`: `#/albums`; `artists` and `artist`: `#/artists`; `search` and `genre`:
    `#/search`; `playlists`, `playlist` and `settings`: their own `hrefFor`.
  - `Sidebar` without props: one `<nav>`.

- [ ] **Step 1: Write the failing tests.** `sidebar-current.test.ts`: one `it.each` over the eleven route names
  with the results above; the playlist is `'Rock/Pop & Más'`, expecting `hrefFor` of the same route.
  `Sidebar.test.ts`:

```ts
it('links to every section and saved playlist', …)   // list → ['Morgen', 'Sonntag']
  expect((await links()).map((a) => a.textContent?.trim())).toEqual([
    'Mediathek', 'Suche', 'Alben', 'Interpreten', 'Playlisten', 'Morgen', 'Sonntag', 'Einstellungen']);
it('marks only the open playlist', …)                // route playlist 'Morgen'
  expect(screen.getByRole('link', { current: 'page' })).toHaveTextContent('Morgen');
it('keeps the search text in the search link', …)    // search.query = 'abba'
  expect(searchLink).toHaveAttribute('href', '#/search?q=abba');   // and it is marked on route search
it('hides playlists and the button without a live connection', …)  // mode 'http'
  expect(screen.queryByRole('button', { name: 'Neue Playlist' })).toBeNull();
  expect(screen.getByRole('link', { name: 'Playlisten' })).toBeVisible();
  expect(stub.playlistService.list).not.toHaveBeenCalled();
it('says when the playlists cannot be loaded', …)    // list rejects
  expect(await screen.findByText('Die Playlisten konnten nicht geladen werden.')).toBeVisible();
it('creates a playlist', …)                          // dialog steps as in Playlists.test.ts
  expect(stub.playlistService.create).toHaveBeenCalledExactlyOnceWith('Sonntag', []);
```

- [ ] **Step 2:** Run both files. Expected: FAIL.
- [ ] **Step 3:** Implement. Compare each link's route with `currentHref(router.route)`; the search link
  compares as `#/search` whatever its query. Icons: `Library`, `Search`, `Disc3`, `MicVocal`, `ListMusic`,
  `Settings`; saved playlists have none. Rows are 48 px high; names are cut off with an ellipsis, and the
  full name is in `title`. Section links and playlists scroll together; Settings is pinned below them.
  Fixed at the left edge, `var(--sidebar-width)` wide, `bottom: var(--player-inset)`, transparent with a
  right border.
- [ ] **Step 4:** Run `pnpm exec vitest run tests/component tests/unit/routes`. Expected: PASS,
  `Playlists.test.ts` unchanged.
- [ ] **Step 5:** Commit `feat(nav): add a sidebar`.

### Task 6: Assemble the wide shell

**Files:**
- Create: `src/ui/layout.ts`, `tests/e2e/desktop.spec.ts`
- Modify: `src/App.svelte`, `src/ui/tokens.css`, `src/ui/AlphabetScrubber.svelte`, `src/routes/Library.svelte`,
  `playwright.config.ts`, `tests/e2e/models/shell.ts`, `tests/e2e/models/app.ts`

**Interfaces:**
- Consumes: `Sidebar`, `PlayerBar`, `QueuePanel`, `QueuePanelState`.
- Produces:
  - `layout.ts`: `WIDE_QUERY` and `DOCKED_QUEUE_QUERY` with the values from Global Constraints.
  - Tokens in `:root`: `--sidebar-width: 0px`, `--queue-panel-width: 360px`, `--queue-inset: 0px` (space taken
    by the docked queue), `--player-inset: 0px` (height of the visible player bar). In the wide media query:
    `--sidebar-width: 240px`, `--tabbar-height: 0px`, `--player-height: 104px`. Existing formulas that use
    the last two then stay correct.
  - E2E models: `sidebar` (navigation, with links by name), `playerBar` (region "Läuft gerade", with
    `openButton`, `title`, `playButton`, `pauseButton`, `nextButton`, `queueButton`), `queuePanel` (role
    `complementary`, name "Warteschlange", with `closeButton`, `clearQueueButton` and the
    `ReorderableTrackList`).

- [ ] **Step 1: Write the failing e2e tests.** Add the project `desktop` (`devices['Desktop Safari']`, viewport
  1440 × 900, locale `de-DE`, `testMatch: ['desktop.spec.ts']`) and `testIgnore: ['desktop.spec.ts']` on
  `iphone`. Stop all players after each test, as `playback.spec.ts` does. Tests:

  - "sidebar and docked queue frame the page": on `/`, sidebar and queue panel are visible, the panel says
    "Gerade läuft nichts.", the `sections` links in `<main>` are hidden, and
    `document.documentElement.scrollWidth <= 1440`.
  - "browse while steering the queue": play "Come Together" from "Abbey Road"; the panel lists it as playing;
    open "Alben" in the sidebar; jump to the next song in the panel; the player bar shows that title and the
    URL is still `#/albums`.
  - "a closed queue stays closed after a reload": close; `<main>` gets wider; reload; the panel is hidden; the
    queue button in the player bar brings it back.
  - "going back restores the scroll position": viewport 1440 × 500; scroll `#/albums` to the end, open the
    last album, go back; `scrollY` is as before.
  - "the queue is a drawer below 1200 px": at 1100 × 800 with a song playing the panel is hidden; the queue
    button shows it, and the width of `<main>` does not change; Escape in the panel hides it.
  - "phones keep the tab bar": at 932 × 430 and at 375 × 667 the navigation has exactly 3 links and no
    complementary region is visible.
  - "long names do not widen the page": set the text of the player bar title and of one sidebar link to
    `'Ein sehr langer Titel '.repeat(6)`; the player bar and `scrollWidth` stay within the window, and the
    sidebar is 240 px wide.
  - "the A–Z scrubber is beside the queue": on `#/albums` the right edge of `.scrubber` is at most the left
    edge of the panel.

- [ ] **Step 2:** Run `pnpm run test:e2e:docker --project=desktop` (needs `pnpm run kodi:up sample` and
  `pnpm run kodi:scan`). Expected: FAIL, no sidebar.
- [ ] **Step 3: Implement the shell.**
  - Two `MediaQuery` objects in `App.svelte`, and `new QueuePanelState(localStorage, () => dockedQueue.current)`.
    An `$effect` calls `closeDrawer()` when `player.item` is null.
  - Not wide: today's markup. Wide: `Sidebar`, `PlayerBar` in `.bottom` (flies in by its own height), and
    `QueuePanel` while `open` (flies in from the right). `NowPlaying` stays outside this branch, so an open
    sheet survives a resize.
  - `main` gets `margin-left: var(--sidebar-width)` and `margin-right: var(--queue-inset)`. Follow the existing
    `html:has(main.with-player)` rule: in a wide window it also sets `--player-inset` to
    `calc(var(--player-height) + var(--safe-bottom))`; `html:has(main.with-docked-queue)` sets `--queue-inset`
    to `var(--queue-panel-width)`.
  - Sidebar and panel get their own `view-transition-name`, for the reason given at `.bottom`.
  - The scrubber adds `var(--queue-inset)` to its `right` offset.
  - `Library.svelte` hides `.sections` in the wide media query.
- [ ] **Step 4:** Run the command of Step 2. Expected: PASS.
- [ ] **Step 5:** Run `pnpm run test:e2e:docker`. Expected: PASS in all three projects, with
  `browse.spec.ts` and `playback.spec.ts` unchanged.
- [ ] **Step 6:** Commit `feat(layout): use the width of large windows`.

### Task 7: Tint, larger covers, documentation

**Files:**
- Modify: `src/App.svelte`, `src/ui/tokens.css`, `src/routes/AlbumShelf.svelte`, `src/routes/AlbumGrid.svelte`,
  `src/routes/Album.svelte`, `docs/deploy.md`
- Test: `tests/e2e/desktop.spec.ts`

**Interfaces:**
- Consumes: the wide media query in `tokens.css` and `ArtworkBackdrop` with its `--backdrop-scrim`.
- Produces: tokens `--page-gutter` (16 px, wide 32 px), `--shelf-tile` (120 px, wide 168 px), `--grid-tile`
  (130 px, wide 144 px).

- [ ] **Step 1: Write the failing e2e tests:** a shelf tile is 168 px wide at 1440 × 900; `#/albums` at
  1200 × 800 with the queue docked has three tiles in its first row; while a song plays, exactly one
  `.window-backdrop` is attached, and it is not inside `<main>`.
- [ ] **Step 2:** Run `pnpm run test:e2e:docker --project=desktop`. Expected: the new tests FAIL.
- [ ] **Step 3: Implement.**
  - Use the tokens for the tile sizes and, in place of `--space-4`, for the side padding of `main`, the
    negative margin, padding and scroll padding of the shelf row, and the side offsets of the album header
    backdrop. Vertical spacing stays.
  - Shelf rows: `scrollbar-width: thin` and a visible WebKit scrollbar under
    `@media (hover: hover) and (pointer: fine)`.
  - In the wide shell with an item loaded, render `ArtworkBackdrop` with the class `window-backdrop`
    (`position: fixed`, `--backdrop-scrim: linear-gradient(rgb(15 15 18 / 0.86), rgb(15 15 18 / 0.92))`)
    beside `<main>`, both in a wrapper with `isolation: isolate`. Without the wrapper, the background of
    `<body>` covers a layer with a negative `z-index`.
- [ ] **Step 4:** Run `pnpm run test:e2e:docker`. Expected: PASS in all projects.
- [ ] **Step 5:** Look at screenshots of Library, Albums, an album page and Settings at 1440 × 900 and at
  1100 × 800, with a song playing. Check that text is readable over the tint, that nothing is covered by the
  bars, and that the scrubber is free.
- [ ] **Step 6:** Add to the verification table in `docs/deploy.md`: "iPad in landscape" / "sidebar and player
  bar; the queue opens beside or over the page and reorders by touch".
- [ ] **Step 7:** Commit `feat(layout): tint the window, enlarge covers`.
