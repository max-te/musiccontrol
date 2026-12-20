import type { Page } from '@playwright/test';
import { rpc } from '../../scripts/kodi-rpc.mjs';
import { expect, test } from './fixtures';
import type { AppModel } from './models/app';

test.afterEach(async () => {
  const players = (await rpc('Player.GetActivePlayers')) as { playerid: number }[];
  for (const player of players) await rpc('Player.Stop', { playerid: player.playerid });
});

async function waitForMirror(page: Page, app: AppModel): Promise<void> {
  await page.goto('/#/settings');
  await expect(app.settings.mirrorReadyStatus).toBeVisible({ timeout: 30_000 });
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

test('a typo search finds the song once the library is on the device', async ({ page, app }) => {
  await waitForMirror(page, app);
  await app.tabBar.search.click();
  await app.search.searchBox.fill('fernado');
  await expect(app.search.songsSection.song('Fernando').playButton.locator).toBeVisible();
});

test('after a reload the album grid comes from the device', async ({ page, app }) => {
  await waitForMirror(page, app);
  const sent = recordRequests(page);
  await page.goto('/#/albums');
  await page.reload();
  await expect(app.albums.grid.album('Arrival').locator).toBeVisible();
  // Counting albums for the change check is fine; loading the album list is not.
  await expect.poll(() => sent.some((r) => r.method === 'AudioLibrary.GetProperties')).toBe(true);
  const listed = sent.filter((r) => r.method === 'AudioLibrary.GetAlbums' && r.params?.properties);
  expect(listed).toEqual([]);
});

test('Settings reloads the library copy from Kodi on request', async ({ page, app }) => {
  // Record from the start: the WebSocket opens with the page, so a listener added later misses it.
  const sent = recordRequests(page);
  await waitForMirror(page, app);
  sent.length = 0;
  await app.settings.reloadMirrorButton.click();
  await expect(app.settings.mirrorReadyStatus).toBeVisible({ timeout: 30_000 });
  await expect
    // Song pages carry properties; the change check's count request does not.
    .poll(() => sent.some((r) => r.method === 'AudioLibrary.GetSongs' && r.params?.properties))
    .toBe(true);
});

test('a song without an album tag plays from search on its own', async ({ page, app }) => {
  await waitForMirror(page, app);
  await app.tabBar.search.click();
  await app.search.searchBox.fill('einzelstück');
  await app.search.songsSection.song('Einzelstück').playButton.click();

  await expect(app.miniPlayer.locator).toContainText('Einzelstück');
  // Kodi's hidden "single" album has no page, so Now Playing offers no album link.
  await app.miniPlayer.open();
  await expect(app.nowPlaying.titleHeading).toHaveText('Einzelstück');
  await expect(app.nowPlaying.albumInfo).toHaveCount(0);
});

test('search matches names only, not artists or albums', async ({ page, app }) => {
  await waitForMirror(page, app);
  await app.tabBar.search.click();
  await app.search.searchBox.fill('testband');
  await expect(app.search.artistsSection.artist('Testband').locator.first()).toBeVisible();
  await expect(app.search.albumsSection.album('Zwei Seiten').locator).toHaveCount(0);
  await expect(app.search.songsSection.song('Erster Titel').playButton.locator).toHaveCount(0);
});
