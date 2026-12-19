import { expect, test } from '@playwright/test';
import { rpc } from '../../scripts/kodi-rpc.mjs';

test.afterEach(async () => {
  const players = (await rpc('Player.GetActivePlayers')) as { playerid: number }[];
  for (const player of players) await rpc('Player.Stop', { playerid: player.playerid });
});

test('search finds a sampler song and plays it in its album', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', { name: 'Suche', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Genres' })).toBeVisible();

  await page.getByRole('searchbox').fill('fern');
  await expect(page).toHaveURL(/#\/search\?q=fern$/);
  const song = page.getByRole('main').getByRole('button', { name: /Fernando/ });
  await song.click();

  const mini = page.getByRole('region', { name: 'Läuft gerade' });
  await expect(mini).toContainText('Fernando');

  // Album context: "Next" continues with the following Kuschelrock track.
  await mini.getByRole('button', { name: /Fernando/ }).click();
  const sheet = page.getByRole('dialog', { name: 'Läuft gerade' });
  await sheet.getByRole('button', { name: 'Nächster Titel' }).click();
  await expect(sheet.getByRole('heading', { name: 'Wind of Change' })).toBeVisible();
});

test('artist page separates own albums from songs on samplers', async ({ page }) => {
  await page.goto('/#/artists');
  await page.getByRole('link', { name: /^abba$/i }).click();
  await expect(page.getByRole('heading', { level: 1, name: /^abba$/i })).toBeVisible();

  await expect(page.getByRole('heading', { name: 'Alben' })).toBeVisible();
  await expect(page.getByRole('link', { name: /Arrival/ })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Enthalten auf' })).toBeVisible();
  await expect(page.getByRole('main').getByRole('button', { name: /Fernando/ })).toBeVisible();
});

test('album and Now Playing link to the artist page', async ({ page }) => {
  const artistHeading = page.getByRole('heading', { level: 1, name: /^abba$/i });

  await page.goto('/#/albums');
  await page.getByRole('link', { name: /Arrival/ }).click();
  await page.getByRole('main').getByRole('button', { name: 'ABBA', exact: true }).click();
  await expect(artistHeading).toBeVisible();

  // On a sampler, Now Playing links the song artist, not "Various Artists".
  await page.goto('/#/search?q=fern');
  await page
    .getByRole('main')
    .getByRole('button', { name: /Fernando/ })
    .click();
  const mini = page.getByRole('region', { name: 'Läuft gerade' });
  await mini.getByRole('button', { name: /Fernando/ }).click();
  const sheet = page.getByRole('dialog', { name: 'Läuft gerade' });
  await sheet.getByRole('button', { name: 'ABBA', exact: true }).click();
  await expect(sheet).toBeHidden();
  await expect(artistHeading).toBeVisible();
});

test('genre tile opens the albums of that genre', async ({ page }) => {
  await page.goto('/#/search');
  await page.getByRole('link', { name: 'Liedermacher', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Liedermacher' })).toBeVisible();
  await expect(page.getByRole('link', { name: /Über den Wolken/ })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Suche', exact: true })).toHaveAttribute(
    'aria-current',
    'page',
  );
});

test('the three tabs fit an iPhone SE without horizontal overflow', async ({ page }) => {
  await page.goto('/#/search?q=ab');
  await expect(page.getByRole('heading', { name: 'Interpreten' })).toBeVisible();
  const width = page.viewportSize()!.width;
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
    width,
  );
  // The tab bar is position: fixed and so does not count in scrollWidth; check each tab's box.
  const tabs = page.getByRole('navigation').getByRole('link');
  await expect(tabs).toHaveCount(3);
  for (const tab of await tabs.all()) {
    const box = (await tab.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(width);
  }
});

test('an album opens at the top and going back returns to the scrolled grid', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 420 });
  await page.goto('/#/albums');
  const tile = page.getByRole('link', { name: /Zwei Seiten/ });
  await expect(tile).toBeAttached();
  // Mobile WebKit has no mouse wheel; scrollTo fires the same scroll events as a swipe.
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  // click() may scroll the tile into view first, so note the position at the moment of the tap.
  await page.evaluate(() =>
    window.addEventListener('click', () => (document.body.dataset.leftAt = String(scrollY)), {
      capture: true,
      once: true,
    }),
  );

  await tile.click();
  await expect(page.getByRole('heading', { level: 1, name: 'Zwei Seiten' })).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
  const leftAt = Number(await page.evaluate(() => document.body.dataset.leftAt));
  expect(leftAt).toBeGreaterThan(200);

  await page.goBack();
  await expect(tile).toBeVisible();
  await expect.poll(() => page.evaluate(() => Math.round(window.scrollY))).toBe(Math.round(leftAt));
});

test('the app opens on the library page and each row leads to its section', async ({ page }) => {
  await page.goto('/');
  const main = page.getByRole('main');
  const libraryHeading = page.getByRole('heading', { level: 1, name: 'Mediathek' });
  await expect(libraryHeading).toBeVisible();
  for (const section of ['Alben', 'Interpreten', 'Playlisten']) {
    await main.getByRole('link', { name: section, exact: true }).click();
    await expect(page.getByRole('heading', { level: 1, name: section })).toBeVisible();
    await main.getByRole('button', { name: 'Zurück' }).click();
    await expect(libraryHeading).toBeVisible();
  }
});

test('the library tab stays lit on detail pages and returns to the library page', async ({
  page,
}) => {
  await page.goto('/#/albums');
  await page.getByRole('link', { name: /Arrival/ }).click();
  const tab = page.getByRole('navigation').getByRole('link', { name: 'Mediathek' });
  await expect(tab).toHaveAttribute('aria-current', 'page');
  await tab.click();
  await expect(page.getByRole('heading', { level: 1, name: 'Mediathek' })).toBeVisible();
});

test('library shelves open albums and their see-all pages', async ({ page }) => {
  await page.goto('/');
  const libraryHeading = page.getByRole('heading', { level: 1, name: 'Mediathek' });
  const added = page.getByRole('region', { name: 'Neu hinzugefügt' });
  // The sample generator dates each album a day after the one before it in library.yaml.
  await expect(added.getByRole('listitem').first()).toContainText('Ohne Cover');
  await expect(page.getByRole('region', { name: 'Zufällige Alben' })).toBeVisible();

  const firstAlbum = added.getByRole('listitem').first().getByRole('link');
  const albumTitle = (await firstAlbum.locator('.title').textContent())!;
  await firstAlbum.click();
  await expect(page.getByRole('heading', { level: 1, name: albumTitle })).toBeVisible();
  await page.goBack();
  await expect(libraryHeading).toBeVisible();

  await added.getByRole('link', { name: 'Alle anzeigen' }).click();
  await expect(page).toHaveURL(/#\/library\/added$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Neu hinzugefügt' })).toBeVisible();
  await expect(
    page.getByRole('main').getByRole('link', { name: new RegExp(albumTitle) }),
  ).toBeVisible();
  await page.getByRole('main').getByRole('button', { name: 'Zurück' }).click();
  await expect(libraryHeading).toBeVisible();
});

test('a shelf row is where it was left after going back', async ({ page }) => {
  await page.goto('/');
  const row = page.getByRole('region', { name: 'Neu hinzugefügt' }).getByRole('list');
  const scrollLeft = () => row.evaluate((element) => Math.round(element.scrollLeft));
  await expect(row.getByRole('listitem')).toHaveCount(9);
  const tile = row.getByRole('listitem').last().getByRole('link');
  // Clicking scrolls the tile into view first, so measure the row after that.
  await tile.scrollIntoViewIfNeeded();
  const left = await scrollLeft();
  expect(left).toBeGreaterThan(0);

  await tile.click();
  await expect(page).toHaveURL(/#\/album\//);
  await page.goBack();
  await expect.poll(scrollLeft).toBe(left);
});

test('a shelf row keeps its height when scrolled to the end', async ({ page }) => {
  await page.goto('/');
  const row = page.getByRole('region', { name: 'Neu hinzugefügt' }).getByRole('list');
  const height = () => row.evaluate((element) => element.getBoundingClientRect().height);
  const firstTile = row.getByRole('listitem').first().getByRole('link');
  await expect(row.getByRole('listitem')).toHaveCount(9);
  const tileHeight = await firstTile.evaluate((element) => element.getBoundingClientRect().height);
  expect(await height()).toBe(tileHeight);

  await row.getByRole('listitem').last().scrollIntoViewIfNeeded();
  expect(await height()).toBe(tileHeight);
});

test('an off-screen album tile stays in place when it scrolls into view', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'iphone', 'All album tiles fit on the iPad screen');
  await page.goto('/#/albums');
  const tiles = page.getByRole('main').getByRole('listitem');
  await expect(tiles).toHaveCount(9);
  const lastTile = tiles.last();
  const top = () => lastTile.evaluate((tile: HTMLElement) => tile.offsetTop);
  // WebKit decides which tiles to render when it draws a frame.
  const drawFrame = () =>
    page.evaluate(
      () => new Promise((drawn) => requestAnimationFrame(() => requestAnimationFrame(drawn))),
    );
  await drawFrame();
  await expect(lastTile).not.toBeInViewport();
  const offScreenTop = await top();

  await lastTile.scrollIntoViewIfNeeded();
  await drawFrame();
  expect(await top()).toBe(offScreenTop);
});
