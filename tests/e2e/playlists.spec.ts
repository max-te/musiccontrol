import { callHelper, rpc } from '../../scripts/kodi-rpc.mjs';
import { expect, test } from './fixtures';
import { createApp, type AppModel } from './models/app';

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

async function createFromPicker(app: AppModel, name: string) {
  await app.playlistPicker.newPlaylistButton.click();
  await app.createPlaylistDialog.submit(name);
  await expect(app.toasts.toast(`Zu „${name}“ hinzugefügt`).locator).toBeVisible();
}

async function openPlaylistList(app: AppModel) {
  await app.tabBar.library.click();
  await app.library.sections.playlists.click();
}

async function openPlaylist(app: AppModel, name: string) {
  await openPlaylistList(app);
  await app.playlists.playlist(name).click();
  await expect(app.playlist(name).heading).toBeVisible();
}

/** Song titles in Kodi's music queue. */
async function queueTitles(): Promise<string[]> {
  const { items = [] } = (await rpc('Playlist.GetItems', {
    playlistid: 0,
    properties: ['title'],
  })) as { items?: { title: string }[] };
  return items.map((item) => item.title);
}

test('create a playlist from an album and open it', async ({ page, app }) => {
  await page.goto('/#/albums');
  await app.albums.grid.album('Zwei Seiten').click();
  await app.album('Zwei Seiten').headerMenu.openAndChoose('Zur Playlist hinzufügen…');
  await createFromPicker(app, 'Sonntagsfrühstück');

  await openPlaylistList(app);
  await expect(app.playlists.playlist('Sonntagsfrühstück').locator).toBeVisible();
  await openPlaylist(app, 'Sonntagsfrühstück');
  await expect.poll(() => app.playlist('Sonntagsfrühstück').tracks.titles()).toEqual(ZWEI_SEITEN);
});

test('a playlist with one song opens and plays', async ({ page, app }) => {
  await page.goto('/');
  await app.tabBar.search.click();
  await app.search.searchBox.fill('fern');
  await app.search.songsSection.song('Fernando').menu.openAndChoose('Zur Playlist hinzufügen…');
  await createFromPicker(app, 'Lieblingslied');

  await openPlaylist(app, 'Lieblingslied');
  const playlist = app.playlist('Lieblingslied');
  await expect.poll(() => playlist.tracks.titles()).toEqual(['Fernando']);
  await playlist.playButton.click();
  await expect(app.miniPlayer.locator).toContainText('Fernando');
});

test('recent playlists come first and duplicates are skipped', async ({ page, app }) => {
  await callHelper('create', 'Autofahrt');
  await callHelper('create', 'Sonntagsfrühstück');
  await page.goto('/');

  await app.tabBar.search.click();
  await app.search.searchBox.fill('fern');
  const fernandoMenu = app.search.songsSection.song('Fernando').menu;
  await fernandoMenu.openAndChoose('Zur Playlist hinzufügen…');
  // Nothing edited yet in this session: no group headings, sorted by name.
  await expect(app.playlistPicker.headings).toHaveCount(0);
  await expect(app.playlistPicker.items).toHaveText([
    'Neue Playlist…',
    'Autofahrt',
    'Sonntagsfrühstück',
  ]);
  await app.playlistPicker.choose('Sonntagsfrühstück');
  await expect(app.toasts.toast('Zu „Sonntagsfrühstück“ hinzugefügt').locator).toBeVisible();

  await fernandoMenu.openAndChoose('Zur Playlist hinzufügen…');
  await expect(app.playlistPicker.items).toHaveText([
    'Neue Playlist…',
    'Zuletzt bearbeitet',
    'Sonntagsfrühstück',
    'Alle Playlists',
    'Autofahrt',
  ]);
  await app.playlistPicker.choose('Sonntagsfrühstück');
  await expect(app.toasts.toast('Schon in „Sonntagsfrühstück“').locator).toBeVisible();
  expect(await storedTitles('Sonntagsfrühstück')).toEqual(['Fernando']);
});

test('reorder, remove, rename and delete', async ({ page, app }) => {
  await createZweiSeitenPlaylist('Sonntagsfrühstück');
  await page.goto('/');
  await openPlaylist(app, 'Sonntagsfrühstück');
  const playlist = app.playlist('Sonntagsfrühstück');
  await expect.poll(() => playlist.tracks.titles()).toEqual(ZWEI_SEITEN);

  // Move down: Erster Titel swaps with Zweiter Titel.
  await playlist.tracks.row('Erster Titel').menu.openAndChoose('Nach unten');
  const afterMove = [
    'Zweiter Titel',
    'Erster Titel',
    'Dritter Titel',
    'Vierter Titel',
    'Fünfter Titel',
  ];
  await expect.poll(() => playlist.tracks.titles()).toEqual(afterMove);
  await expect.poll(() => storedTitles('Sonntagsfrühstück')).toEqual(afterMove);

  // Drag Zweiter Titel down two rows by its handle.
  await playlist.tracks.row('Zweiter Titel').dragByRows(2);
  const afterDrag = [
    'Erster Titel',
    'Dritter Titel',
    'Zweiter Titel',
    'Vierter Titel',
    'Fünfter Titel',
  ];
  await expect.poll(() => playlist.tracks.titles()).toEqual(afterDrag);
  await expect.poll(() => storedTitles('Sonntagsfrühstück')).toEqual(afterDrag);

  await playlist.tracks.row('Vierter Titel').menu.openAndChoose('Aus Playlist entfernen');
  const afterRemove = ['Erster Titel', 'Dritter Titel', 'Zweiter Titel', 'Fünfter Titel'];
  await expect.poll(() => playlist.tracks.titles()).toEqual(afterRemove);
  await expect.poll(() => storedTitles('Sonntagsfrühstück')).toEqual(afterRemove);

  // The order after a reload comes from Kodi.
  await page.reload();
  await expect(playlist.heading).toBeVisible();
  await expect.poll(() => playlist.tracks.titles()).toEqual(afterRemove);

  // Playing fills Kodi's queue in the playlist's order; afterEach stops the player.
  await playlist.playButton.click();
  await expect.poll(() => queueTitles()).toEqual(afterRemove);

  await playlist.headerMenu.openAndChoose('Umbenennen');
  await expect(app.renamePlaylistDialog.nameField.locator).toHaveValue('Sonntagsfrühstück');
  await app.renamePlaylistDialog.submit('Frühstück');
  const renamed = app.playlist('Frühstück');
  await expect(renamed.heading).toBeVisible();
  await expect.poll(() => renamed.tracks.titles()).toEqual(afterRemove);

  await renamed.headerMenu.openAndChoose('Löschen');
  await renamed.deleteConfirm.confirmButton.click();
  await expect(app.playlists.heading).toBeVisible();
  await expect(app.playlists.emptyMessage).toBeVisible();
  await expect(app.playlists.playlist(/Frühstück/).locator).toHaveCount(0);
});

test('another device sees changes without reloading', async ({ page, app, browser }, testInfo) => {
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
    const otherApp = createApp(otherPage);
    await otherPage.goto('/');
    await openPlaylistList(otherApp);
    await expect(otherApp.playlists.emptyMessage).toBeVisible();

    await page.goto('/');
    await openPlaylistList(app);
    await app.playlists.newPlaylistButton.click();
    await app.createPlaylistDialog.submit('Autofahrt');
    await expect(app.playlists.playlist('Autofahrt').locator).toBeVisible();

    await expect(otherApp.playlists.playlist('Autofahrt').locator).toBeVisible();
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
