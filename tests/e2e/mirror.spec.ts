import { expect, test, type Page } from '@playwright/test';
import { rpc } from '../../scripts/kodi-rpc.mjs';

test.afterEach(async () => {
  const players = (await rpc('Player.GetActivePlayers')) as { playerid: number }[];
  for (const player of players) await rpc('Player.Stop', { playerid: player.playerid });
});

async function waitForMirror(page: Page): Promise<void> {
  await page.goto('/#/settings');
  await expect(page.getByText(/\d+ Titel · Stand/)).toBeVisible({ timeout: 30_000 });
}

/** JSON-RPC requests the page sends over WebSocket or HTTP. */
function recordRequests(page: Page): Array<{ method: string; params?: Record<string, unknown> }> {
  const sent: Array<{ method: string; params?: Record<string, unknown> }> = [];
  const add = (payload: string) => {
    try {
      const message = JSON.parse(payload) as { method?: string; params?: Record<string, unknown> };
      if (message.method) sent.push({ method: message.method, params: message.params });
    } catch {
      // not JSON-RPC
    }
  };
  page.on('websocket', (ws) => ws.on('framesent', (frame) => add(String(frame.payload))));
  page.on('request', (request) => {
    if (request.url().endsWith('/jsonrpc') && request.method() === 'POST')
      add(request.postData() ?? '');
  });
  return sent;
}

test('a typo search finds the song once the library is on the device', async ({ page }) => {
  await waitForMirror(page);
  await page.getByRole('link', { name: 'Suche', exact: true }).click();
  await page.getByRole('searchbox').fill('fernado');
  await expect(page.getByRole('main').getByRole('button', { name: /Fernando/ })).toBeVisible();
});

test('after a reload the album grid comes from the device', async ({ page }) => {
  await waitForMirror(page);
  const sent = recordRequests(page);
  await page.goto('/#/albums');
  await page.reload();
  await expect(page.getByRole('link', { name: /Arrival/ })).toBeVisible();
  // Counting albums for the change check is fine; loading the album list is not.
  await expect.poll(() => sent.some((r) => r.method === 'AudioLibrary.GetProperties')).toBe(true);
  const listed = sent.filter((r) => r.method === 'AudioLibrary.GetAlbums' && r.params?.properties);
  expect(listed).toEqual([]);
});

test('Settings reloads the library copy from Kodi on request', async ({ page }) => {
  // Record from the start: the WebSocket opens with the page, so a listener added later misses it.
  const sent = recordRequests(page);
  await waitForMirror(page);
  sent.length = 0;
  await page.getByRole('button', { name: 'Von Kodi neu laden' }).click();
  await expect(page.getByText(/\d+ Titel · Stand/)).toBeVisible({ timeout: 30_000 });
  await expect
    // Song pages carry properties; the change check's count request does not.
    .poll(() => sent.some((r) => r.method === 'AudioLibrary.GetSongs' && r.params?.properties))
    .toBe(true);
});

test('a song without an album tag plays from search on its own', async ({ page }) => {
  await waitForMirror(page);
  await page.getByRole('link', { name: 'Suche', exact: true }).click();
  await page.getByRole('searchbox').fill('einzelstück');
  await page
    .getByRole('main')
    .getByRole('button', { name: /Einzelstück/ })
    .click();

  const mini = page.getByRole('region', { name: 'Läuft gerade' });
  await expect(mini).toContainText('Einzelstück');
  // Kodi's hidden "single" album has no page, so Now Playing offers no album link.
  await mini.getByRole('button', { name: /Einzelstück/ }).click();
  const sheet = page.getByRole('dialog', { name: 'Läuft gerade' });
  await expect(sheet.getByRole('heading', { name: 'Einzelstück' })).toBeVisible();
  await expect(sheet.locator('.info .album')).toHaveCount(0);
});

test('search matches names only, not artists or albums', async ({ page }) => {
  await waitForMirror(page);
  await page.getByRole('link', { name: 'Suche', exact: true }).click();
  await page.getByRole('searchbox').fill('testband');
  const main = page.getByRole('main');
  await expect(main.getByRole('link', { name: /Testband/ }).first()).toBeVisible();
  await expect(main.getByRole('link', { name: /Zwei Seiten/ })).toHaveCount(0);
  await expect(main.getByRole('button', { name: /Erster Titel/ })).toHaveCount(0);
});
