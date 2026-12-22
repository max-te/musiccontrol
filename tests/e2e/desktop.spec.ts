import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { stopPlayback } from './kodi-playback';
import type { AppModel } from './models/app';

test.afterEach(stopPlayback);

const LONG_NAME = 'Ein sehr langer Titel '.repeat(6);

async function playComeTogether(page: Page, app: AppModel) {
  await page.goto('/#/albums');
  await app.albums.grid.album('Abbey Road').click();
  await app.album('Abbey Road').track('Come Together').playButton.click();
  await expect(app.playerBar.title).toHaveText('Come Together');
}

async function boxOf(locator: Locator) {
  return (await locator.boundingBox())!;
}

const mainWidth = async (page: Page) => (await boxOf(page.getByRole('main'))).width;
const pageWidth = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth);

test('the sidebar and the docked queue frame the page', async ({ page, app }) => {
  await page.goto('/');
  await expect(app.library.heading).toBeVisible();
  await expect(app.sidebar.settings.locator).toBeVisible();
  await expect(app.queuePanel.idleMessage).toBeVisible();
  await expect(app.library.sections.albums.locator).toBeHidden();

  const sidebar = await boxOf(app.sidebar.locator);
  const main = await boxOf(page.getByRole('main'));
  const queue = await boxOf(app.queuePanel.locator);
  expect(main.x).toBe(sidebar.x + sidebar.width);
  expect(main.x + main.width).toBe(queue.x);
  expect(queue.x + queue.width).toBe(await page.evaluate(() => document.body.clientWidth));
  expect(await pageWidth(page)).toBeLessThanOrEqual(1440);
});

test('the page can be browsed while the queue is steered', async ({ page, app }) => {
  await playComeTogether(page, app);
  await expect(app.queuePanel.current).toContainText('Come Together');

  await app.sidebar.albums.click();
  await expect(app.albums.heading).toBeVisible();
  await app.queuePanel.queue.row('Something').playButton.click();
  await expect(app.playerBar.title).toHaveText('Something');
  await expect(app.queuePanel.current).toContainText('Something');
  await expect(page).toHaveURL(/#\/albums$/);

  await app.playerBar.openButton.click();
  await expect(app.nowPlaying.titleHeading).toHaveText('Something');
});

test('a closed queue stays closed after a reload', async ({ page, app }) => {
  await playComeTogether(page, app);
  const docked = await mainWidth(page);
  await app.queuePanel.closeButton.click();
  await expect(app.queuePanel.locator).toBeHidden();
  expect(await mainWidth(page)).toBe(docked + 360);

  await page.reload();
  await expect(app.playerBar.title).toHaveText('Come Together');
  await expect(app.queuePanel.locator).toBeHidden();
  await app.playerBar.queueButton.click();
  await expect(app.queuePanel.current).toContainText('Come Together');
});

test('going back restores the scroll position', async ({ page, app }) => {
  await page.setViewportSize({ width: 1440, height: 500 });
  await page.goto('/#/albums');
  await expect(app.albums.grid.items).toHaveCount(9);
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  const scrollY = () => page.evaluate(() => Math.round(window.scrollY));
  const left = await scrollY();
  expect(left).toBeGreaterThan(0);

  await app.albums.grid.items.last().getByRole('link').click();
  await expect(page).toHaveURL(/#\/album\//);
  await expect.poll(scrollY).toBe(0);
  await page.goBack();
  await expect.poll(scrollY).toBe(left);
});

test('the queue is a drawer below 1200 px', async ({ page, app }) => {
  await page.setViewportSize({ width: 1100, height: 800 });
  await playComeTogether(page, app);
  await expect(app.queuePanel.locator).toBeHidden();
  const before = await mainWidth(page);

  await app.playerBar.queueButton.click();
  await expect(app.queuePanel.current).toContainText('Come Together');
  expect(await mainWidth(page)).toBe(before);

  await app.queuePanel.closeButton.locator.press('Escape');
  await expect(app.queuePanel.locator).toBeHidden();
});

test('phones keep the tab bar in portrait and landscape', async ({ page, app }) => {
  for (const viewport of [
    { width: 375, height: 667 },
    { width: 932, height: 430 },
  ]) {
    await page.setViewportSize(viewport);
    await page.goto('/');
    await expect(app.library.sections.albums.locator).toBeVisible();
    await expect(app.tabBar.tabs).toHaveCount(3);
    await expect(app.queuePanel.locator).toBeHidden();
  }
});

test('long names do not widen the page', async ({ page, app }) => {
  await playComeTogether(page, app);
  await app.playerBar.title.evaluate((el, name) => (el.textContent = name), LONG_NAME);
  await app.sidebar.links
    .first()
    .locator('span')
    .evaluate((el, name) => (el.textContent = name), LONG_NAME);

  const bar = await boxOf(app.playerBar.locator);
  expect(bar.x + bar.width).toBeLessThanOrEqual(1440);
  expect(await app.playerBar.locator.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
  expect((await boxOf(app.sidebar.locator)).width).toBe(240);
  expect(await pageWidth(page)).toBeLessThanOrEqual(1440);
});

test('the A–Z scrubber is beside the queue', async ({ page, app }) => {
  await page.goto('/#/albums');
  const scrubber = await boxOf(page.locator('.scrubber'));
  const queue = await boxOf(app.queuePanel.locator);
  expect(scrubber.x + scrubber.width).toBeLessThanOrEqual(queue.x);
});

test('album covers use the larger page', async ({ page, app }) => {
  await page.goto('/');
  await expect(app.library.recentlyAdded.items).toHaveCount(9);
  expect((await boxOf(app.library.recentlyAdded.firstTile.locator)).width).toBe(168);

  // The narrowest window with a docked queue.
  await page.setViewportSize({ width: 1200, height: 800 });
  await page.goto('/#/albums');
  await expect(app.albums.grid.items).toHaveCount(9);
  const tops = await app.albums.grid.items.evaluateAll((tiles) =>
    tiles.map((tile) => Math.round(tile.getBoundingClientRect().top)),
  );
  expect(tops.filter((top) => top === tops[0])).toHaveLength(3);
});

test('the cover of the playing song tints the window', async ({ page, app }) => {
  await page.goto('/');
  await expect(app.library.heading).toBeVisible();
  await expect(page.locator('.window-backdrop')).toHaveCount(0);

  await playComeTogether(page, app);
  await expect(page.locator('.window-backdrop')).toHaveCount(1);
  await expect(page.getByRole('main').locator('.window-backdrop')).toHaveCount(0);
  const size = await boxOf(page.locator('.window-backdrop'));
  expect(size).toMatchObject({ x: 0, y: 0, height: 900 });
});

test('songs in the docked queue can be dragged to another place', async ({ page, app }) => {
  await page.goto('/#/albums');
  await app.albums.grid.album('Zwei Seiten').click();
  await app.album('Zwei Seiten').track('Erster Titel').playButton.click();
  const queue = app.queuePanel.queue;
  await expect.poll(() => queue.titles()).toHaveLength(5);

  await queue.row('Zweiter Titel').dragByRows(2);
  await expect
    .poll(() => queue.titles())
    .toEqual(['Erster Titel', 'Dritter Titel', 'Vierter Titel', 'Zweiter Titel', 'Fünfter Titel']);
});

test('the player bar keeps its controls usable at every wide size', async ({ page, app }) => {
  await playComeTogether(page, app);
  for (const style of ['slider', 'buttons']) {
    await page.evaluate((value) => localStorage.setItem('mc.volumeControl', value), style);
    await page.reload();
    await expect(app.playerBar.title).toHaveText('Come Together');
    for (const width of [900, 1024, 1440]) {
      await page.setViewportSize({ width, height: 800 });
      const widths = await app.playerBar.locator
        .getByRole('button')
        .evaluateAll((buttons) => buttons.map((b) => b.getBoundingClientRect().width));
      expect(Math.min(...widths), `${style} at ${width} px`).toBeGreaterThanOrEqual(48);
      expect((await boxOf(app.playerBar.openButton)).width).toBeGreaterThanOrEqual(200);
      for (const slider of await app.playerBar.locator.getByRole('slider').all()) {
        expect((await boxOf(slider)).width).toBeGreaterThanOrEqual(100);
      }
      expect(await app.playerBar.locator.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
    }
  }
});

test('a drawer opened earlier does not come back after the window was wider', async ({
  page,
  app,
}) => {
  await page.setViewportSize({ width: 1100, height: 800 });
  await playComeTogether(page, app);
  await app.playerBar.queueButton.click();
  await expect(app.queuePanel.locator).toBeVisible();

  await page.setViewportSize({ width: 1300, height: 800 });
  await expect(app.queuePanel.locator).toBeVisible();
  await page.setViewportSize({ width: 1100, height: 800 });
  await expect(app.queuePanel.locator).toBeHidden();
});

test('the player bar stops playback and empties the queue', async ({ page, app }) => {
  await playComeTogether(page, app);
  await app.playerBar.stopButton.click();
  await app.playerBar.stopConfirm.choose('Stopp');
  await expect(app.playerBar.locator).toBeHidden();
  await expect(app.queuePanel.idleMessage).toBeVisible();
});
