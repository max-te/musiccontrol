import { fireEvent, screen, within } from '@testing-library/svelte';
import { describe, expect, it, vi } from 'vitest';
import type { TagReport } from '../../src/lib/files/tag-inspector.svelte';
import type { FolderFile } from '../../src/lib/files/types';
import TagDetailsSheet from '../../src/routes/TagDetailsSheet.svelte';
import { renderWithServices, stubServices } from '../helpers/stub-services';

const sampleFile: FolderFile = {
  path: '/music/retro/01_chip.mp3',
  filename: '01_chip.mp3',
  duration: 145,
  tagTitle: '',
  tagArtist: 'Chip',
  tagAlbum: 'Retro',
  track: null,
  songId: null,
  albumId: null,
  artists: [],
};

const partialReport: TagReport = {
  file: sampleFile.path,
  status: 'ok',
  container: 'mp3',
  tagFormats: ['id3v2.2'],
  tags: {
    title: null,
    artist: 'Chip',
    albumArtist: null,
    album: 'Retro',
    track: null,
    disc: null,
    year: '2020',
    genre: 'Chiptune',
  },
  presentKeys: ['TSS', 'COM', 'PIC', 'TP1', 'TCM', 'TAL', 'TYE', 'TCO'],
  issues: ['missing_title'],
  truncated: true,
  hasArtwork: true,
};

describe('TagDetailsSheet', () => {
  it('renders container, tag formats, parsed fields, artwork, raw keys, and truncation warning', () => {
    const stub = stubServices();
    stub.tagReports.set(sampleFile.path, partialReport);

    renderWithServices(stub.services, TagDetailsSheet, {
      file: sampleFile,
      onclose: () => {},
    });

    const dialog = screen.getByRole('dialog', { name: 'Audio-Tags' });
    expect(within(dialog).getByText('01_chip.mp3')).toBeVisible();
    expect(within(dialog).getByText('mp3')).toBeVisible();
    expect(within(dialog).getByText('id3v2.2')).toBeVisible();
    expect(within(dialog).getByText('Ja')).toBeVisible();

    expect(within(dialog).getByText('Chip')).toBeVisible();
    expect(within(dialog).getByText('Retro')).toBeVisible();
    expect(within(dialog).getByText('2020')).toBeVisible();
    expect(within(dialog).getByText('Chiptune')).toBeVisible();

    // Missing title highlights the Kodi requirement.
    expect(within(dialog).getByText('Von Kodi benötigt')).toBeVisible();
    expect(within(dialog).getAllByText('Fehlt').length).toBeGreaterThanOrEqual(1);

    // Raw keys are displayed.
    for (const key of ['TSS', 'COM', 'PIC', 'TP1', 'TCM', 'TAL', 'TYE', 'TCO']) {
      expect(within(dialog).getByText(key)).toBeVisible();
    }

    // Truncation warning is rendered.
    expect(
      within(dialog).getByText(
        'Der Datei-Header wurde abgeschnitten, bevor alle Tags gelesen werden konnten.',
      ),
    ).toBeVisible();
  });

  it('renders Keine when tagFormats is empty and shows a banner for no_tags', () => {
    const stub = stubServices();
    stub.tagReports.set(sampleFile.path, {
      ...partialReport,
      tagFormats: [],
      presentKeys: [],
      issues: ['no_tags'],
      truncated: false,
      hasArtwork: false,
    });

    renderWithServices(stub.services, TagDetailsSheet, {
      file: sampleFile,
      onclose: () => {},
    });

    const dialog = screen.getByRole('dialog', { name: 'Audio-Tags' });
    expect(within(dialog).getByText('Keine')).toBeVisible();
    expect(within(dialog).getByText('Nein')).toBeVisible();
    expect(
      within(dialog).getByText('In dieser Datei wurden keine Audio-Tags gefunden.'),
    ).toBeVisible();
  });

  it.each([
    ['unreadable', 'Diese Datei konnte nicht gelesen werden.'],
    ['unsupported', 'Dieses Dateiformat wird für die Tag-Prüfung nicht unterstützt.'],
    ['error', 'Beim Lesen der Tags ist ein Fehler aufgetreten.'],
  ] as const)('shows a status banner without tag fields for %s', (status, message) => {
    const stub = stubServices();
    stub.tagReports.set(sampleFile.path, {
      ...partialReport,
      status,
      tagFormats: [],
      presentKeys: [],
      issues: [],
      truncated: false,
      hasArtwork: false,
    });

    const { container } = renderWithServices(stub.services, TagDetailsSheet, {
      file: sampleFile,
      onclose: () => {},
    });

    expect(screen.getByText(message)).toBeVisible();
    expect(container.querySelector('dl.fields')).toBeNull();
    expect(screen.queryByText('Von Kodi benötigt')).toBeNull();
    expect(screen.queryByText('Fehlt')).toBeNull();
  });

  it('inspects on open when no report is cached and shows loading state', () => {
    const stub = stubServices();
    stub.tagInspector.inspect.mockImplementation(async () => {
      stub.tagPending.add(sampleFile.path);
    });

    renderWithServices(stub.services, TagDetailsSheet, {
      file: sampleFile,
      onclose: () => {},
    });

    expect(stub.tagInspector.inspect).toHaveBeenCalledExactlyOnceWith([sampleFile.path]);
    expect(screen.getByText('Audio-Tags werden gelesen…')).toBeVisible();
  });

  it('shows failure banner instead of loading state when inspection finishes without a report', () => {
    const stub = stubServices();

    renderWithServices(stub.services, TagDetailsSheet, {
      file: sampleFile,
      onclose: () => {},
    });

    expect(screen.queryByText('Audio-Tags werden gelesen…')).toBeNull();
    expect(screen.getByText('Beim Lesen der Tags ist ein Fehler aufgetreten.')).toBeVisible();
  });

  it('shows loading state without re-requesting while inspection is already pending', () => {
    const stub = stubServices();
    stub.tagPending.add(sampleFile.path);

    renderWithServices(stub.services, TagDetailsSheet, {
      file: sampleFile,
      onclose: () => {},
    });

    expect(stub.tagInspector.inspect).not.toHaveBeenCalled();
    expect(screen.getByText('Audio-Tags werden gelesen…')).toBeVisible();
  });

  it('does not auto-inspect on open when a report is already cached', () => {
    const stub = stubServices();
    stub.tagReports.set(sampleFile.path, partialReport);

    renderWithServices(stub.services, TagDetailsSheet, {
      file: sampleFile,
      onclose: () => {},
    });

    expect(stub.tagInspector.inspect).not.toHaveBeenCalled();
  });

  it('calls inspect with force: true when clicking Erneut prüfen', async () => {
    const stub = stubServices();
    stub.tagReports.set(sampleFile.path, partialReport);

    renderWithServices(stub.services, TagDetailsSheet, {
      file: sampleFile,
      onclose: () => {},
    });

    await fireEvent.click(screen.getByRole('button', { name: 'Erneut prüfen' }));
    expect(stub.tagInspector.inspect).toHaveBeenCalledExactlyOnceWith([sampleFile.path], {
      force: true,
    });
  });

  it('closes on close button click and Escape key', async () => {
    const stub = stubServices();
    stub.tagReports.set(sampleFile.path, partialReport);
    const onclose = vi.fn();

    renderWithServices(stub.services, TagDetailsSheet, {
      file: sampleFile,
      onclose,
    });

    await fireEvent.click(screen.getByRole('button', { name: 'Schließen' }));
    expect(onclose).toHaveBeenCalledTimes(1);

    await fireEvent.keyDown(window, { key: 'Escape' });
    expect(onclose).toHaveBeenCalledTimes(2);
  });

  it('shows the outside-source banner even over HTTP without a tag report', async () => {
    const stub = stubServices();
    stub.connection.mode = 'http';
    stub.files.getSources.mockResolvedValue([{ path: '/other/', label: 'Other' }]);

    renderWithServices(stub.services, TagDetailsSheet, {
      file: sampleFile,
      onclose: () => {},
    });

    expect(
      await screen.findByText(
        'Diese Datei liegt außerhalb der eingerichteten Musikquellen in Kodi und wird daher nicht in die Bibliothek aufgenommen.',
      ),
    ).toBeVisible();
    expect(stub.tagInspector.inspect).not.toHaveBeenCalled();
  });

  it('shows banners for excluded_from_scan and nomedia while preserving parsed tags', () => {
    const stub = stubServices();
    stub.tagReports.set(sampleFile.path, {
      ...partialReport,
      tags: {
        ...partialReport.tags,
        title: 'Hidden Track',
        artist: 'Quiet Band',
        album: 'Secret Album',
      },
      issues: ['excluded_from_scan', 'nomedia'],
      truncated: false,
    });

    renderWithServices(stub.services, TagDetailsSheet, {
      file: sampleFile,
      onclose: () => {},
    });

    expect(
      screen.getByText(
        'Diese Datei entspricht einer <excludefromscan>-Regel in der advancedsettings.xml.',
      ),
    ).toBeVisible();
    expect(
      screen.getByText(
        'Dieser Ordner (oder ein übergeordneter Ordner) enthält eine .nomedia-Datei, sodass Kodi ihn beim Scannen überspringt.',
      ),
    ).toBeVisible();
    expect(screen.getByText('Hidden Track')).toBeVisible();
    expect(screen.getByText('Quiet Band')).toBeVisible();
    expect(screen.getByText('Secret Album')).toBeVisible();
  });

  it('shows the not_in_library_path banner while preserving parsed tags', () => {
    const stub = stubServices();
    stub.tagReports.set(sampleFile.path, {
      ...partialReport,
      tags: {
        ...partialReport.tags,
        title: 'Descent',
        artist: 'Tim Larkin',
        album: 'Myst 5',
      },
      issues: ['not_in_library_path'],
      truncated: false,
    });

    renderWithServices(stub.services, TagDetailsSheet, {
      file: sampleFile,
      onclose: () => {},
    });

    expect(
      screen.getByText(
        'Dieser Ordner (und seine übergeordneten Ordner) wurde noch nie in Kodis Musikbibliothek eingelesen und wird beim Aktualisieren übersprungen.',
      ),
    ).toBeVisible();
    expect(screen.getByText('Descent')).toBeVisible();
    expect(screen.getByText('Tim Larkin')).toBeVisible();
    expect(screen.getByText('Myst 5')).toBeVisible();
  });
});
