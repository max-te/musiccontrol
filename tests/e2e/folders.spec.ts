import { rpc } from '../../scripts/kodi-rpc.mjs';
import { expect, test } from './fixtures';
import { stopPlayback } from './kodi-playback';

test.afterEach(stopPlayback);

test('browses music sources by raw folder and file name, plays a file, and jumps back from an album track menu', async ({
  page,
  app,
}) => {
  await page.goto('/');
  await app.library.sections.folders.click();
  await expect(app.folders('Ordner').heading).toBeVisible();

  await app.folders('Ordner').entry(/Musik/).click();
  const root = app.folders('music');
  await expect(root.heading).toBeVisible();
  // Kodi labels this folder "Singles", so showing "Ohne Album" proves we keep raw folder names.
  await expect(root.entry('Ohne Album').locator).toBeVisible();

  await root.entry('Arrival').click();
  const arrival = app.folders('Arrival');
  await expect(arrival.heading).toBeVisible();
  await expect(arrival.file(/01 Dancing Queen\.mp3/).locator).toBeVisible();

  await arrival.file(/01 Dancing Queen\.mp3/).click();
  await expect(app.miniPlayer.title).toHaveText('Dancing Queen');

  await arrival.backButton.click();
  await expect(root.heading).toBeVisible();
  await root.backButton.click();
  await expect(app.folders('Ordner').heading).toBeVisible();

  // Bidirectional link: Album track menu → Go to folder.
  await page.goto('/#/albums');
  await app.albums.grid.album('Arrival').click();
  await app.album('Arrival').track('Dancing Queen').menu.openAndChoose('Zum Ordner');
  await expect(arrival.heading).toBeVisible();
  await expect(page).toHaveURL(/#\/folders\?path=%2Fmusic%2FArrival%2F/);
  await expect(arrival.file(/01 Dancing Queen\.mp3/).locator).toBeVisible();
});

test('Kodi accepts mixed file/songid Playlist.Add and file Playlist.Insert', async () => {
  await rpc('Playlist.Clear', { playlistid: 0 });
  await rpc('Playlist.Add', {
    playlistid: 0,
    item: [{ songid: 7 }, { file: '/music/Arrival/01 Dancing Queen.mp3' }],
  });
  await rpc('Playlist.Insert', {
    playlistid: 0,
    position: 1,
    item: [{ file: '/music/Arrival/03 Knowing Me, Knowing You.mp3' }],
  });
  const result = (await rpc('Playlist.GetItems', {
    playlistid: 0,
    properties: ['file'],
  })) as { items?: { file?: string }[] };
  expect((result.items ?? []).map((item) => item.file)).toEqual([
    '/music/Arrival/02 Money, Money, Money.mp3',
    '/music/Arrival/03 Knowing Me, Knowing You.mp3',
    '/music/Arrival/01 Dancing Queen.mp3',
  ]);
  await rpc('Playlist.Clear', { playlistid: 0 });
});
