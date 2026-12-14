import { screen } from '@testing-library/svelte';
import { describe, expect, it } from 'vite-plus/test';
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

function show(mode: 'websocket' | 'http') {
  const stub = stubServices();
  stub.connection.mode = mode;
  renderWithServices(stub.services, TrackMenu, {
    target: { title: 'Waterloo', tracks },
    onclose: () => {},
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
});
