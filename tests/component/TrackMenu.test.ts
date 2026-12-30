import { fireEvent, screen, within } from '@testing-library/svelte';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { toasts } from '../../src/ui/toasts.svelte';
import type { FolderFile } from '../../src/lib/files/types';
import { kodiAlbumId, kodiArtistId, kodiTrackId } from '../../src/lib/library/ids';
import type { Track } from '../../src/lib/library/types';
import type { Route } from '../../src/lib/router/router.svelte';
import TrackMenu from '../../src/routes/TrackMenu.svelte';
import { renderWithServices, stubServices } from '../helpers/stub-services';

afterEach(() => {
  toasts.items = [];
});

const tracks: Track[] = [
  {
    id: kodiTrackId(1),
    title: 'Waterloo',
    displayArtist: 'ABBA',
    albumId: kodiAlbumId(1),
    albumTitle: 'Waterloo',
    disc: 1,
    trackNumber: 1,
    duration: 60,
  },
];

function show(
  mode: 'websocket' | 'http',
  onclose: () => void = () => {},
  { shown = tracks, route }: { shown?: Track[]; route?: Route } = {},
) {
  const stub = stubServices();
  stub.connection.mode = mode;
  if (route) stub.router.route = route;
  renderWithServices(stub.services, TrackMenu, {
    target: { title: 'Waterloo', tracks: shown },
    onclose,
  });
  return stub;
}

describe('TrackMenu', () => {
  it('offers adding to a playlist over the live connection', () => {
    show('websocket');
    expect(screen.getByRole('button', { name: 'Zur Playlist hinzufügen…' })).toBeEnabled();
  });

  it('disables adding to a playlist in HTTP mode', () => {
    show('http');
    expect(screen.getByRole('button', { name: 'Zur Playlist hinzufügen…' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Als Nächstes spielen' })).toBeEnabled();
  });

  it('closes the menu and opens the playlist picker', async () => {
    const onclose = vi.fn();
    show('websocket', onclose);
    expect(screen.queryByRole('dialog', { name: 'Zur Playlist hinzufügen' })).toBeNull();
    await fireEvent.click(screen.getByRole('button', { name: 'Zur Playlist hinzufügen…' }));
    expect(onclose).toHaveBeenCalledOnce();
    expect(screen.getByRole('dialog', { name: 'Zur Playlist hinzufügen' })).toBeVisible();
  });

  it('goes to the album of a single track', async () => {
    const stub = show('websocket');
    await fireEvent.click(screen.getByRole('button', { name: 'Zum Album' }));
    expect(stub.router.navigate).toHaveBeenCalledExactlyOnceWith({
      name: 'album',
      id: kodiAlbumId(1),
    });
  });

  it('offers no album link on the album page', () => {
    show('websocket', () => {}, { route: { name: 'album', id: kodiAlbumId(1) } });
    expect(screen.queryByRole('button', { name: 'Zum Album' })).toBeNull();
  });

  it('offers no album link for several tracks', () => {
    const second = { ...tracks[0]!, id: kodiTrackId(2), title: 'Hasta Mañana', trackNumber: 2 };
    show('websocket', () => {}, { shown: [...tracks, second] });
    expect(screen.queryByRole('button', { name: 'Zum Album' })).toBeNull();
  });

  describe('artists of a single track', () => {
    const abba = { id: kodiArtistId(1), name: 'ABBA' };
    const queen = { id: kodiArtistId(2), name: 'Queen' };

    it('goes straight to the only artist', async () => {
      const stub = stubServices();
      stub.library.getTrackArtists.mockResolvedValue([abba]);
      renderWithServices(stub.services, TrackMenu, {
        target: { title: 'Waterloo', tracks },
        onclose: () => {},
      });
      await fireEvent.click(await screen.findByRole('button', { name: 'Zum Interpreten' }));
      expect(stub.router.navigate).toHaveBeenCalledExactlyOnceWith({
        name: 'artist',
        id: abba.id,
      });
    });

    it('asks which artist when there are several', async () => {
      const stub = stubServices();
      stub.library.getTrackArtists.mockResolvedValue([abba, queen]);
      renderWithServices(stub.services, TrackMenu, {
        target: { title: 'Waterloo', tracks },
        onclose: () => {},
      });
      await fireEvent.click(await screen.findByRole('button', { name: 'Zum Interpreten' }));
      const chooser = screen.getByRole('dialog', { name: 'Zum Interpreten' });
      await fireEvent.click(within(chooser).getByRole('button', { name: 'Queen' }));
      expect(stub.router.navigate).toHaveBeenCalledExactlyOnceWith({
        name: 'artist',
        id: queen.id,
      });
    });

    it('leaves out the artist whose page is open', async () => {
      const stub = stubServices();
      stub.router.route = { name: 'artist', id: abba.id };
      stub.library.getTrackArtists.mockResolvedValue([abba]);
      renderWithServices(stub.services, TrackMenu, {
        target: { title: 'Waterloo', tracks },
        onclose: () => {},
      });
      await screen.findByRole('button', { name: 'Zum Album' });
      expect(screen.queryByRole('button', { name: 'Zum Interpreten' })).toBeNull();
    });

    it('looks up no artists for several tracks', () => {
      const stub = stubServices();
      const second = { ...tracks[0]!, id: kodiTrackId(2) };
      renderWithServices(stub.services, TrackMenu, {
        target: { title: 'Waterloo', tracks: [...tracks, second] },
        onclose: () => {},
      });
      expect(stub.library.getTrackArtists).not.toHaveBeenCalled();
    });
  });

  it('lists queueing, playlist, navigation and host actions in that order', async () => {
    const stub = stubServices();
    stub.library.getTrackArtists.mockResolvedValue([{ id: kodiArtistId(1), name: 'ABBA' }]);
    renderWithServices(stub.services, TrackMenu, {
      target: {
        title: 'Waterloo',
        tracks,
        position: [{ label: 'Eigene Aktion', onselect: () => {} }],
      },
      onclose: () => {},
    });
    await screen.findByRole('button', { name: 'Zum Interpreten' });
    const labels = within(screen.getByRole('dialog', { name: 'Waterloo' }))
      .getAllByRole('button')
      .map((button) => button.textContent?.trim());
    expect(labels).toEqual([
      'Als Nächstes spielen',
      'Zur Warteschlange hinzufügen',
      'Zur Playlist hinzufügen…',
      'Zum Album',
      'Zum Interpreten',
      'Eigene Aktion',
      'Abbrechen',
    ]);
  });

  describe('folder links and folder file targets', () => {
    it('shows Go to folder for a single library track and navigates to its directory', async () => {
      const stub = stubServices();
      stub.library.getTrackFile.mockResolvedValue('/music/ABBA/01 Waterloo.flac');
      renderWithServices(stub.services, TrackMenu, {
        target: { title: 'Waterloo', tracks },
        onclose: () => {},
      });
      await fireEvent.click(await screen.findByRole('button', { name: 'Zum Ordner' }));
      expect(stub.library.getTrackFile).toHaveBeenCalledWith(tracks[0]!.id);
      expect(stub.router.navigate).toHaveBeenCalledExactlyOnceWith({
        name: 'folders',
        path: '/music/ABBA/',
      });
    });

    it('shows Go to folder for an unscanned queued item without calling library lookup', async () => {
      const stub = stubServices();
      renderWithServices(stub.services, TrackMenu, {
        target: {
          title: 'Loose Track',
          queued: {
            trackId: null,
            artists: [],
            file: '/music/loose/01.mp3',
          },
        },
        onclose: () => {},
      });
      await fireEvent.click(screen.getByRole('button', { name: 'Zum Ordner' }));
      expect(stub.library.getTrackFile).not.toHaveBeenCalled();
      expect(stub.router.navigate).toHaveBeenCalledExactlyOnceWith({
        name: 'folders',
        path: '/music/loose/',
      });
    });

    it('hides Go to folder when already viewing that folder regardless of trailing slash', async () => {
      const stub = stubServices();
      stub.router.route = { name: 'folders', path: '/music/loose' };
      const file: FolderFile = {
        path: '/music/loose/01.mp3',
        filename: '01.mp3',
        duration: 120,
        tagTitle: '',
        tagArtist: '',
        tagAlbum: '',
        track: null,
        songId: null,
        albumId: null,
        artists: [],
      };
      renderWithServices(stub.services, TrackMenu, {
        target: { title: '01.mp3', file },
        onclose: () => {},
      });
      expect(screen.queryByRole('button', { name: 'Zum Ordner' })).toBeNull();
    });

    it('enqueues an unscanned folder file by path and hides library-only actions', async () => {
      const stub = stubServices();
      const file: FolderFile = {
        path: '/music/unscanned/01.flac',
        filename: '01.flac',
        duration: 120,
        tagTitle: '',
        tagArtist: '',
        tagAlbum: '',
        track: null,
        songId: null,
        albumId: null,
        artists: [],
      };
      renderWithServices(stub.services, TrackMenu, {
        target: { title: '01.flac', file },
        onclose: () => {},
      });
      expect(screen.queryByRole('button', { name: 'Zur Playlist hinzufügen…' })).toBeNull();
      expect(screen.queryByRole('button', { name: 'Zum Album' })).toBeNull();
      expect(screen.queryByRole('button', { name: 'Zum Interpreten' })).toBeNull();
      await fireEvent.click(screen.getByRole('button', { name: 'Als Nächstes spielen' }));
      expect(stub.queue.playNextItems).toHaveBeenCalledWith([{ file: '/music/unscanned/01.flac' }]);
    });

    it('enqueues a scanned folder file by songid and shows library actions', async () => {
      const stub = stubServices();
      const file: FolderFile = {
        path: '/music/ABBA/01.flac',
        filename: '01.flac',
        duration: 180,
        tagTitle: 'Waterloo',
        tagArtist: 'ABBA',
        tagAlbum: 'Waterloo',
        track: null,
        songId: 12,
        albumId: kodiAlbumId(1),
        artists: [{ id: kodiArtistId(1), name: 'ABBA' }],
      };
      renderWithServices(stub.services, TrackMenu, {
        target: { title: '01.flac', file },
        onclose: () => {},
      });
      expect(screen.getByRole('button', { name: 'Zur Playlist hinzufügen…' })).toBeEnabled();
      expect(screen.getByRole('button', { name: 'Zum Album' })).toBeEnabled();
      expect(screen.getByRole('button', { name: 'Zum Interpreten' })).toBeEnabled();
      await fireEvent.click(screen.getByRole('button', { name: 'Zur Warteschlange hinzufügen' }));
      expect(stub.queue.appendItems).toHaveBeenCalledWith([{ songid: 12 }]);
    });

    it('clears previous track lookup actions immediately when target changes directly', async () => {
      const stub = stubServices();
      stub.library.getTrackArtists.mockResolvedValue([{ id: kodiArtistId(1), name: 'ABBA' }]);
      stub.library.getTrackFile.mockResolvedValue('/music/ABBA/01.flac');
      const view = renderWithServices(stub.services, TrackMenu, {
        target: { title: 'Waterloo', tracks },
        onclose: () => {},
      });
      await screen.findByRole('button', { name: 'Zum Ordner' });
      expect(screen.getByRole('button', { name: 'Zum Interpreten' })).toBeVisible();

      stub.library.getTrackArtists.mockImplementation(() => new Promise(() => {}));
      stub.library.getTrackFile.mockImplementation(() => new Promise(() => {}));
      await view.rerender({
        target: {
          title: 'Other',
          tracks: [{ ...tracks[0]!, id: kodiTrackId(99), title: 'Other' }],
        },
      });
      expect(screen.queryByRole('button', { name: 'Zum Ordner' })).toBeNull();
      expect(screen.queryByRole('button', { name: 'Zum Interpreten' })).toBeNull();
    });

    it('shows tag inspection action for unscanned file over WebSocket and opens TagDetailsSheet', async () => {
      const stub = stubServices();
      stub.connection.mode = 'websocket';
      const file: FolderFile = {
        path: '/music/unscanned/01.mp3',
        filename: '01.mp3',
        duration: 120,
        tagTitle: '',
        tagArtist: 'Chip',
        tagAlbum: 'Retro',
        track: null,
        songId: null,
        albumId: null,
        artists: [],
      };
      renderWithServices(stub.services, TrackMenu, {
        target: { title: '01.mp3', file },
        onclose: () => {},
      });

      expect(screen.getByRole('button', { name: 'Als Nächstes spielen' })).toBeEnabled();
      expect(screen.getByRole('button', { name: 'Zur Warteschlange hinzufügen' })).toBeEnabled();
      await fireEvent.click(screen.getByRole('button', { name: 'Tag-Details' }));
      expect(screen.getByRole('dialog', { name: 'Audio-Tags' })).toBeVisible();
      expect(stub.tagInspector.inspect).toHaveBeenCalledExactlyOnceWith([file.path]);
    });

    it('shows tag inspection action for scanned folder files and library tracks with a file path', async () => {
      const scannedFile: FolderFile = {
        path: '/music/ABBA/01.flac',
        filename: '01.flac',
        duration: 180,
        tagTitle: 'Waterloo',
        tagArtist: 'ABBA',
        tagAlbum: 'Waterloo',
        track: null,
        songId: 12,
        albumId: kodiAlbumId(1),
        artists: [{ id: kodiArtistId(1), name: 'ABBA' }],
      };
      const scannedStub = stubServices();
      scannedStub.connection.mode = 'websocket';
      const scannedView = renderWithServices(scannedStub.services, TrackMenu, {
        target: { title: '01.flac', file: scannedFile },
        onclose: () => {},
      });
      expect(screen.getByRole('button', { name: 'Zur Playlist hinzufügen…' })).toBeEnabled();
      await fireEvent.click(screen.getByRole('button', { name: 'Tag-Details' }));
      expect(scannedStub.tagInspector.inspect).toHaveBeenCalledExactlyOnceWith([scannedFile.path]);
      scannedView.unmount();

      const libraryStub = stubServices();
      libraryStub.connection.mode = 'websocket';
      libraryStub.library.getTrackFile.mockResolvedValue('/music/ABBA/01.flac');
      const libraryView = renderWithServices(libraryStub.services, TrackMenu, {
        target: { title: 'Waterloo', tracks },
        onclose: () => {},
      });
      await fireEvent.click(await screen.findByRole('button', { name: 'Tag-Details' }));
      expect(libraryStub.tagInspector.inspect).toHaveBeenCalledExactlyOnceWith([
        '/music/ABBA/01.flac',
      ]);
      libraryView.unmount();
    });

    it('omits tag inspection action in HTTP mode and for multi-track selections', () => {
      const multiStub = stubServices();
      multiStub.connection.mode = 'websocket';
      const multiView = renderWithServices(multiStub.services, TrackMenu, {
        target: { title: 'Album', tracks: [...tracks, { ...tracks[0]!, id: kodiTrackId(99) }] },
        onclose: () => {},
      });
      expect(screen.queryByRole('button', { name: 'Tag-Details' })).toBeNull();
      multiView.unmount();

      const httpStub = stubServices();
      httpStub.connection.mode = 'http';
      const unscannedFile: FolderFile = {
        path: '/music/ABBA/01.flac',
        filename: '01.flac',
        duration: 180,
        tagTitle: 'Waterloo',
        tagArtist: 'ABBA',
        tagAlbum: 'Waterloo',
        track: null,
        songId: null,
        albumId: null,
        artists: [],
      };
      renderWithServices(httpStub.services, TrackMenu, {
        target: { title: '01.flac', file: unscannedFile },
        onclose: () => {},
      });
      expect(screen.queryByRole('button', { name: 'Tag-Details' })).toBeNull();
    });
  });
});
