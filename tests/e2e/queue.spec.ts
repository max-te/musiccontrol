import { expect, test, type Locator, type Page } from '@playwright/test';
import { rpc } from '../../scripts/kodi-rpc.mjs';

test.afterEach(async () => {
  const players = (await rpc('Player.GetActivePlayers')) as { playerid: number }[];
  for (const player of players) await rpc('Player.Stop', { playerid: player.playerid });
  await rpc('Playlist.Clear', { playlistid: 0 });
});

async function playZweiSeiten(page: Page, title = 'Erster Titel') {
  await page.goto('/#/albums');
  await page.getByRole('link', { name: /Zwei Seiten/ }).click();
  await page
    .getByRole('main')
    .getByRole('button', { name: new RegExp(title) })
    .click();
  await expect(page.getByRole('region', { name: 'Läuft gerade' })).toContainText(title);
}

async function openQueue(page: Page) {
  await page.getByRole('region', { name: 'Läuft gerade' }).locator('button.open').click();
  const sheet = page.getByRole('dialog', { name: 'Läuft gerade' });
  await sheet.getByRole('button', { name: 'Warteschlange' }).click();
  return sheet;
}

const queueTitles = (sheet: Locator) => sheet.locator('ol.queue li .title').allTextContents();

test('add to queue from search and play next from the album', async ({ page }) => {
  await playZweiSeiten(page);

  // Play next: Vierter Titel goes right after the playing song.
  await page
    .getByRole('main')
    .getByRole('listitem')
    .filter({ hasText: 'Vierter Titel' })
    .getByRole('button', { name: 'Weitere Aktionen' })
    .click();
  await page
    .getByRole('dialog', { name: 'Vierter Titel' })
    .getByRole('button', { name: 'Als Nächstes spielen' })
    .click();
  await expect(page.getByText('Wird als Nächstes gespielt')).toBeVisible();

  // Add to queue: Fernando goes to the end.
  await page.getByRole('link', { name: 'Suche', exact: true }).click();
  await page.getByRole('searchbox').fill('fern');
  await page
    .getByRole('main')
    .getByRole('listitem')
    .filter({ hasText: 'Fernando' })
    .getByRole('button', { name: 'Weitere Aktionen' })
    .click();
  await page
    .getByRole('dialog', { name: 'Fernando' })
    .getByRole('button', { name: 'Zur Warteschlange hinzufügen' })
    .click();
  await expect(page.getByText('Zur Warteschlange hinzugefügt')).toBeVisible();

  const sheet = await openQueue(page);
  await expect
    .poll(() => queueTitles(sheet))
    .toEqual([
      'Erster Titel',
      'Vierter Titel',
      'Zweiter Titel',
      'Dritter Titel',
      'Vierter Titel',
      'Fünfter Titel',
      'Fernando',
    ]);
});

test('remove, move and jump in the queue', async ({ page }) => {
  await playZweiSeiten(page);
  const sheet = await openQueue(page);
  await expect.poll(() => queueTitles(sheet)).toHaveLength(5);

  const rowMenu = (title: string) =>
    sheet
      .locator('ol.queue li')
      .filter({ hasText: title })
      .getByRole('button', { name: 'Weitere Aktionen' });

  await rowMenu('Dritter Titel').click();
  await page
    .getByRole('dialog', { name: 'Dritter Titel' })
    .getByRole('button', { name: 'Entfernen' })
    .click();
  await expect
    .poll(() => queueTitles(sheet))
    .toEqual(['Erster Titel', 'Zweiter Titel', 'Vierter Titel', 'Fünfter Titel']);

  await rowMenu('Fünfter Titel').click();
  await page
    .getByRole('dialog', { name: 'Fünfter Titel' })
    .getByRole('button', { name: 'Nach oben' })
    .click();
  await expect
    .poll(() => queueTitles(sheet))
    .toEqual(['Erster Titel', 'Zweiter Titel', 'Fünfter Titel', 'Vierter Titel']);

  // Drag Zweiter Titel to the end by its handle.
  const handle = sheet
    .locator('ol.queue li')
    .filter({ hasText: 'Zweiter Titel' })
    .locator('.handle');
  const box = (await handle.boundingBox())!;
  const rowHeight = (await sheet.locator('ol.queue li').nth(1).boundingBox())!.height;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  for (let step = 1; step <= 8; step++) await page.mouse.move(x, y + (step * 2 * rowHeight) / 8);
  await page.mouse.up();
  await expect
    .poll(() => queueTitles(sheet))
    .toEqual(['Erster Titel', 'Fünfter Titel', 'Vierter Titel', 'Zweiter Titel']);

  await sheet.getByRole('button', { name: /Vierter Titel/ }).click();
  await expect(sheet.getByRole('heading', { name: 'Vierter Titel' })).toBeVisible();
  await expect.poll(() => queueTitles(sheet)).toEqual(['Vierter Titel', 'Zweiter Titel']);
});

async function clearQueue(page: Page, sheet: Locator, confirmation: string) {
  await sheet.getByRole('button', { name: 'Warteschlange leeren' }).click();
  await page
    .getByRole('dialog', { name: confirmation })
    .getByRole('button', { name: 'Warteschlange leeren' })
    .click();
}

test('clearing the queue while playing keeps the current song', async ({ page }) => {
  await playZweiSeiten(page);
  const sheet = await openQueue(page);
  await expect.poll(() => queueTitles(sheet)).toHaveLength(5);

  await clearQueue(page, sheet, 'Die Titel nach dem aktuellen entfernen?');
  await expect.poll(() => queueTitles(sheet)).toEqual(['Erster Titel']);
  await expect(sheet.getByRole('button', { name: 'Pause', exact: true })).toBeVisible();
});

test('clearing the queue while paused stops playback', async ({ page }) => {
  await playZweiSeiten(page);
  const sheet = await openQueue(page);
  await expect.poll(() => queueTitles(sheet)).toHaveLength(5);
  await sheet.getByRole('button', { name: 'Pause', exact: true }).click();
  await expect(sheet.getByRole('button', { name: 'Abspielen', exact: true })).toBeVisible();

  await clearQueue(page, sheet, 'Wiedergabe beenden und die ganze Warteschlange leeren?');
  await expect(sheet.getByText('Gerade läuft nichts.')).toBeVisible();
  expect(await rpc('Playlist.GetProperties', { playlistid: 0, properties: ['size'] })).toEqual({
    size: 0,
  });
});

test('party mode from the idle bar, then end it', async ({ page }) => {
  await page.goto('/');
  await page.locator('.idle-bar').getByRole('button', { name: 'Zufallsmix' }).click();
  const mini = page.getByRole('region', { name: 'Läuft gerade' });
  await expect(mini).toBeVisible();

  await mini.locator('button.open').click();
  const sheet = page.getByRole('dialog', { name: 'Läuft gerade' });
  await expect(sheet.getByText('Zufallsmix läuft')).toBeVisible();
  await sheet.getByRole('button', { name: 'Warteschlange' }).click();
  await expect.poll(async () => (await queueTitles(sheet)).length).toBeGreaterThan(1);

  await sheet.getByRole('button', { name: 'Zufallsmix beenden' }).click();
  await expect(sheet.getByText('Zufallsmix läuft')).toBeHidden();
  await expect(mini).toBeVisible();
});

test('party mode from the random albums shelf; the albums page no longer offers it', async ({
  page,
}) => {
  await page.goto('/#/albums');
  await expect(page.getByRole('heading', { level: 1, name: 'Alben' })).toBeVisible();
  await expect(page.getByRole('main').getByRole('button', { name: 'Zufallsmix' })).toHaveCount(0);

  await page.goto('/#/library');
  const random = page.getByRole('region', { name: 'Zufällige Alben' });
  await random.getByRole('button', { name: 'Zufallsmix' }).click();
  const mini = page.getByRole('region', { name: 'Läuft gerade' });
  await expect(mini).toBeVisible();

  await mini.locator('button.open').click();
  const sheet = page.getByRole('dialog', { name: 'Läuft gerade' });
  await expect(sheet.getByText('Zufallsmix läuft')).toBeVisible();
  await sheet.getByRole('button', { name: 'Zufallsmix beenden' }).click();
  await expect(sheet.getByText('Zufallsmix läuft')).toBeHidden();
});
