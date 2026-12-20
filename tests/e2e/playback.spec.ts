import { rpc } from '../../scripts/kodi-rpc.mjs';
import { expect, test } from './fixtures';

// Leave Kodi idle so the next test/project never inherits playback.
test.afterEach(async () => {
  const players = (await rpc('Player.GetActivePlayers')) as { playerid: number }[];
  for (const player of players) await rpc('Player.Stop', { playerid: player.playerid });
  await rpc('Application.SetMute', { mute: false });
});

test('play a track from a multi-disc album and control it in Now Playing', async ({
  page,
  app,
}) => {
  await page.goto('/#/albums');

  const album = app.album('Zwei Seiten');
  await app.albums.grid.album('Zwei Seiten').click();
  await expect(album.heading).toBeVisible();
  await expect(album.discHeading(2)).toBeVisible();

  const trackRow = album.track('Dritter Titel').playButton;
  await trackRow.click();

  await expect(app.miniPlayer.locator).toContainText('Dritter Titel');
  await expect(trackRow.locator).toHaveAttribute('aria-current', 'true');

  // Hidden, not only moved below the screen, because Chrome sizes the fixed sheet to the
  // viewport with the URL bar shown. Once the URL bar hides, the sheet's top edge would show.
  await expect(app.nowPlaying.includingHidden).toBeHidden();

  await app.miniPlayer.open();
  await expect(app.nowPlaying.locator).toBeVisible();
  await expect(app.nowPlaying.titleHeading).toHaveText('Dritter Titel');

  await app.nowPlaying.pauseButton.click();
  await expect(app.nowPlaying.playButton.locator).toBeVisible();

  await app.nowPlaying.nextButton.click();
  await expect(app.nowPlaying.titleHeading).toHaveText('Vierter Titel');

  await app.nowPlaying.closeButton.click();
  await expect(app.nowPlaying.locator).toBeHidden();
  await expect(app.nowPlaying.includingHidden).toBeHidden();

  // Drag down from the cover closes the sheet too.
  await app.miniPlayer.open();
  await expect(app.nowPlaying.locator).toBeVisible();
  await app.nowPlaying.dragToClose();
  await expect(app.nowPlaying.locator).toBeHidden();

  // A long title must not push the mini player past the viewport.
  await app.miniPlayer.title.evaluate(
    (el) => (el.textContent = 'Ein sehr langer Titel '.repeat(6)),
  );
  const width = page.viewportSize()!.width;
  const miniBox = (await app.miniPlayer.locator.boundingBox())!;
  expect(miniBox.x + miniBox.width).toBeLessThanOrEqual(width);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
    width,
  );
});

test('the mute button shows whether Kodi is muted', async ({ page, app }) => {
  await page.goto('/#/albums');
  await app.albums.grid.album('Abbey Road').click();
  await app.album('Abbey Road').track('Come Together').playButton.click();
  await app.miniPlayer.open();

  const mute = app.nowPlaying.muteButton.locator;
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

test('album grid shows the sample library and the A–Z order', async ({ page, app }) => {
  await page.goto('/#/albums');
  await expect(app.albums.grid.titles.first()).toHaveText('20 Jahre Bravo Hits');
  await expect(app.albums.grid.album('Ohne Cover').locator).toBeVisible();
});
