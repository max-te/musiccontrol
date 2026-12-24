import { fireEvent, screen, within } from '@testing-library/svelte';
import { describe, expect, it, vi } from 'vitest';
import { kodiAlbumId, kodiArtistId, kodiTrackId } from '../../src/lib/library/ids';
import type { Track } from '../../src/lib/library/types';
import type { Route } from '../../src/lib/router/router.svelte';
import TrackMenu from '../../src/routes/TrackMenu.svelte';
import { renderWithServices, stubServices } from '../helpers/stub-services';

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
});
