import { expect, test } from '@playwright/test';
import { rpc } from '../../scripts/kodi-rpc.mjs';

// Leave Kodi idle so the next test/project never inherits playback.
test.afterEach(async () => {
  const players = (await rpc('Player.GetActivePlayers')) as { playerid: number }[];
  for (const player of players) await rpc('Player.Stop', { playerid: player.playerid });
  await rpc('Application.SetMute', { mute: false });
});

test('play a track from a multi-disc album and control it in Now Playing', async ({ page }) => {
  await page.goto('/#/albums');

  await page.getByRole('link', { name: /Zwei Seiten/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Zwei Seiten' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'CD 2' })).toBeVisible();

  // Scoped to <main>: the mini player also has a "Dritter Titel" button once something plays.
  const trackRow = page.getByRole('main').getByRole('button', { name: /Dritter Titel/ });
  await trackRow.click();

  const mini = page.getByRole('region', { name: 'Läuft gerade' });
  await expect(mini).toContainText('Dritter Titel');
  await expect(trackRow).toHaveAttribute('aria-current', 'true');

  // Hidden, not only moved below the screen, because Chrome sizes the fixed sheet to the
  // viewport with the URL bar shown. Once the URL bar hides, the sheet's top edge would show.
  const closedSheet = page.getByRole('dialog', { name: 'Läuft gerade', includeHidden: true });
  await expect(closedSheet).toBeHidden();

  await mini.getByRole('button', { name: /Dritter Titel/ }).click();
  const sheet = page.getByRole('dialog', { name: 'Läuft gerade' });
  await expect(sheet).toBeVisible();
  await expect(sheet.getByRole('heading', { name: 'Dritter Titel' })).toBeVisible();

  await sheet.getByRole('button', { name: 'Pause' }).click();
  await expect(sheet.getByRole('button', { name: 'Abspielen' })).toBeVisible();

  await sheet.getByRole('button', { name: 'Nächster Titel' }).click();
  await expect(sheet.getByRole('heading', { name: 'Vierter Titel' })).toBeVisible();

  await sheet.getByRole('button', { name: 'Schließen' }).click();
  await expect(sheet).toBeHidden();
  await expect(closedSheet).toBeHidden();

  // Drag down from the cover closes the sheet too.
  await mini.getByRole('button', { name: /Vierter Titel/ }).click();
  await expect(sheet).toBeVisible();
  const cover = (await sheet.locator('.art').boundingBox())!;
  const x = cover.x + cover.width / 2;
  await page.mouse.move(x, cover.y + 20);
  await page.mouse.down();
  for (let step = 1; step <= 8; step++) await page.mouse.move(x, cover.y + 20 + step * 25);
  await page.mouse.up();
  await expect(sheet).toBeHidden();

  // A long title must not push the mini player past the viewport.
  await mini
    .locator('.title')
    .evaluate((el) => (el.textContent = 'Ein sehr langer Titel '.repeat(6)));
  const width = page.viewportSize()!.width;
  expect((await mini.boundingBox())!.x + (await mini.boundingBox())!.width).toBeLessThanOrEqual(
    width,
  );
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
    width,
  );
});

test('the mute button shows whether Kodi is muted', async ({ page }) => {
  await page.goto('/#/albums');
  await page.getByRole('link', { name: /Abbey Road/ }).click();
  await page
    .getByRole('main')
    .getByRole('button', { name: /Come Together/ })
    .click();
  const mini = page.getByRole('region', { name: 'Läuft gerade' });
  await mini.getByRole('button', { name: /Come Together/ }).click();
  const sheet = page.getByRole('dialog', { name: 'Läuft gerade' });

  const mute = sheet.getByRole('button', { name: 'Stumm' });
  await expect(mute).toHaveAttribute('aria-pressed', 'false');
  // Whole class tokens, because \b would let "lucide-volume" match "lucide-volume-x".
  await expect(mute.locator('svg')).toHaveClass(/(^|\s)lucide-volume(\s|$)/);

  await mute.click();
  await expect(mute).toHaveAttribute('aria-pressed', 'true');
  await expect(mute.locator('svg')).toHaveClass(/(^|\s)lucide-volume-x(\s|$)/);
});

test.describe('in English', () => {
  test.use({ locale: 'en-US' });

  test('the page declares English and names the app in it', async ({ page }) => {
    await page.goto('/#/library');
    await expect(page.getByRole('heading', { level: 1, name: 'Library' })).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page).toHaveTitle('Music');
  });
});

test('album grid shows the sample library and the A–Z order', async ({ page }) => {
  await page.goto('/#/albums');
  const titles = page.locator('ul.grid li .title');
  await expect(titles.first()).toHaveText('20 Jahre Bravo Hits');
  await expect(page.getByRole('link', { name: /Ohne Cover/ })).toBeVisible();
});
