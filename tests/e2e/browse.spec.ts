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

  await page.goto('/');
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

test('the five tabs fit an iPhone SE without horizontal overflow', async ({ page }) => {
  await page.goto('/#/search?q=ab');
  await expect(page.getByRole('heading', { name: 'Interpreten' })).toBeVisible();
  const width = page.viewportSize()!.width;
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
    width,
  );
  // The tab bar is position: fixed and so does not count in scrollWidth; check each tab's box.
  const tabs = page.getByRole('navigation').getByRole('link');
  await expect(tabs).toHaveCount(5);
  for (const tab of await tabs.all()) {
    const box = (await tab.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(width);
  }
});

test('an album opens at the top and going back returns to the scrolled grid', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 420 });
  await page.goto('/');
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
