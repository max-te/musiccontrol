import { rpc } from '../../scripts/kodi-rpc.mjs';
import { expect, test } from './fixtures';

test.afterEach(async () => {
  const players = (await rpc('Player.GetActivePlayers')) as { playerid: number }[];
  for (const player of players) await rpc('Player.Stop', { playerid: player.playerid });
});

test('search finds a sampler song and plays it in its album', async ({ page, app }) => {
  await page.goto('/');
  await app.tabBar.search.click();
  await expect(app.search.genresHeading).toBeVisible();

  await app.search.searchBox.fill('fern');
  await expect(page).toHaveURL(/#\/search\?q=fern$/);
  await app.search.songsSection.song('Fernando').playButton.click();

  await expect(app.miniPlayer.locator).toContainText('Fernando');

  // Album context: "Next" continues with the following Kuschelrock track.
  await app.miniPlayer.open();
  await app.nowPlaying.nextButton.click();
  await expect(app.nowPlaying.titleHeading).toHaveText('Wind of Change');
});

test('artist page separates own albums from songs on samplers', async ({ page, app }) => {
  await page.goto('/#/artists');
  await app.artists.artist(/^abba$/i).click();

  const abba = app.artist(/^abba$/i);
  await expect(abba.heading).toBeVisible();
  await expect(abba.albumsSection.heading).toBeVisible();
  await expect(abba.albumsSection.grid.album('Arrival').locator).toBeVisible();
  await expect(abba.appearsOnSection.heading).toBeVisible();
  await expect(abba.appearsOnSection.track('Fernando').playButton.locator).toBeVisible();
});

test('album and Now Playing link to the artist page', async ({ page, app }) => {
  const abba = app.artist(/^abba$/i);

  await page.goto('/#/albums');
  await app.albums.grid.album('Arrival').click();
  await app.album('Arrival').artistButton('ABBA').click();
  await expect(abba.heading).toBeVisible();

  // On a sampler, Now Playing links the song artist, not "Various Artists".
  await page.goto('/#/search?q=fern');
  await app.search.songsSection.song('Fernando').playButton.click();
  await app.miniPlayer.open();
  await app.nowPlaying.artistButton('ABBA').click();
  await expect(app.nowPlaying.locator).toBeHidden();
  await expect(abba.heading).toBeVisible();
});

test('genre tile opens the albums of that genre', async ({ page, app }) => {
  await page.goto('/#/search');
  await app.search.genre('Liedermacher').click();
  const genre = app.genre('Liedermacher');
  await expect(genre.heading).toBeVisible();
  await expect(genre.grid.album('Über den Wolken').locator).toBeVisible();
  await expect(app.tabBar.search.locator).toHaveAttribute('aria-current', 'page');
});

test('the three tabs fit an iPhone SE without horizontal overflow', async ({ page, app }) => {
  await page.goto('/#/search?q=ab');
  await expect(app.search.artistsSection.heading).toBeVisible();
  const width = page.viewportSize()!.width;
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
    width,
  );
  // The tab bar is position: fixed and so does not count in scrollWidth; check each tab's box.
  await expect(app.tabBar.tabs).toHaveCount(3);
  for (const tab of await app.tabBar.tabs.all()) {
    const box = (await tab.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(width);
  }
});

test('an album opens at the top and going back returns to the scrolled grid', async ({
  page,
  app,
}) => {
  await page.setViewportSize({ width: 375, height: 420 });
  await page.goto('/#/albums');
  const tile = app.albums.grid.album('Zwei Seiten').locator;
  await expect(tile).toBeAttached();
  // Mobile WebKit has no mouse wheel; scrollTo fires the same scroll events as a swipe.
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  // click() may scroll the tile into view first, so note the position at the moment of the tap.
  await page.evaluate(() =>
    window.addEventListener('click', () => (document.body.dataset.leftAt = String(scrollY)), {
      capture: true,
      once: true,
    }),
  );

  await tile.click();
  await expect(app.album('Zwei Seiten').heading).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
  const leftAt = Number(await page.evaluate(() => document.body.dataset.leftAt));
  expect(leftAt).toBeGreaterThan(200);

  await page.goBack();
  await expect(tile).toBeVisible();
  await expect.poll(() => page.evaluate(() => Math.round(window.scrollY))).toBe(Math.round(leftAt));
});

test('the app opens on the library page and each row leads to its section', async ({
  page,
  app,
}) => {
  await page.goto('/');
  await expect(app.library.heading).toBeVisible();
  const sections = [
    { link: app.library.sections.albums, destination: app.albums },
    { link: app.library.sections.artists, destination: app.artists },
    { link: app.library.sections.playlists, destination: app.playlists },
  ];
  for (const { link, destination } of sections) {
    await link.click();
    await expect(destination.heading).toBeVisible();
    await destination.backButton.click();
    await expect(app.library.heading).toBeVisible();
  }
});

test('the library tab stays lit on detail pages and returns to the library page', async ({
  page,
  app,
}) => {
  await page.goto('/#/albums');
  await app.albums.grid.album('Arrival').click();
  await expect(app.tabBar.library.locator).toHaveAttribute('aria-current', 'page');
  await app.tabBar.library.click();
  await expect(app.library.heading).toBeVisible();
});

test('library shelves open albums and their see-all pages', async ({ page, app }) => {
  await page.goto('/');
  const added = app.library.recentlyAdded;
  // The sample generator dates each album a day after the one before it in library.yaml.
  await expect(added.firstTile.locator).toContainText('Ohne Cover');
  await expect(app.library.randomAlbums.locator).toBeVisible();

  const albumTitle = (await added.firstTile.title.textContent())!;
  await added.firstTile.link.click();
  await expect(app.album(albumTitle).heading).toBeVisible();
  await page.goBack();
  await expect(app.library.heading).toBeVisible();

  await added.seeAllLink.click();
  await expect(page).toHaveURL(/#\/library\/added$/);
  const addedPage = app.shelf('Neu hinzugefügt');
  await expect(addedPage.heading).toBeVisible();
  await expect(addedPage.grid.album(albumTitle).locator).toBeVisible();
  await addedPage.backButton.click();
  await expect(app.library.heading).toBeVisible();
});

test('a shelf row is where it was left after going back', async ({ page, app }) => {
  await page.goto('/');
  const added = app.library.recentlyAdded;
  const scrollLeft = () => added.list.evaluate((element) => Math.round(element.scrollLeft));
  await expect(added.items).toHaveCount(9);
  const tile = added.lastTile.link;
  // Clicking scrolls the tile into view first, so measure the row after that.
  await tile.scrollIntoViewIfNeeded();
  const left = await scrollLeft();
  expect(left).toBeGreaterThan(0);

  await tile.click();
  await expect(page).toHaveURL(/#\/album\//);
  await page.goBack();
  await expect.poll(scrollLeft).toBe(left);
});

test('a shelf row keeps its height when scrolled to the end', async ({ page, app }) => {
  await page.goto('/');
  const added = app.library.recentlyAdded;
  const height = () => added.list.evaluate((element) => element.getBoundingClientRect().height);
  await expect(added.items).toHaveCount(9);
  const tileHeight = await added.firstTile.link.evaluate(
    (element) => element.getBoundingClientRect().height,
  );
  expect(await height()).toBe(tileHeight);

  await added.lastTile.locator.scrollIntoViewIfNeeded();
  expect(await height()).toBe(tileHeight);
});

test('an off-screen album tile stays in place when it scrolls into view', async ({
  page,
  app,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'iphone', 'All album tiles fit on the iPad screen');
  await page.goto('/#/albums');
  const tiles = app.albums.grid.items;
  await expect(tiles).toHaveCount(9);
  const lastTile = tiles.last();
  const top = () => lastTile.evaluate((tile: HTMLElement) => tile.offsetTop);
  // WebKit decides which tiles to render when it draws a frame.
  const drawFrame = () =>
    page.evaluate(
      () => new Promise((drawn) => requestAnimationFrame(() => requestAnimationFrame(drawn))),
    );
  await drawFrame();
  await expect(lastTile).not.toBeInViewport();
  const offScreenTop = await top();

  await lastTile.scrollIntoViewIfNeeded();
  await drawFrame();
  expect(await top()).toBe(offScreenTop);
});
