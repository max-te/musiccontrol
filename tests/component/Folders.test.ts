import { fireEvent, screen, waitFor, within } from '@testing-library/svelte';
import { afterEach, describe, expect, it } from 'vitest';
import { toasts } from '../../src/ui/toasts.svelte';
import { FolderNotFoundError } from '../../src/lib/files/files-service';
import type { FolderFile, FolderListing, MusicSource } from '../../src/lib/files/types';
import { kodiAlbumId, kodiArtistId } from '../../src/lib/library/ids';
import Folders from '../../src/routes/Folders.svelte';
import { renderWithServices, stubServices } from '../helpers/stub-services';

afterEach(() => {
  toasts.items = [];
});

const sources: MusicSource[] = [
  { path: '/music/', label: 'Musik' },
  { path: 'smb://nas/vinyl/', label: 'Vinyl' },
];

const scannedFile: FolderFile = {
  path: '/music/Rock/01_track.flac',
  filename: '01_track.flac',
  duration: 210,
  tagTitle: 'Waterloo',
  tagArtist: 'ABBA',
  tagAlbum: 'Waterloo',
  track: null,
  songId: 12,
  albumId: kodiAlbumId(1),
  artists: [{ id: kodiArtistId(1), name: 'ABBA' }],
};

const unscannedFile: FolderFile = {
  path: '/music/Rock/02_demo.mp3',
  filename: '02_demo.mp3',
  duration: 95,
  tagTitle: 'Rough Mix',
  tagArtist: 'Demo',
  tagAlbum: '',
  track: null,
  songId: null,
  albumId: null,
  artists: [],
};

const listing: FolderListing = {
  path: '/music/Rock/',
  dirs: [{ path: '/music/Rock/Live/', name: 'Live' }],
  files: [scannedFile, unscannedFile],
};

describe('Folders sources root', () => {
  it('lists configured music sources with links and path subtitle when distinct', async () => {
    const stub = stubServices();
    stub.files.getSources.mockResolvedValue(sources);
    renderWithServices(stub.services, Folders, { path: null });
    expect(screen.getByRole('heading', { level: 1, name: 'Ordner' })).toBeVisible();
    const musikLink = await screen.findByRole('link', { name: /Musik/ });
    expect(musikLink).toHaveAttribute('href', '#/folders?path=%2Fmusic%2F');
    expect(within(musikLink).getByText('/music/')).toBeVisible();
    const vinylLink = screen.getByRole('link', { name: /Vinyl/ });
    expect(vinylLink).toHaveAttribute('href', '#/folders?path=smb%3A%2F%2Fnas%2Fvinyl%2F');
  });

  it('shows an empty message when no sources are configured', async () => {
    const stub = stubServices();
    stub.files.getSources.mockResolvedValue([]);
    renderWithServices(stub.services, Folders, { path: null });
    expect(await screen.findByText('In Kodi sind keine Musikquellen eingerichtet.')).toBeVisible();
  });
});

describe('Folders directory view', () => {
  it('renders breadcrumbs, subfolders first, raw filenames, library status and counts', async () => {
    const stub = stubServices();
    stub.files.getSources.mockResolvedValue(sources);
    stub.files.getDirectory.mockResolvedValue(listing);
    renderWithServices(stub.services, Folders, { path: '/music/Rock/' });

    await screen.findByText('01_track.flac');
    expect(screen.getByRole('heading', { level: 1, name: 'Rock' })).toBeVisible();
    const crumbs = screen.getByRole('navigation', { name: 'Ordner' });
    expect(within(crumbs).getByRole('link', { name: 'Ordner' })).toHaveAttribute(
      'href',
      '#/folders',
    );
    expect(within(crumbs).getByRole('link', { name: 'Musik' })).toHaveAttribute(
      'href',
      '#/folders?path=%2Fmusic%2F',
    );

    expect(screen.getByText('2 Dateien · 1 nicht in der Bibliothek')).toBeVisible();
    const list = screen.getByRole('list');
    const items = within(list).getAllByRole('listitem');
    expect(items).toHaveLength(3);
    expect(within(items[0]!).getByRole('link', { name: 'Live' })).toHaveAttribute(
      'href',
      '#/folders?path=%2Fmusic%2FRock%2FLive%2F',
    );
    expect(within(items[1]!).getByText('01_track.flac')).toBeVisible();
    expect(within(items[1]!).getByText('ABBA — Waterloo')).toBeVisible();
    expect(within(items[2]!).getByText('02_demo.mp3')).toBeVisible();
    expect(within(items[2]!).getByText('Nicht in der Bibliothek · Demo — Rough Mix')).toBeVisible();
  });

  it('plays all audio files starting at the tapped file, and handles Play and Shuffle', async () => {
    const stub = stubServices();
    stub.files.getSources.mockResolvedValue(sources);
    stub.files.getDirectory.mockResolvedValue(listing);
    renderWithServices(stub.services, Folders, { path: '/music/Rock/' });

    await fireEvent.click(await screen.findByRole('button', { name: /02_demo\.mp3/ }));
    expect(stub.playback.playItems).toHaveBeenLastCalledWith(
      [{ songid: 12 }, { file: '/music/Rock/02_demo.mp3' }],
      1,
    );

    await fireEvent.click(screen.getByRole('button', { name: 'Abspielen' }));
    expect(stub.playback.playItems).toHaveBeenLastCalledWith(
      [{ songid: 12 }, { file: '/music/Rock/02_demo.mp3' }],
      0,
    );

    await fireEvent.click(screen.getByRole('button', { name: 'Zufällig' }));
    expect(stub.playback.playItems).toHaveBeenLastCalledWith(
      [{ songid: 12 }, { file: '/music/Rock/02_demo.mp3' }],
      0,
      { shuffled: true },
    );
  });

  it('queues all audio files from the folder header menu', async () => {
    const stub = stubServices();
    stub.files.getSources.mockResolvedValue(sources);
    stub.files.getDirectory.mockResolvedValue(listing);
    renderWithServices(stub.services, Folders, { path: '/music/Rock/' });

    await screen.findByText('01_track.flac');
    const header = screen.getByRole('banner');
    await fireEvent.click(within(header).getByRole('button', { name: 'Weitere Aktionen' }));
    const dialog = screen.getByRole('dialog', { name: 'Rock' });
    await fireEvent.click(within(dialog).getByRole('button', { name: 'Als Nächstes spielen' }));
    expect(stub.queue.playNextItems).toHaveBeenCalledWith([
      { songid: 12 },
      { file: '/music/Rock/02_demo.mp3' },
    ]);
  });

  it('disables playback controls when a folder has only subfolders', async () => {
    const stub = stubServices();
    stub.files.getSources.mockResolvedValue(sources);
    stub.files.getDirectory.mockResolvedValue({
      path: '/music/Rock/',
      dirs: [{ path: '/music/Rock/Live/', name: 'Live' }],
      files: [],
    });
    renderWithServices(stub.services, Folders, { path: '/music/Rock/' });

    await screen.findByRole('link', { name: 'Live' });
    const header = screen.getByRole('banner');
    expect(within(header).getByRole('button', { name: 'Abspielen' })).toBeDisabled();
    expect(within(header).getByRole('button', { name: 'Zufällig' })).toBeDisabled();
    expect(within(header).getByRole('button', { name: 'Weitere Aktionen' })).toBeDisabled();
  });

  it('shows a clear not-found message with link back to folders', async () => {
    const stub = stubServices();
    stub.files.getSources.mockResolvedValue(sources);
    stub.files.getDirectory.mockRejectedValue(new FolderNotFoundError('/music/Missing/'));
    renderWithServices(stub.services, Folders, { path: '/music/Missing/' });

    expect(await screen.findByText('Dieser Ordner wurde nicht gefunden.')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Zurück zu Ordner' })).toHaveAttribute(
      'href',
      '#/folders',
    );
  });

  it('handles paths outside known sources gracefully', async () => {
    const stub = stubServices();
    stub.files.getSources.mockResolvedValue(sources);
    stub.files.getDirectory.mockResolvedValue({
      path: '/other/dir/',
      dirs: [],
      files: [unscannedFile],
    });
    renderWithServices(stub.services, Folders, { path: '/other/dir/' });

    await screen.findByText('02_demo.mp3');
    expect(screen.getByText('/other/dir/')).toBeVisible();
  });

  it('auto-inspects unscanned files on WebSocket when count is at or below the limit', async () => {
    const stub = stubServices();
    stub.connection.mode = 'websocket';
    stub.files.getSources.mockResolvedValue(sources);
    stub.files.getDirectory.mockResolvedValue(listing);
    stub.tagInspector.inspect.mockImplementation(async (files: readonly string[]) => {
      for (const file of files) stub.tagPending.add(file);
    });
    renderWithServices(stub.services, Folders, { path: '/music/Rock/' });

    await screen.findByText('02_demo.mp3');
    expect(stub.tagInspector.inspect).toHaveBeenCalledWith(['/music/Rock/02_demo.mp3']);
    expect(screen.getByText('0 / 1 geprüft…')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Tags werden geprüft…' })).toBeDisabled();
  });

  it('shows a manual Check tags button above 25 unscanned files and inspects on click', async () => {
    const manyFiles: FolderFile[] = Array.from({ length: 26 }, (_, i) => ({
      path: `/music/Big/track_${i}.mp3`,
      filename: `track_${i}.mp3`,
      duration: 120,
      tagTitle: '',
      tagArtist: '',
      tagAlbum: '',
      track: null,
      songId: null,
      albumId: null,
      artists: [],
    }));
    const stub = stubServices();
    stub.connection.mode = 'websocket';
    stub.files.getSources.mockResolvedValue(sources);
    stub.files.getDirectory.mockResolvedValue({
      path: '/music/Big/',
      dirs: [],
      files: manyFiles,
    });
    renderWithServices(stub.services, Folders, { path: '/music/Big/' });

    const button = await screen.findByRole('button', { name: 'Tags prüfen' });
    expect(screen.getByText('26 Dateien wurden nicht automatisch geprüft.')).toBeVisible();
    expect(stub.tagInspector.inspect).not.toHaveBeenCalled();

    await fireEvent.click(button);
    expect(stub.tagInspector.inspect).toHaveBeenCalledWith(
      manyFiles.map((f) => f.path),
      undefined,
    );
    expect(
      await screen.findByText('26 Dateien konnten nicht geprüft werden. Bitte erneut versuchen.'),
    ).toBeVisible();

    for (const file of manyFiles) {
      stub.tagReports.set(file.path, {
        file: file.path,
        status: 'ok',
        container: 'mp3',
        tagFormats: [],
        tags: {
          title: null,
          artist: null,
          albumArtist: null,
          album: null,
          track: null,
          disc: null,
          year: null,
          genre: null,
        },
        presentKeys: [],
        issues: ['no_tags'],
        truncated: false,
        hasArtwork: false,
      });
    }
    await waitFor(() => {
      expect(screen.getByText('26 Dateien geprüft · 26 mit Tag-Problemen')).toBeVisible();
    });
    expect(screen.getByRole('button', { name: 'Erneut prüfen' })).toBeVisible();
  });

  it('does not inspect or show Check tags button when connected over HTTP', async () => {
    const stub = stubServices();
    stub.connection.mode = 'http';
    stub.files.getSources.mockResolvedValue(sources);
    stub.files.getDirectory.mockResolvedValue({
      path: '/music/Rock/',
      dirs: [],
      files: [unscannedFile],
    });
    renderWithServices(stub.services, Folders, { path: '/music/Rock/' });

    await screen.findByText('02_demo.mp3');
    expect(stub.tagInspector.inspect).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'Tags prüfen' })).toBeNull();
  });

  it('renders diagnostic subtitle from tagInspector report', async () => {
    const stub = stubServices();
    stub.connection.mode = 'websocket';
    stub.files.getSources.mockResolvedValue(sources);
    stub.files.getDirectory.mockResolvedValue(listing);
    stub.tagReports.set('/music/Rock/02_demo.mp3', {
      file: '/music/Rock/02_demo.mp3',
      status: 'ok',
      container: 'mp3',
      tagFormats: ['id3v2.3'],
      tags: {
        title: null,
        artist: 'Chip',
        albumArtist: null,
        album: 'Retro',
        track: null,
        disc: null,
        year: null,
        genre: null,
      },
      presentKeys: ['TPE1', 'TALB'],
      issues: ['missing_title'],
      truncated: false,
      hasArtwork: false,
    });
    renderWithServices(stub.services, Folders, { path: '/music/Rock/' });

    expect(
      await screen.findByText('Nicht in der Bibliothek · Titel fehlt · Chip — Retro'),
    ).toBeVisible();
    expect(screen.getByText('1 Datei geprüft · 1 mit Tag-Problemen')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Erneut prüfen' })).toBeVisible();
  });

  it('flags files outside configured music sources even over HTTP', async () => {
    const outsideFile: FolderFile = {
      ...unscannedFile,
      path: '/outside/dir/03_stray.mp3',
      filename: '03_stray.mp3',
    };
    const stub = stubServices();
    stub.connection.mode = 'http';
    stub.files.getSources.mockResolvedValue(sources);
    stub.files.getDirectory.mockResolvedValue({
      path: '/outside/dir/',
      dirs: [],
      files: [outsideFile],
    });
    renderWithServices(stub.services, Folders, { path: '/outside/dir/' });

    expect(
      await screen.findByText('Nicht in der Bibliothek · Nicht in einer Musikquelle'),
    ).toBeVisible();
    expect(stub.tagInspector.inspect).not.toHaveBeenCalled();
  });

  it('renders excluded_from_scan and nomedia diagnostics from tagInspector reports', async () => {
    const excludedFile: FolderFile = {
      ...unscannedFile,
      path: '/music/Excluded/a.mp3',
      filename: 'a.mp3',
    };
    const nomediaFile: FolderFile = {
      ...unscannedFile,
      path: '/music/Excluded/b.mp3',
      filename: 'b.mp3',
    };
    const stub = stubServices();
    stub.connection.mode = 'websocket';
    stub.files.getSources.mockResolvedValue(sources);
    stub.files.getDirectory.mockResolvedValue({
      path: '/music/Excluded/',
      dirs: [],
      files: [excludedFile, nomediaFile],
    });
    stub.tagReports.set(excludedFile.path, {
      file: excludedFile.path,
      status: 'ok',
      container: 'mp3',
      tagFormats: ['id3v2.3'],
      tags: {
        title: 'A',
        artist: null,
        albumArtist: null,
        album: null,
        track: null,
        disc: null,
        year: null,
        genre: null,
      },
      presentKeys: ['TIT2'],
      issues: ['excluded_from_scan'],
      truncated: false,
      hasArtwork: false,
    });
    stub.tagReports.set(nomediaFile.path, {
      file: nomediaFile.path,
      status: 'ok',
      container: 'mp3',
      tagFormats: ['id3v2.3'],
      tags: {
        title: 'B',
        artist: null,
        albumArtist: null,
        album: null,
        track: null,
        disc: null,
        year: null,
        genre: null,
      },
      presentKeys: ['TIT2'],
      issues: ['nomedia'],
      truncated: false,
      hasArtwork: false,
    });
    renderWithServices(stub.services, Folders, { path: '/music/Excluded/' });

    expect(
      await screen.findByText(
        'Nicht in der Bibliothek · Vom Scan ausgeschlossen (advancedsettings.xml)',
      ),
    ).toBeVisible();
    expect(
      await screen.findByText('Nicht in der Bibliothek · Übersprungen (.nomedia)'),
    ).toBeVisible();
  });

  it('renders not_in_library_path diagnostic for unscanned folders', async () => {
    const davFile: FolderFile = {
      ...unscannedFile,
      path: 'dav://100.75.177.31/Audio/weeding/Myst%205%20End%20of%20Ages/01%20Descent.mp3',
      filename: '01 Descent.mp3',
    };
    const stub = stubServices();
    stub.connection.mode = 'websocket';
    stub.files.getSources.mockResolvedValue([
      ...sources,
      { path: 'dav://100.75.177.31/', label: 'media davs' },
    ]);
    stub.files.getDirectory.mockResolvedValue({
      path: 'dav://100.75.177.31/Audio/weeding/Myst%205%20End%20of%20Ages/',
      dirs: [],
      files: [davFile],
    });
    stub.tagReports.set(davFile.path, {
      file: davFile.path,
      status: 'ok',
      container: 'mp3',
      tagFormats: ['id3v2.3'],
      tags: {
        title: 'Descent',
        artist: 'Tim Larkin',
        albumArtist: null,
        album: 'Myst 5',
        track: null,
        disc: null,
        year: null,
        genre: null,
      },
      presentKeys: ['TIT2', 'TPE1', 'TALB'],
      issues: ['not_in_library_path'],
      truncated: false,
      hasArtwork: false,
    });
    renderWithServices(stub.services, Folders, {
      path: 'dav://100.75.177.31/Audio/weeding/Myst%205%20End%20of%20Ages/',
    });

    expect(await screen.findByText('Nicht in der Bibliothek · Ordner nie gescannt')).toBeVisible();
  });

  it('checks folder reason automatically even when a folder exceeds AUTO_INSPECT_LIMIT', async () => {
    const manyFiles: FolderFile[] = Array.from({ length: 26 }, (_, i) => ({
      path: `dav://nas/Audio/0%20A.D/track_${i}.mp3`,
      filename: `track_${i}.mp3`,
      duration: 120,
      tagTitle: '',
      tagArtist: '',
      tagAlbum: '',
      track: null,
      songId: null,
      albumId: null,
      artists: [],
    }));
    const stub = stubServices();
    stub.connection.mode = 'websocket';
    stub.files.getSources.mockResolvedValue([
      ...sources,
      { path: 'dav://nas/', label: 'media davs' },
    ]);
    stub.files.getDirectory.mockResolvedValue({
      path: 'dav://nas/Audio/0%20A.D/',
      dirs: [],
      files: manyFiles,
    });
    stub.folderReasons.set('dav://nas/Audio/0%20A.D/', 'not_in_library_path');
    renderWithServices(stub.services, Folders, { path: 'dav://nas/Audio/0%20A.D/' });

    expect(
      await screen.findByText(
        'Dieser Ordner ist nicht in Kodis Musikbibliothek. 26 Dateien wurden nicht automatisch geprüft.',
      ),
    ).toBeVisible();
    expect(stub.tagInspector.checkFolder).toHaveBeenCalledWith('dav://nas/Audio/0%20A.D/');
    expect(stub.tagInspector.inspect).not.toHaveBeenCalled();
    expect(screen.getAllByText('Nicht in der Bibliothek · Ordner nie gescannt')).toHaveLength(26);
  });
});
