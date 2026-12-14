import { flushSync } from 'svelte';
import { screen, waitFor } from '@testing-library/svelte';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { kodiAlbumId, kodiTrackId } from '../../src/lib/library/ids';
import type { Track } from '../../src/lib/library/types';
import PlaylistPicker from '../../src/routes/PlaylistPicker.svelte';
import { toasts } from '../../src/ui/toasts.svelte';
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

function setup(recent: string[], list: () => Promise<string[]> = async () => ['A', 'B', 'C']) {
  const stub = stubServices();
  stub.playlistService.list.mockImplementation(list);
  stub.recentPlaylists.names = recent;
  renderWithServices(stub.services, PlaylistPicker, {
    target: { title: 'Waterloo', tracks },
    onclose: () => {},
  });
  return stub;
}

const buttonNames = () =>
  screen
    .getAllByRole('button')
    .map((b) => b.textContent?.trim())
    .filter((t) => t !== 'Abbrechen');

afterEach(() => {
  toasts.items = [];
});

describe('PlaylistPicker', () => {
  it('lists recent playlists first without repeating them', async () => {
    setup(['B']);
    await screen.findByRole('button', { name: 'C' });
    expect(buttonNames()).toEqual(['Neue Playlist…', 'B', 'A', 'C']);
    expect(screen.getByRole('heading', { name: 'Zuletzt bearbeitet' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Alle Playlists' })).toBeInTheDocument();
  });

  it('without recent playlists there are no headings', async () => {
    setup([]);
    await screen.findByRole('button', { name: 'C' });
    expect(buttonNames()).toEqual(['Neue Playlist…', 'A', 'B', 'C']);
    expect(screen.queryByRole('heading')).toBeNull();
  });

  it('reports songs already present', async () => {
    const stub = setup([]);
    stub.playlistService.add.mockResolvedValue(0);
    (await screen.findByRole('button', { name: 'B' })).click();
    await waitFor(() => expect(toasts.items.map((t) => t.message)).toEqual(['Schon in „B“']));
    expect(stub.playlistService.add).toHaveBeenCalledWith('B', tracks);
  });

  it('disables every entry when the connection drops while open', async () => {
    const stub = setup([]);
    await screen.findByRole('button', { name: 'C' });
    flushSync(() => (stub.connection.status = 'reconnecting'));
    for (const name of ['Neue Playlist…', 'A', 'B', 'C']) {
      expect(screen.getByRole('button', { name })).toBeDisabled();
    }
  });

  it('says when the playlists could not be loaded', async () => {
    setup([], () => Promise.reject(new Error('timeout')));
    const error = await screen.findByRole('button', {
      name: 'Die Playlisten konnten nicht geladen werden.',
    });
    expect(error).toBeDisabled();
    expect(buttonNames()).toEqual([
      'Neue Playlist…',
      'Die Playlisten konnten nicht geladen werden.',
    ]);
  });
});
