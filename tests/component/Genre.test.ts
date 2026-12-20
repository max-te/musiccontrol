import { screen, waitFor } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { flushSync } from 'svelte';
import { describe, expect, it } from 'vitest';
import { kodiAlbumId, kodiGenreId } from '../../src/lib/library/ids';
import { GenreNotFoundError } from '../../src/lib/library/repository';
import type { AlbumSummary } from '../../src/lib/library/types';
import Genre from '../../src/routes/Genre.svelte';
import { renderWithServices, stubServices } from '../helpers/stub-services';

const genreId = kodiGenreId(3);

function makeAlbum(id: number, title: string): AlbumSummary {
  return {
    id: kodiAlbumId(id),
    title,
    displayArtist: 'ABBA',
    sortTitle: title.toLowerCase(),
    sortArtist: 'abba',
  };
}

const arrival = makeAlbum(1, 'Arrival');
const waterloo = makeAlbum(2, 'Waterloo');

describe('Genre', () => {
  it('renders the genre name and sorted album links', async () => {
    const stub = stubServices();
    stub.library.getGenreAlbums.mockResolvedValue({
      genre: { id: genreId, name: 'Pop' },
      albums: [waterloo, arrival],
    });
    renderWithServices(stub.services, Genre, { id: genreId });

    expect(await screen.findByRole('heading', { level: 1, name: 'Pop' })).toBeVisible();
    const links = screen.getAllByRole('link', { name: /Arrival|Waterloo/ });
    expect(links.map((link) => link.getAttribute('href'))).toEqual([
      `#/album/${encodeURIComponent(arrival.id)}`,
      `#/album/${encodeURIComponent(waterloo.id)}`,
    ]);
  });

  it('shows the empty message when the genre has no albums', async () => {
    const stub = stubServices();
    stub.library.getGenreAlbums.mockResolvedValue({
      genre: { id: genreId, name: 'Pop' },
      albums: [],
    });
    renderWithServices(stub.services, Genre, { id: genreId });

    expect(await screen.findByText('Keine Alben in diesem Genre.')).toBeVisible();
  });

  it('shows the not-found message with a link back to search', async () => {
    const stub = stubServices();
    stub.library.getGenreAlbums.mockRejectedValue(new GenreNotFoundError(genreId));
    renderWithServices(stub.services, Genre, { id: genreId });

    expect(await screen.findByText('Dieses Genre gibt es nicht mehr.')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Zur Suche' })).toHaveAttribute('href', '#/search');
  });

  it('retries generic errors and keeps loaded albums on refresh failure', async () => {
    const stub = stubServices();
    stub.library.getGenreAlbums
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce({ genre: { id: genreId, name: 'Pop' }, albums: [arrival] })
      .mockRejectedValueOnce(new Error('offline'));
    renderWithServices(stub.services, Genre, { id: genreId });

    expect(await screen.findByText('Das Genre konnte nicht geladen werden.')).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Erneut versuchen' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Pop' })).toBeVisible();

    stub.connection.drop();
    flushSync();
    stub.connection.connect();
    await waitFor(() => expect(stub.library.getGenreAlbums).toHaveBeenCalledTimes(3));
    expect(screen.getByRole('link', { name: /Arrival/ })).toBeVisible();
    expect(screen.queryByText('Das Genre konnte nicht geladen werden.')).toBeNull();
  });
});
