import { fireEvent, screen, waitFor, within } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { Route } from '../../src/lib/router/router.svelte';
import Sidebar from '../../src/routes/Sidebar.svelte';
import { renderWithServices, stubServices } from '../helpers/stub-services';

function setup({
  route = { name: 'library' } as Route,
  names = ['Morgen', 'Sonntag'],
  before = (_stub: ReturnType<typeof stubServices>) => {},
} = {}) {
  const stub = stubServices();
  stub.router.route = route;
  stub.playlistService.list.mockResolvedValue(names);
  before(stub);
  renderWithServices(stub.services, Sidebar, {});
  return stub;
}

const currentLinks = () =>
  screen.getAllByRole('link', { current: 'page' }).map((link) => link.textContent.trim());

describe('Sidebar', () => {
  it('links to every section and saved playlist', async () => {
    setup();
    await screen.findByRole('link', { name: 'Morgen' });
    const links = within(screen.getByRole('navigation')).getAllByRole('link');
    expect(links.map((link) => link.textContent.trim())).toEqual([
      'Mediathek',
      'Suche',
      'Alben',
      'Interpreten',
      'Ordner',
      'Playlisten',
      'Morgen',
      'Sonntag',
      'Einstellungen',
    ]);
    expect(currentLinks()).toEqual(['Mediathek']);
  });

  it('marks only the open playlist', async () => {
    setup({ route: { name: 'playlist', playlist: 'Morgen' } });
    await screen.findByRole('link', { name: 'Morgen' });
    expect(currentLinks()).toEqual(['Morgen']);
  });

  it('keeps the search text in the search link', () => {
    setup({
      route: { name: 'search', query: 'abba' },
      before: (stub) => {
        stub.search.query = 'abba';
      },
    });
    expect(screen.getByRole('link', { name: 'Suche' })).toHaveAttribute('href', '#/search?q=abba');
    expect(currentLinks()).toEqual(['Suche']);
  });

  it('hides the playlists and the button without a live connection', () => {
    const stub = setup({
      before: ({ connection }) => {
        connection.mode = 'http';
      },
    });
    expect(screen.queryByRole('button', { name: 'Neue Playlist' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Playlisten' })).toBeVisible();
    expect(stub.playlistService.list).not.toHaveBeenCalled();
  });

  it('says when the playlists cannot be loaded', async () => {
    setup({
      before: ({ playlistService }) => {
        playlistService.list.mockRejectedValue(new Error('timeout'));
      },
    });
    expect(await screen.findByText('Die Playlisten konnten nicht geladen werden.')).toBeVisible();
  });

  it('creates a playlist', async () => {
    const stub = setup();
    await screen.findByRole('link', { name: 'Morgen' });
    await userEvent.click(screen.getByRole('button', { name: 'Neue Playlist' }));
    const dialog = screen.getByRole('dialog', { name: 'Neue Playlist' });
    await fireEvent.input(within(dialog).getByRole('textbox', { name: 'Name' }), {
      target: { value: 'Abend' },
    });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Speichern' }));
    await waitFor(() =>
      expect(stub.playlistService.create).toHaveBeenCalledExactlyOnceWith('Abend', []),
    );
  });
});
