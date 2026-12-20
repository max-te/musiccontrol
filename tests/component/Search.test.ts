import { fireEvent, screen, waitFor, within } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { flushSync } from 'svelte';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { kodiAlbumId, kodiArtistId, kodiGenreId, kodiTrackId } from '../../src/lib/library/ids';
import type { AlbumDetail, SearchResults, Track } from '../../src/lib/library/types';
import Search from '../../src/routes/Search.svelte';
import { toasts } from '../../src/ui/toasts.svelte';
import { renderWithServices, stubServices } from '../helpers/stub-services';

const popId = kodiGenreId(1);
const abbaId = kodiArtistId(2);
const arrivalId = kodiAlbumId(3);

const track: Track = {
  id: kodiTrackId(1),
  title: 'Dancing Queen',
  displayArtist: 'ABBA',
  albumId: arrivalId,
  albumTitle: 'Arrival',
  disc: 1,
  trackNumber: 1,
  duration: 230,
};

const albumDetail: AlbumDetail = {
  id: arrivalId,
  title: 'Arrival',
  displayArtist: 'ABBA',
  sortTitle: 'arrival',
  sortArtist: 'abba',
  isCompilation: false,
  albumArtists: [{ id: abbaId, name: 'ABBA' }],
  tracks: [track],
  totalDuration: 230,
  discCount: 1,
};

const sampleResults: SearchResults = {
  artists: { items: [{ id: abbaId, name: 'ABBA', sortName: 'abba' }], total: 3 },
  albums: {
    items: [
      {
        id: arrivalId,
        title: 'Arrival',
        displayArtist: 'ABBA',
        sortTitle: 'arrival',
        sortArtist: 'abba',
      },
    ],
    total: 1,
  },
  tracks: { items: [track], total: 5 },
};

afterEach(() => {
  toasts.items = [];
  vi.restoreAllMocks();
});

describe('Search', () => {
  it('shows genres with loading and error/retry when the query is empty', async () => {
    let rejectFirst: (error: Error) => void = () => {};
    const stub = stubServices();
    stub.library.getGenres
      .mockReturnValueOnce(new Promise((_resolve, reject) => (rejectFirst = reject)))
      .mockResolvedValueOnce([{ id: popId, name: 'Pop' }]);
    renderWithServices(stub.services, Search, { query: '' });

    expect(screen.getByText('Wird geladen …')).toBeVisible();
    rejectFirst(new Error('offline'));

    expect(await screen.findByText('Die Genres konnten nicht geladen werden.')).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Erneut versuchen' }));
    expect(await screen.findByRole('link', { name: 'Pop' })).toHaveAttribute(
      'href',
      `#/genre/${encodeURIComponent(popId)}`,
    );
  });

  it('replaces the route on typing and renders grouped results with overflow counts', async () => {
    const stub = stubServices();
    stub.library.search.mockResolvedValue(sampleResults);
    renderWithServices(stub.services, Search, { query: '' });

    const input = screen.getByRole('searchbox', { name: 'Interpreten, Alben, Titel' });
    await fireEvent.input(input, { target: { value: 'ab' } });

    expect(stub.router.replace).toHaveBeenCalledWith({ name: 'search', query: 'ab' });
    expect(await screen.findByRole('link', { name: 'ABBA' })).toHaveAttribute(
      'href',
      `#/artist/${encodeURIComponent(abbaId)}`,
    );
    expect(screen.getByRole('link', { name: /Arrival/ })).toHaveAttribute(
      'href',
      `#/album/${encodeURIComponent(arrivalId)}`,
    );
    expect(screen.getByRole('button', { name: /Dancing Queen/ })).toBeVisible();
    expect(screen.getByText('2 weitere – Suche verfeinern')).toBeVisible();
    expect(screen.getByText('4 weitere – Suche verfeinern')).toBeVisible();
  });

  it('searches immediately on form submit and blurs the input', async () => {
    const stub = stubServices();
    stub.searchDelay.ms = 5_000;
    stub.library.search.mockResolvedValue(sampleResults);
    renderWithServices(stub.services, Search, { query: '' });

    const input = screen.getByRole('searchbox', { name: 'Interpreten, Alben, Titel' });
    input.focus();
    await fireEvent.input(input, { target: { value: 'ab' } });
    expect(stub.library.search).not.toHaveBeenCalled();

    await fireEvent.submit(input.closest('form')!);
    expect(stub.library.search).toHaveBeenCalledExactlyOnceWith('ab');
    expect(input).not.toHaveFocus();
  });

  it('searches immediately for a new initial query and preserves results when returning with the same query', async () => {
    const stub = stubServices();
    stub.library.search.mockResolvedValue(sampleResults);
    const first = renderWithServices(stub.services, Search, { query: 'ab' });
    await screen.findByRole('link', { name: 'ABBA' });
    expect(stub.library.search).toHaveBeenCalledOnce();
    first.unmount();

    renderWithServices(stub.services, Search, { query: 'ab' });
    expect(screen.getByRole('link', { name: 'ABBA' })).toBeVisible();
    expect(stub.library.search).toHaveBeenCalledOnce();
  });

  it('shows the preparing hint only while live and syncing the mirror', () => {
    const stub = stubServices();
    renderWithServices(stub.services, Search, { query: '' });
    const hint = 'Bibliothek wird vorbereitet – die fehlertolerante Suche ist gleich verfügbar.';
    expect(screen.queryByText(hint)).toBeNull();

    stub.mirror.status = 'syncing';
    flushSync();
    expect(screen.getByText(hint)).toBeVisible();

    stub.library.source = 'mirror';
    flushSync();
    expect(screen.queryByText(hint)).toBeNull();
  });

  it('plays tracks in their album, opens the track menu, disables offline, and toasts playback errors', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const stub = stubServices();
    stub.library.search.mockResolvedValue(sampleResults);
    stub.library.getAlbum.mockResolvedValueOnce(albumDetail);
    renderWithServices(stub.services, Search, { query: 'ab' });

    const trackButton = await screen.findByRole('button', { name: /Dancing Queen/ });
    await userEvent.click(trackButton);
    await waitFor(() =>
      expect(stub.playback.playTracks).toHaveBeenCalledExactlyOnceWith(albumDetail.tracks, 0),
    );

    await fireEvent.click(
      screen.getByRole('button', { name: 'Weitere Aktionen', description: 'Dancing Queen' }),
    );
    const menu = screen.getByRole('dialog', { name: 'Dancing Queen' });
    await fireEvent.click(within(menu).getByRole('button', { name: 'Als Nächstes spielen' }));
    expect(stub.queue.playNext).toHaveBeenCalledWith([track]);

    toasts.items = [];
    stub.library.getAlbum.mockRejectedValueOnce(new Error('network'));
    await userEvent.click(trackButton);
    await waitFor(() =>
      expect(toasts.items.map((toast) => toast.message)).toEqual(['Wiedergabe fehlgeschlagen']),
    );

    stub.connection.drop();
    flushSync();
    expect(trackButton).toBeDisabled();
  });

  it('shows empty results and error with retry', async () => {
    const stub = stubServices();
    stub.library.search.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({
      artists: { items: [], total: 0 },
      albums: { items: [], total: 0 },
      tracks: { items: [], total: 0 },
    });
    renderWithServices(stub.services, Search, { query: 'zz' });

    expect(await screen.findByText('Die Suche ist fehlgeschlagen.')).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Erneut versuchen' }));
    expect(await screen.findByText('Nichts gefunden für „zz“.')).toBeVisible();
  });
});
