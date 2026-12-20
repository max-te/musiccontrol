import { fireEvent, screen } from '@testing-library/svelte';
import { describe, expect, it, vi } from 'vitest';
import { kodiAlbumId, kodiTrackId } from '../../src/lib/library/ids';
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
});
