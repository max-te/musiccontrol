import { screen, waitFor } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { flushSync } from 'svelte';
import { describe, expect, it } from 'vite-plus/test';
import { kodiAlbumId, kodiTrackId } from '../../src/lib/library/ids';
import type { AlbumSummary } from '../../src/lib/library/types';
import type { NowPlaying } from '../../src/lib/player/now-playing';
import ShelfPage from '../../src/routes/ShelfPage.svelte';
import { renderWithServices, stubServices } from '../helpers/stub-services';

const arrival: AlbumSummary = {
  id: kodiAlbumId(3),
  title: 'Arrival',
  displayArtist: 'ABBA',
  sortTitle: 'arrival',
  sortArtist: 'abba',
};

function playing(track: number): NowPlaying {
  return {
    trackId: kodiTrackId(track),
    title: `Track ${track}`,
    artist: 'ABBA',
    artists: [],
    album: 'Arrival',
    albumId: arrival.id,
  };
}

describe('ShelfPage', () => {
  it('shows the shelf title and its albums', async () => {
    const stub = stubServices();
    stub.shelfPages.played.load.mockResolvedValue([arrival]);
    renderWithServices(stub.services, ShelfPage, { shelf: 'played' });
    expect(screen.getByRole('heading', { level: 1, name: 'Zuletzt gespielt' })).toBeVisible();
    expect(await screen.findByRole('link', { name: /Arrival/ })).toBeVisible();
    expect(stub.shelfPages.played.load).toHaveBeenCalledOnce();
  });

  it('says it is loading until the albums arrive', async () => {
    const stub = stubServices();
    stub.shelfPages.played.load.mockReturnValue(new Promise(() => {}));
    renderWithServices(stub.services, ShelfPage, { shelf: 'played' });
    expect(await screen.findByText('Wird geladen …')).toBeVisible();
  });

  it('says so when the list is empty', async () => {
    const stub = stubServices();
    renderWithServices(stub.services, ShelfPage, { shelf: 'top' });
    expect(await screen.findByText('Noch keine Alben.')).toBeVisible();
  });

  it('offers a retry when loading fails', async () => {
    const stub = stubServices();
    stub.shelfPages.added.load.mockRejectedValueOnce(new Error('offline'));
    renderWithServices(stub.services, ShelfPage, { shelf: 'added' });
    expect(await screen.findByText('Die Alben konnten nicht geladen werden.')).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Erneut versuchen' }));
    expect(stub.shelfPages.added.load).toHaveBeenCalledTimes(2);
  });

  it('waits for the connection before loading', async () => {
    const stub = stubServices();
    stub.connection.status = 'connecting';
    renderWithServices(stub.services, ShelfPage, { shelf: 'played' });
    expect(stub.shelfPages.played.load).not.toHaveBeenCalled();
    stub.connection.status = 'connected';
    flushSync();
    await waitFor(() => expect(stub.shelfPages.played.load).toHaveBeenCalledOnce());
  });

  it('reloads recently played when the track changes, not on every player update', async () => {
    const stub = stubServices();
    stub.player.item = playing(1);
    renderWithServices(stub.services, ShelfPage, { shelf: 'played' });
    await waitFor(() => expect(stub.shelfPages.played.load).toHaveBeenCalledOnce());

    stub.player.item = playing(1);
    flushSync();
    await Promise.resolve();
    expect(stub.shelfPages.played.load).toHaveBeenCalledOnce();

    stub.player.item = playing(2);
    flushSync();
    await waitFor(() => expect(stub.shelfPages.played.load).toHaveBeenCalledTimes(2));
  });

  it('does not reload recently added when the track changes', async () => {
    const stub = stubServices();
    stub.player.item = playing(1);
    renderWithServices(stub.services, ShelfPage, { shelf: 'added' });
    await waitFor(() => expect(stub.shelfPages.added.load).toHaveBeenCalledOnce());
    stub.player.item = playing(2);
    flushSync();
    await Promise.resolve();
    expect(stub.shelfPages.added.load).toHaveBeenCalledOnce();
  });
});
