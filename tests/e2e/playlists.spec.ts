import { expect, test, type Locator, type Page } from '@playwright/test';
import { callHelper, rpc } from '../../scripts/kodi-rpc.mjs';

const ZWEI_SEITEN = [
  'Erster Titel',
  'Zweiter Titel',
  'Dritter Titel',
  'Vierter Titel',
  'Fünfter Titel',
];

/** Names of the playlist files Kodi has stored. */
async function storedNames(): Promise<string[]> {
  let files: { file: string }[] = [];
  try {
    ({ files = [] } = (await rpc('Files.GetDirectory', {
      directory: 'special://profile/playlists/music/',
      media: 'music',
    })) as { files?: { file: string }[] });
  } catch {
    // Kodi answers a missing folder with an error: no playlists.
  }
  return files.map(({ file }) => file.slice(file.lastIndexOf('/') + 1).replace(/\.m3u$/i, ''));
}

test.beforeEach(async () => {
  for (const name of await storedNames()) await callHelper('delete', name);
});

test.afterEach(async () => {
  const players = (await rpc('Player.GetActivePlayers')) as { playerid: number }[];
  for (const player of players) await rpc('Player.Stop', { playerid: player.playerid });
  await rpc('Playlist.Clear', { playlistid: 0 });
});

/** The songs of "Zwei Seiten" in album order, as helper arguments. */
async function zweiSeitenSongArgs(): Promise<string[]> {
  const { songs = [] } = (await rpc('AudioLibrary.GetSongs', {
    filter: { field: 'album', operator: 'is', value: 'Zwei Seiten' },
    properties: ['disc', 'track'],
  })) as { songs?: { songid: number; disc: number; track: number }[] };
  songs.sort((a, b) => a.disc - b.disc || a.track - b.track);
  expect(songs).toHaveLength(ZWEI_SEITEN.length);
  return songs.map((song) => `song:${song.songid}`);
}

/** Creates a playlist with the songs of "Zwei Seiten" in album order, bypassing the UI. */
async function createZweiSeitenPlaylist(name: string) {
  await callHelper('create', name, ...(await zweiSeitenSongArgs()));
}

/** Song titles as Kodi stores them in the playlist. */
async function storedTitles(name: string): Promise<string[]> {
  const reply = (await callHelper('read', name)) as {
    entries?: { song: { title: string } | null }[];
  };
  return (reply.entries ?? []).map((entry) => entry.song?.title ?? '');
}

async function openAlbumMenu(page: Page) {
  await page.goto('/#/albums');
  await page.getByRole('link', { name: /Zwei Seiten/ }).click();
  await page
    .getByRole('main')
    .locator('header')
    .getByRole('button', { name: 'Weitere Aktionen' })
    .click();
  return page.getByRole('dialog', { name: 'Zwei Seiten' });
}

async function openFernandoMenu(page: Page) {
  await page.getByRole('link', { name: 'Suche', exact: true }).click();
  await page.getByRole('searchbox').fill('fern');
  await page
    .getByRole('main')
    .getByRole('listitem')
    .filter({ hasText: 'Fernando' })
    .getByRole('button', { name: 'Weitere Aktionen' })
    .click();
  return page.getByRole('dialog', { name: 'Fernando' });
}

async function openPicker(page: Page, menu: Locator) {
  await menu.getByRole('button', { name: 'Zur Playlist hinzufügen…' }).click();
  return page.getByRole('dialog', { name: 'Zur Playlist hinzufügen' });
}

async function submitName(page: Page, dialogTitle: string, name: string) {
  const dialog = page.getByRole('dialog', { name: dialogTitle });
  await dialog.getByLabel('Name').fill(name);
  await dialog.getByRole('button', { name: 'Speichern' }).click();
}

async function createFromPicker(page: Page, picker: Locator, name: string) {
  await picker.getByRole('button', { name: 'Neue Playlist…' }).click();
  await submitName(page, 'Neue Playlist', name);
  await expect(page.getByText(`Zu „${name}“ hinzugefügt`)).toBeVisible();
}

async function openPlaylistList(page: Page) {
  await page.getByRole('navigation').getByRole('link', { name: 'Mediathek' }).click();
  await page.getByRole('main').getByRole('link', { name: 'Playlisten', exact: true }).click();
}

async function openPlaylist(page: Page, name: string) {
  await openPlaylistList(page);
  await page.getByRole('main').getByRole('link', { name, exact: true }).click();
  await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
}

/** Song titles in Kodi's music queue. */
async function queueTitles(): Promise<string[]> {
  const { items = [] } = (await rpc('Playlist.GetItems', {
    playlistid: 0,
    properties: ['title'],
  })) as { items?: { title: string }[] };
  return items.map((item) => item.title);
}

const trackTitles = (page: Page) => page.locator('ol.tracks li .title').allTextContents();

test('create a playlist from an album and open it', async ({ page }) => {
  const picker = await openPicker(page, await openAlbumMenu(page));
  await createFromPicker(page, picker, 'Sonntagsfrühstück');

  await openPlaylistList(page);
  await expect(
    page.getByRole('main').getByRole('link', { name: 'Sonntagsfrühstück', exact: true }),
  ).toBeVisible();
  await openPlaylist(page, 'Sonntagsfrühstück');
  await expect.poll(() => trackTitles(page)).toEqual(ZWEI_SEITEN);
});

test('a playlist with one song opens and plays', async ({ page }) => {
  await page.goto('/');
  const picker = await openPicker(page, await openFernandoMenu(page));
  await createFromPicker(page, picker, 'Lieblingslied');

  await openPlaylist(page, 'Lieblingslied');
  await expect.poll(() => trackTitles(page)).toEqual(['Fernando']);
  await page.getByRole('main').getByRole('button', { name: 'Abspielen' }).click();
  await expect(page.getByRole('region', { name: 'Läuft gerade' })).toContainText('Fernando');
});

test('recent playlists come first and duplicates are skipped', async ({ page }) => {
  await callHelper('create', 'Autofahrt');
  await callHelper('create', 'Sonntagsfrühstück');
  await page.goto('/');

  let picker = await openPicker(page, await openFernandoMenu(page));
  // Nothing edited yet in this session: no group headings, sorted by name.
  await expect(picker.getByRole('heading')).toHaveCount(0);
  await expect(picker.locator('li')).toHaveText([
    'Neue Playlist…',
    'Autofahrt',
    'Sonntagsfrühstück',
  ]);
  await picker.getByRole('button', { name: 'Sonntagsfrühstück' }).click();
  await expect(page.getByText('Zu „Sonntagsfrühstück“ hinzugefügt')).toBeVisible();

  picker = await openPicker(page, await openFernandoMenu(page));
  await expect(picker.locator('li')).toHaveText([
    'Neue Playlist…',
    'Zuletzt bearbeitet',
    'Sonntagsfrühstück',
    'Alle Playlists',
    'Autofahrt',
  ]);
  await picker.getByRole('button', { name: 'Sonntagsfrühstück' }).click();
  await expect(page.getByText('Schon in „Sonntagsfrühstück“')).toBeVisible();
  expect(await storedTitles('Sonntagsfrühstück')).toEqual(['Fernando']);
});

test('reorder, remove, rename and delete', async ({ page }) => {
  await createZweiSeitenPlaylist('Sonntagsfrühstück');
  await page.goto('/');
  await openPlaylist(page, 'Sonntagsfrühstück');
  await expect.poll(() => trackTitles(page)).toEqual(ZWEI_SEITEN);

  const rows = page.locator('ol.tracks li');
  const rowMenu = async (title: string) => {
    await rows.filter({ hasText: title }).getByRole('button', { name: 'Weitere Aktionen' }).click();
    return page.getByRole('dialog', { name: title });
  };

  // Move down: Erster Titel swaps with Zweiter Titel.
  await (await rowMenu('Erster Titel')).getByRole('button', { name: 'Nach unten' }).click();
  const afterMove = [
    'Zweiter Titel',
    'Erster Titel',
    'Dritter Titel',
    'Vierter Titel',
    'Fünfter Titel',
  ];
  await expect.poll(() => trackTitles(page)).toEqual(afterMove);
  await expect.poll(() => storedTitles('Sonntagsfrühstück')).toEqual(afterMove);

  // Drag Zweiter Titel down two rows by its handle.
  const handle = rows.filter({ hasText: 'Zweiter Titel' }).locator('.handle');
  const box = (await handle.boundingBox())!;
  const rowHeight = (await rows.nth(1).boundingBox())!.height;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  for (let step = 1; step <= 8; step++) await page.mouse.move(x, y + (step * 2 * rowHeight) / 8);
  await page.mouse.up();
  const afterDrag = [
    'Erster Titel',
    'Dritter Titel',
    'Zweiter Titel',
    'Vierter Titel',
    'Fünfter Titel',
  ];
  await expect.poll(() => trackTitles(page)).toEqual(afterDrag);
  await expect.poll(() => storedTitles('Sonntagsfrühstück')).toEqual(afterDrag);

  await (
    await rowMenu('Vierter Titel')
  )
    .getByRole('button', { name: 'Aus Playlist entfernen' })
    .click();
  const afterRemove = ['Erster Titel', 'Dritter Titel', 'Zweiter Titel', 'Fünfter Titel'];
  await expect.poll(() => trackTitles(page)).toEqual(afterRemove);
  await expect.poll(() => storedTitles('Sonntagsfrühstück')).toEqual(afterRemove);

  // The order after a reload comes from Kodi.
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Sonntagsfrühstück' })).toBeVisible();
  await expect.poll(() => trackTitles(page)).toEqual(afterRemove);

  // Playing fills Kodi's queue in the playlist's order; afterEach stops the player.
  await page.getByRole('main').getByRole('button', { name: 'Abspielen' }).click();
  await expect.poll(() => queueTitles()).toEqual(afterRemove);

  const header = page.getByRole('main').locator('header');
  await header.getByRole('button', { name: 'Weitere Aktionen' }).click();
  await page
    .getByRole('dialog', { name: 'Sonntagsfrühstück' })
    .getByRole('button', { name: 'Umbenennen' })
    .click();
  await expect(
    page.getByRole('dialog', { name: 'Playlist umbenennen' }).getByLabel('Name'),
  ).toHaveValue('Sonntagsfrühstück');
  await submitName(page, 'Playlist umbenennen', 'Frühstück');
  await expect(page.getByRole('heading', { name: 'Frühstück', exact: true })).toBeVisible();
  await expect.poll(() => trackTitles(page)).toEqual(afterRemove);

  await header.getByRole('button', { name: 'Weitere Aktionen' }).click();
  await page
    .getByRole('dialog', { name: 'Frühstück' })
    .getByRole('button', { name: 'Löschen' })
    .click();
  await page
    .getByRole('dialog', { name: '„Frühstück“ löschen?' })
    .getByRole('button', { name: 'Löschen' })
    .click();
  await expect(page.getByRole('heading', { name: 'Playlisten', exact: true })).toBeVisible();
  await expect(page.getByText('Noch keine Playlists')).toBeVisible();
  await expect(page.getByRole('main').getByRole('link', { name: /Frühstück/ })).toHaveCount(0);
});

test('another device sees changes without reloading', async ({ page, browser }, testInfo) => {
  const { baseURL, locale, viewport, userAgent, deviceScaleFactor, isMobile, hasTouch } =
    testInfo.project.use;
  const other = await browser.newContext({
    baseURL,
    locale,
    viewport,
    userAgent,
    deviceScaleFactor,
    isMobile,
    hasTouch,
  });
  try {
    const otherPage = await other.newPage();
    await otherPage.goto('/');
    await openPlaylistList(otherPage);
    await expect(otherPage.getByText('Noch keine Playlists')).toBeVisible();

    await page.goto('/');
    await openPlaylistList(page);
    await page.getByRole('button', { name: 'Neue Playlist' }).click();
    await submitName(page, 'Neue Playlist', 'Autofahrt');
    await expect(
      page.getByRole('main').getByRole('link', { name: 'Autofahrt', exact: true }),
    ).toBeVisible();

    await expect(
      otherPage.getByRole('main').getByRole('link', { name: 'Autofahrt', exact: true }),
    ).toBeVisible();
  } finally {
    await other.close();
  }
});

/** Creates, appends, reads, renames and deletes through the helper; Kodi re-parses every argument. */
async function roundTripName(name: string, renamed: string) {
  const songs = await zweiSeitenSongArgs();
  const rest = songs.slice(2);
  expect(await callHelper('create', name, ...songs.slice(0, 2))).toMatchObject({
    ok: true,
    changed: [name],
  });
  expect(await callHelper('append', name, ...rest)).toMatchObject({
    ok: true,
    changed: [name],
    added: rest.length,
  });
  expect(await storedTitles(name)).toEqual(ZWEI_SEITEN);
  expect(await storedNames()).toEqual([name]);
  expect(await callHelper('rename', name, renamed)).toMatchObject({
    ok: true,
    changed: [name, renamed],
  });
  expect(await storedNames()).toEqual([renamed]);
  expect(await callHelper('delete', renamed)).toMatchObject({ ok: true, changed: [renamed] });
  expect(await storedNames()).toEqual([]);
}

test('quotes and an ampersand in a name survive the helper', async () => {
  await roundTripName('Pop ("alt") & Omas Hits', '"Best of" Omas Hits & Co.');
});

// Kodi 21 splits ExecuteAddon arguments at commas, so the arguments travel percent-encoded.
test('a comma and a percent sign in a name survive the helper', async () => {
  await roundTripName('Rock, Pop ("alt") & Omas Hits', 'Rock, Pop 100% ("neu")');
});
