import { callHelper, rpc } from '../../scripts/kodi-rpc.mjs';
import { expect, test } from './fixtures';

const UNSCANNED_MISSING_TITLE = '/music/Unsorted/Missing Title.mp3';
const UNSCANNED_NO_TAGS = '/music/Unsorted/No Tags.mp3';
const EXCLUDED_HIDDEN_TRACK = '/music/Excluded/Hidden Track.mp3';
const CONCURRENCY_PLAYLIST = 'Tag-Prüfung';

test('inspects unscanned MP3 tags via xbmcvfs and Other.tags alongside playlist reads', async ({
  page,
  app,
}) => {
  const { songs = [] } = (await rpc('AudioLibrary.GetSongs', {
    properties: ['file'],
  })) as { songs?: { file: string }[] };
  const files = new Set(songs.map((song) => song.file));
  expect(files.has(UNSCANNED_MISSING_TITLE)).toBe(false);
  expect(files.has(UNSCANNED_NO_TAGS)).toBe(false);

  await callHelper('create', CONCURRENCY_PLAYLIST);
  try {
    await page.goto('/');
    await app.library.sections.folders.click();
    await expect(app.folders('Ordner').heading).toBeVisible();

    await app.folders('Ordner').entry(/Musik/).click();
    const root = app.folders('music');
    await expect(root.heading).toBeVisible();

    const [, playlistReply] = await Promise.all([
      root.entry('Unsorted').click(),
      callHelper('read', CONCURRENCY_PLAYLIST),
    ]);
    expect(playlistReply).toMatchObject({ ok: true, entries: [] });

    const unsorted = app.folders('Unsorted');
    await expect(unsorted.heading).toBeVisible();

    await expect(unsorted.file(/No Tags\.mp3/).locator).toContainText(
      'Nicht in der Bibliothek · Keine Tags',
    );
    await expect(unsorted.file(/Missing Title\.mp3/).locator).toContainText(
      'Nicht in der Bibliothek · Titel fehlt · Chip Artist',
    );

    const missingTitleMenu = unsorted.fileMenu('Missing Title.mp3');
    await missingTitleMenu.open();
    await missingTitleMenu.sheet.choose('Tags prüfen…');

    const sheet = page.getByRole('dialog', { name: 'Audio-Tags' });
    await expect(sheet).toBeVisible();
    await expect(sheet).toContainText('id3v2.3');
    await expect(sheet).toContainText('Chip Artist');
    await expect(sheet).toContainText('2020');
    await expect(sheet).toContainText('Chiptune');
    await expect(sheet).toContainText('APIC');
    await expect(sheet).toContainText('TYER');
    await expect(sheet).toContainText('Fehlt');
    await expect(sheet).toContainText('Von Kodi benötigt');
  } finally {
    await callHelper('delete', CONCURRENCY_PLAYLIST).catch(() => undefined);
  }
});

test('reports .nomedia exclusion for a fully tagged file skipped by Kodi', async ({
  page,
  app,
}) => {
  const { songs = [] } = (await rpc('AudioLibrary.GetSongs', {
    properties: ['file'],
  })) as { songs?: { file: string }[] };
  expect(songs.some((song) => song.file === EXCLUDED_HIDDEN_TRACK)).toBe(false);

  const { albums = [] } = (await rpc('AudioLibrary.GetAlbums', {
    properties: ['title'],
  })) as { albums?: { title: string }[] };
  expect(albums.some((album) => album.title === 'Secret Album')).toBe(false);

  await page.goto('/');
  await app.library.sections.folders.click();
  await expect(app.folders('Ordner').heading).toBeVisible();

  await app.folders('Ordner').entry(/Musik/).click();
  const root = app.folders('music');
  await expect(root.heading).toBeVisible();

  await root.entry('Excluded').click();
  const excluded = app.folders('Excluded');
  await expect(excluded.heading).toBeVisible();

  await expect(excluded.file(/Hidden Track\.mp3/).locator).toContainText(
    'Nicht in der Bibliothek · Übersprungen (.nomedia)',
  );

  const menu = excluded.fileMenu('Hidden Track.mp3');
  await menu.open();
  await menu.sheet.choose('Tags prüfen…');

  const sheet = page.getByRole('dialog', { name: 'Audio-Tags' });
  await expect(sheet).toBeVisible();
  await expect(sheet).toContainText(
    'Dieser Ordner (oder ein übergeordneter Ordner) enthält eine .nomedia-Datei, sodass Kodi ihn beim Scannen überspringt.',
  );
  await expect(sheet).toContainText('Hidden Track');
  await expect(sheet).toContainText('Quiet Band');
  await expect(sheet).toContainText('Secret Album');
});
