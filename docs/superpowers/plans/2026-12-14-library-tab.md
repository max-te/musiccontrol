# Library Tab Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Reduce the tab bar to Mediathek, Suche and Einstellungen, with a Library page that leads to
Alben, Interpreten and Playlisten.

**Architecture:** A new `library` route and page. The three section pages keep their routes and gain a
back arrow that returns to Library. The app shell's tab list shrinks to three. `TabBar.svelte` is
unchanged.

**Tech Stack:** Svelte 5, TypeScript, Paraglide messages, Vitest with Testing Library, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-14-library-tab-design.md`

## Global Constraints

- Existing `#/albums`, `#/artists`, `#/playlists` and all detail URLs keep parsing to the same routes.
- `#/`, an empty hash, and every hash `parseHash` does not recognise parse to `{ name: 'library' }`.
- Labels: `nav_library` is "Library" in `messages/en.json` and "Mediathek" in `messages/de.json`.
- Library tab icon: Lucide `Library` (`node_modules/@lucide/svelte/dist/icons/library.svelte`).
- The back arrow calls `history.back()` when `history.length > 1`, else navigates to the fallback route.
  This is the playlist page's existing behaviour.
- Tests run in German (`tests/setup.ts` sets `mc.locale` to `de`; Playwright uses `de-DE`).

## Review Focus

- Tapping the Mediathek tab from an album page, an artist page or a playlist page opens the Library
  page, not the last section. Covered by the e2e test in Task 4.
- A cold start on `#/albums` (bookmark, home-screen app) shows Albums with a working back arrow that
  falls back to Library. Covered by the BackButton test in Task 2 (`history.length === 1`).
- The Mediathek tab is marked `aria-current="page"` on album, artist and playlist detail pages. Covered
  by the e2e test in Task 4.
- The three tabs fit an iPhone SE without horizontal overflow. Covered by the existing test in
  `browse.spec.ts`, renamed and set to three tabs in Task 4.
- The offline card replaces the Library page as it does other pages. No test; the shell's
  `showOffline` check is route-independent and stays untouched.

---

### Task 1: Library route

**Files:**
- Modify: `src/lib/router/router.svelte.ts`
- Test: `tests/unit/router/router.test.ts`

**Interfaces:**
- Produces: `Route` gains `{ name: 'library' }`. `hrefFor({ name: 'library' })` returns `'#/library'`.
  `parseHash` returns `{ name: 'library' }` for `#/library` and for every fallback case.

- [ ] **Step 1: Update the `parseHash` table and add a round-trip test**

In the `it.each` table of `describe('parseHash')`, change these expectations:

```ts
['', { name: 'library' }],
['#/', { name: 'library' }],
['#/album/garbage', { name: 'library' }],
['#/artists/x', { name: 'library' }],
['#/nope', { name: 'library' }],
```

and add the row `['#/library', { name: 'library' }]`. In `describe('hrefFor')` add:

```ts
it('encodes the library route', () => {
  expect(hrefFor({ name: 'library' })).toBe('#/library');
  expect(parseHash(hrefFor({ name: 'library' }))).toEqual({ name: 'library' });
});
```

- [ ] **Step 2: Run the router tests and see them fail**

Run: `npx vitest run tests/unit/router/router.test.ts`
Expected: FAIL. The fallback rows report `{ name: 'albums' }`, and the type check rejects `'library'`.

- [ ] **Step 3: Add the route**

In `router.svelte.ts`: add `| { name: 'library' }` to `Route`, parse `library` in the no-id branch,
return `{ name: 'library' }` as the final fallback of `parseHash`, add the `'library'` case to
`hrefFor`, and change the `Router` field's initial value to `{ name: 'library' }`.

- [ ] **Step 4: Run the router tests and see them pass**

Run: `npx vitest run tests/unit/router/router.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/router/router.svelte.ts tests/unit/router/router.test.ts
git commit -m "feat(router): add library route as the fallback"
```

At this point the shell still renders Albums for the `library` route through its `{:else}` branch,
so the app keeps working.

### Task 2: Shared back button

**Files:**
- Create: `src/routes/BackButton.svelte`
- Modify: `src/routes/Playlist.svelte`
- Test: `tests/component/BackButton.test.ts`

**Interfaces:**
- Consumes: `Route` from Task 1; `router` from `getServices()`.
- Produces: `BackButton.svelte` with props `{ fallback: Route }`. It renders an `IconButton` labelled
  `m.back()` ("Zurück") holding `ChevronLeft`.

- [ ] **Step 1: Write the failing component test**

Render with `renderWithServices(stubServices(), BackButton, { fallback: { name: 'library' } })`.

- `it('navigates to the fallback when there is no history')`: jsdom starts with `history.length === 1`.
  Click the button named "Zurück". Expect `stub.router.navigate` called exactly once with
  `{ name: 'library' }`.
- `it('goes back when there is history')`: call `history.pushState(null, '', '#/albums')` first and
  `vi.spyOn(history, 'back')`. Click. Expect `history.back` called once and `stub.router.navigate` not
  called. Restore the spy in `afterEach`.

- [ ] **Step 2: Run it and see it fail**

Run: `npx vitest run tests/component/BackButton.test.ts`
Expected: FAIL, because `src/routes/BackButton.svelte` does not exist.

- [ ] **Step 3: Create `BackButton.svelte`**

Move the `back()` function from `Playlist.svelte` into it, with `fallback` in place of the hard-coded
`{ name: 'playlists' }`.

- [ ] **Step 4: Use it in `Playlist.svelte`**

Replace the `IconButton` in `.topbar` with `<BackButton fallback={{ name: 'playlists' }} />`. Delete the
local `back()` and any import it alone used (`ChevronLeft`; `IconButton` stays if other buttons use it).

- [ ] **Step 5: Run the component tests**

Run: `npx vitest run tests/component`
Expected: PASS, including the unchanged `Playlist.test.ts`.

- [ ] **Step 6: Commit**

```bash
git add src/routes/BackButton.svelte src/routes/Playlist.svelte tests/component/BackButton.test.ts
git commit -m "refactor(routes): extract the back button"
```

### Task 3: Library page

**Files:**
- Create: `src/routes/Library.svelte`
- Modify: `messages/en.json`, `messages/de.json`
- Test: `tests/component/Library.test.ts`

**Interfaces:**
- Consumes: `hrefFor` from Task 1.
- Produces: `Library.svelte`, no props. Message key `nav_library`.

- [ ] **Step 1: Write the failing component test**

`render(Library)` with no services. One test, `it('links to the three sections')`:

```ts
expect(screen.getByRole('heading', { level: 1, name: 'Mediathek' })).toBeVisible();
expect(screen.getByRole('link', { name: 'Alben' })).toHaveAttribute('href', '#/albums');
expect(screen.getByRole('link', { name: 'Interpreten' })).toHaveAttribute('href', '#/artists');
expect(screen.getByRole('link', { name: 'Playlisten' })).toHaveAttribute('href', '#/playlists');
expect(screen.getAllByRole('link')).toHaveLength(3);
```

- [ ] **Step 2: Run it and see it fail**

Run: `npx vitest run tests/component/Library.test.ts`
Expected: FAIL, because `src/routes/Library.svelte` does not exist.

- [ ] **Step 3: Add the message key**

Add `"nav_library": "Library"` to `messages/en.json` and `"nav_library": "Mediathek"` to
`messages/de.json`, next to `nav_playlists`.

- [ ] **Step 4: Create `Library.svelte`**

An `<h1>{m.nav_library()}</h1>` and a `<ul class="list">` of three `<a class="row">` links, in the order
Alben (`Disc3`), Interpreten (`MicVocal`), Playlisten (`ListMusic`). Each row is icon, label
(`m.nav_albums()`, `m.nav_artists()`, `m.nav_playlists()`) and `ChevronRight`; the icons are
`aria-hidden`. Copy the `.list`, `.row` and `.name` styles and the `h1` style from `Playlists.svelte`.

- [ ] **Step 5: Run it and see it pass**

Run: `npx vitest run tests/component/Library.test.ts`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add src/routes/Library.svelte messages/en.json messages/de.json tests/component/Library.test.ts
git commit -m "feat(library): add the library page"
```

### Task 4: Three tabs and back arrows

**Files:**
- Create: `src/routes/LibrarySectionTitle.svelte`
- Modify: `src/App.svelte`, `src/routes/Albums.svelte`, `src/routes/Artists.svelte`,
  `src/routes/Playlists.svelte`, `docs/deploy.md`
- Modify tests: `tests/e2e/browse.spec.ts`, `tests/e2e/connection.spec.ts`,
  `tests/e2e/playback.spec.ts`, `tests/e2e/queue.spec.ts`, `tests/e2e/mirror.spec.ts`,
  `tests/e2e/playlists.spec.ts`. The new e2e tests go into `browse.spec.ts`, because
  `tests/e2e/library.spec.ts` covers library maintenance.

**Interfaces:**
- Consumes: `library` route (Task 1), `BackButton` (Task 2), `Library.svelte` and `nav_library`
  (Task 3).
- Produces: `LibrarySectionTitle.svelte` with props `{ title: string }`. It renders
  `<BackButton fallback={{ name: 'library' }} />` and `<h1>{title}</h1>` side by side, vertically
  centred, gap `var(--space-2)`, with the `h1` style the sections use today (`margin: 0;
  font-size: var(--text-xl)`).

- [ ] **Step 1: Write the failing e2e tests in `browse.spec.ts`**

```ts
test('the app opens on the library page and each row leads to its section', async ({ page }) => {
  await page.goto('/');
  const main = page.getByRole('main');
  await expect(page.getByRole('heading', { level: 1, name: 'Mediathek' })).toBeVisible();
  for (const section of ['Alben', 'Interpreten', 'Playlisten']) {
    await main.getByRole('link', { name: section, exact: true }).click();
    await expect(page.getByRole('heading', { level: 1, name: section })).toBeVisible();
    await main.getByRole('button', { name: 'Zurück' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Mediathek' })).toBeVisible();
  }
});

test('the library tab stays lit on detail pages and returns to the library page', async ({ page }) => {
  await page.goto('/#/albums');
  await page.getByRole('link', { name: /Arrival/ }).click();
  const tab = page.getByRole('navigation').getByRole('link', { name: 'Mediathek' });
  await expect(tab).toHaveAttribute('aria-current', 'page');
  await tab.click();
  await expect(page.getByRole('heading', { level: 1, name: 'Mediathek' })).toBeVisible();
});
```

In the overflow test, rename `'the five tabs fit …'` to `'the three tabs fit …'` and set
`toHaveCount(3)`.

- [ ] **Step 2: Point tests that expect the album grid at `#/albums`**

Change `page.goto('/')` or `page.goto('/#/')` to `page.goto('/#/albums')` at `browse.spec.ts:43` and
`:92`, `connection.spec.ts:11`, `playback.spec.ts:11` and `:64`, `queue.spec.ts:11`,
`mirror.spec.ts:43`, and in `openAlbumMenu` of `playlists.spec.ts`. The other `goto('/')` calls in
`playlists.spec.ts` continue through the Suche tab or `openPlaylist`, so they stay.

- [ ] **Step 3: Route Playlisten taps through Mediathek in `playlists.spec.ts`**

Add a helper and use it at the four places that click the Playlisten tab (lines 101, 121, 273, 277):

```ts
async function openPlaylistList(page: Page) {
  await page.getByRole('navigation').getByRole('link', { name: 'Mediathek' }).click();
  await page.getByRole('main').getByRole('link', { name: 'Playlisten', exact: true }).click();
}
```

- [ ] **Step 4: Build and run the e2e suite and see the new tests fail**

Run: `mise run build && mise run kodi:down && mise run kodi:up sample && mise run kodi:scan && mise run test:e2e:docker`
Expected: the two new tests and the three-tab test FAIL; the rest PASS. Save the output to a log file
in the scratchpad and read failures from it.

- [ ] **Step 5: Wire the shell in `App.svelte`**

- `tabs`: three entries. Mediathek: `href: hrefFor({ name: 'library' })`, `label: m.nav_library()`,
  icon `Library` from `@lucide/svelte` (import it as `LibraryIcon`, because `Library` is the route
  component), active for `library`, `albums`, `album`, `artists`, `artist`, `playlists`, `playlist`.
  Then Suche and Einstellungen as today.
- Routes: add `{:else if route.name === 'albums'} <Albums />`; the `{:else}` branch renders
  `<Library />`.
- Remove icon imports that are now unused (`Disc3`, `MicVocal`, `ListMusic`).

- [ ] **Step 6: Add the back arrow to the three sections**

Create `LibrarySectionTitle.svelte` as in Interfaces. In `Albums.svelte` and `Playlists.svelte`,
replace the `<h1>` inside `<header>` with `<LibrarySectionTitle title={…} />` and delete their `h1`
style. In `Artists.svelte`, replace the bare `<h1>` likewise and keep a `var(--space-4)` gap below it.

- [ ] **Step 7: Fix the wording in `docs/deploy.md`**

Line 32: "the Playlisten tab" becomes "the Playlisten page".

- [ ] **Step 8: Run every check**

Run: `mise run check && mise run lint && mise run test`
Expected: all PASS.

Run the e2e command from Step 4 again.
Expected: all PASS on both the `iphone` and `ipad` projects.

- [ ] **Step 9: Commit**

Commit the e2e changes first, then the feature, so each commit is one concern:

```bash
git add tests/e2e
git commit -m "test(e2e): reach sections through the library page"
git add src/App.svelte src/routes/LibrarySectionTitle.svelte src/routes/Albums.svelte \
  src/routes/Artists.svelte src/routes/Playlists.svelte docs/deploy.md
git commit -m "feat(library): three tabs with a library page"
```
