import { callHelper, rpc } from '../../scripts/kodi-rpc.mjs';
import { expect, test } from './fixtures';

const UNSCANNED_MISSING_TITLE = '/music/Unsorted/Missing Title.mp3';
const UNSCANNED_NO_TAGS = '/music/Unsorted/No Tags.mp3';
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
