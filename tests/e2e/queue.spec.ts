import type { Page } from '@playwright/test';
import { rpc } from '../../scripts/kodi-rpc.mjs';
import { expect, test } from './fixtures';
import type { AppModel } from './models/app';
import { Button } from './models/atoms';

test.afterEach(async () => {
  const players = (await rpc('Player.GetActivePlayers')) as { playerid: number }[];
  for (const player of players) await rpc('Player.Stop', { playerid: player.playerid });
  await rpc('Playlist.Clear', { playlistid: 0 });
});

async function playZweiSeiten(page: Page, app: AppModel, title = 'Erster Titel') {
  await page.goto('/#/albums');
  await app.albums.grid.album('Zwei Seiten').click();
  await app.album('Zwei Seiten').track(title).playButton.click();
  await expect(app.miniPlayer.locator).toContainText(title);
}

async function openQueue(app: AppModel) {
  await app.miniPlayer.open();
  await app.nowPlaying.queueButton.click();
}

test('add to queue from search and play next from the album', async ({ page, app }) => {
  await playZweiSeiten(page, app);

  // Play next: Vierter Titel goes right after the playing song.
  await app.album('Zwei Seiten').track('Vierter Titel').menu.openAndChoose('Als Nächstes spielen');
  // Tapping a toast dismisses it, so it does not cover the sheet's buttons later.
  await app.toasts.toast('Wird als Nächstes gespielt').click();

  // Add to queue: Fernando goes to the end.
  await app.tabBar.search.click();
  await app.search.searchBox.fill('fern');
  await app.search.songsSection.song('Fernando').menu.openAndChoose('Zur Warteschlange hinzufügen');
  await app.toasts.toast('Zur Warteschlange hinzugefügt').click();

  await openQueue(app);
  await expect
    .poll(() => app.nowPlaying.queue.titles())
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

test('remove, move and jump in the queue', async ({ page, app }) => {
  await playZweiSeiten(page, app);
  await openQueue(app);
  const queue = app.nowPlaying.queue;
  await expect.poll(() => queue.titles()).toHaveLength(5);

  await queue.row('Dritter Titel').menu.openAndChoose('Entfernen');
  await expect
    .poll(() => queue.titles())
    .toEqual(['Erster Titel', 'Zweiter Titel', 'Vierter Titel', 'Fünfter Titel']);

  await queue.row('Fünfter Titel').menu.openAndChoose('Nach oben');
  await expect
    .poll(() => queue.titles())
    .toEqual(['Erster Titel', 'Zweiter Titel', 'Fünfter Titel', 'Vierter Titel']);

  await queue.row('Zweiter Titel').dragByRows(2);
  await expect
    .poll(() => queue.titles())
    .toEqual(['Erster Titel', 'Fünfter Titel', 'Vierter Titel', 'Zweiter Titel']);

  await queue.row('Vierter Titel').playButton.click();
  await expect(app.nowPlaying.titleHeading).toHaveText('Vierter Titel');
  await expect.poll(() => queue.titles()).toEqual(['Vierter Titel', 'Zweiter Titel']);
});

test('clearing the queue while playing keeps the current song', async ({ page, app }) => {
  await playZweiSeiten(page, app);
  await openQueue(app);
  await expect.poll(() => app.nowPlaying.queue.titles()).toHaveLength(5);

  await app.nowPlaying.clearQueueButton.click();
  await app.nowPlaying.clearUpcomingConfirm.confirmButton.click();
  await expect.poll(() => app.nowPlaying.queue.titles()).toEqual(['Erster Titel']);
  await expect(app.nowPlaying.pauseButton.locator).toBeVisible();
});

test('clearing the queue while paused stops playback', async ({ page, app }) => {
  await playZweiSeiten(page, app);
  await openQueue(app);
  await expect.poll(() => app.nowPlaying.queue.titles()).toHaveLength(5);
  await app.nowPlaying.pauseButton.click();
  await expect(app.nowPlaying.playButton.locator).toBeVisible();

  await app.nowPlaying.clearQueueButton.click();
  await app.nowPlaying.clearAllConfirm.confirmButton.click();
  await expect(app.nowPlaying.idleMessage).toBeVisible();
  expect(await rpc('Playlist.GetProperties', { playlistid: 0, properties: ['size'] })).toEqual({
    size: 0,
  });
});

test('party mode from the random albums shelf; the albums page no longer offers it', async ({
  page,
  app,
}) => {
  await page.goto('/#/albums');
  await expect(app.albums.heading).toBeVisible();
  await expect(Button({ name: 'Zufallsmix' })(app.albums.locator).locator).toHaveCount(0);

  await page.goto('/#/library');
  await app.library.randomAlbums.partyModeButton.click();
  await expect(app.miniPlayer.locator).toBeVisible();

  await app.miniPlayer.open();
  await expect(app.nowPlaying.partyBanner).toBeVisible();
  await app.nowPlaying.stopPartyModeButton.click();
  await expect(app.nowPlaying.partyBanner).toBeHidden();
});
