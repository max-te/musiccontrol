import { fireEvent, screen } from '@testing-library/svelte';
import { describe, expect, it, vi } from 'vitest';
import { kodiAlbumId, kodiTrackId } from '../../src/lib/library/ids';
import type { Track } from '../../src/lib/library/types';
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

function show(mode: 'websocket' | 'http', onclose: () => void = () => {}) {
  const stub = stubServices();
  stub.connection.mode = mode;
  renderWithServices(stub.services, TrackMenu, {
    target: { title: 'Waterloo', tracks },
    onclose,
  });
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
});
