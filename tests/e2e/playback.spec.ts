import { expect, test } from '@playwright/test';
import { rpc } from '../../scripts/kodi-rpc.mjs';

// Leave Kodi idle so the next test/project never inherits playback.
test.afterEach(async () => {
  const players = (await rpc('Player.GetActivePlayers')) as { playerid: number }[];
  for (const player of players) await rpc('Player.Stop', { playerid: player.playerid });
});

test('play a track from a multi-disc album and control it in Now Playing', async ({ page }) => {
  await page.goto('/');

  await page.getByRole('link', { name: /Zwei Seiten/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Zwei Seiten' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'CD 2' })).toBeVisible();

  // Scoped to <main>: the mini player also has a "Dritter Titel" button once something plays.
  const trackRow = page.getByRole('main').getByRole('button', { name: /Dritter Titel/ });
  await trackRow.click();

  const mini = page.getByRole('region', { name: 'Läuft gerade' });
  await expect(mini).toContainText('Dritter Titel');
  await expect(trackRow).toHaveAttribute('aria-current', 'true');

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
});

test('album grid shows the sample library and the A–Z order', async ({ page }) => {
  await page.goto('/');
  const titles = page.locator('ul.grid li .title');
  await expect(titles.first()).toHaveText('20 Jahre Bravo Hits');
  await expect(page.getByRole('link', { name: /Ohne Cover/ })).toBeVisible();
});
