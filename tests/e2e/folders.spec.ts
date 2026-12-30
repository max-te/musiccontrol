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
