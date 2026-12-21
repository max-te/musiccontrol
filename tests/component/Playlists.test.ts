import { fireEvent, screen, waitFor, within } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { flushSync } from 'svelte';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PlaylistHelperError } from '../../src/lib/playlists/errors';
import Playlists from '../../src/routes/Playlists.svelte';
import { toasts } from '../../src/ui/toasts.svelte';
import { renderWithServices, stubServices } from '../helpers/stub-services';

afterEach(() => {
  toasts.items = [];
  vi.restoreAllMocks();
});

describe('Playlists', () => {
  it('shows only the live-connection message in HTTP mode', () => {
    const stub = stubServices();
    stub.connection.mode = 'http';
    renderWithServices(stub.services, Playlists, {});

    expect(
      screen.getByText('Playlisten sind ohne Live-Verbindung zu Kodi nicht verfügbar.'),
    ).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Neue Playlist' })).toBeNull();
    expect(stub.playlistService.list).not.toHaveBeenCalled();
  });

  it('keeps loaded playlists on screen while HTTP is parked for the background', async () => {
    const stub = stubServices();
    stub.playlistService.list.mockResolvedValue(['Morgen', 'Sonntag']);
    renderWithServices(stub.services, Playlists, {});
    await screen.findByRole('link', { name: 'Morgen' });

    stub.connection.mode = 'http';
    stub.connection.parked = true;
    flushSync();

    expect(screen.getByRole('link', { name: 'Morgen' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Neue Playlist' })).toBeDisabled();
    expect(
      screen.queryByText('Playlisten sind ohne Live-Verbindung zu Kodi nicht verfügbar.'),
    ).toBeNull();
  });

  it('shows loading, then renders playlist links', async () => {
    let resolve: (names: string[]) => void = () => {};
    const stub = stubServices();
    stub.playlistService.list.mockReturnValue(new Promise((r) => (resolve = r)));
    renderWithServices(stub.services, Playlists, {});

    expect(screen.getByText('Wird geladen …')).toBeVisible();
    resolve(['Morgen', 'Sonntag']);

    expect(await screen.findByRole('link', { name: 'Morgen' })).toHaveAttribute(
      'href',
      '#/playlist/Morgen',
    );
    expect(screen.getByRole('link', { name: 'Sonntag' })).toHaveAttribute(
      'href',
      '#/playlist/Sonntag',
    );
  });

  it('shows the empty message when there are no playlists', async () => {
    const stub = stubServices();
    renderWithServices(stub.services, Playlists, {});
    expect(await screen.findByText('Noch keine Playlists')).toBeVisible();
  });

  it('shows the error message and retries on button click', async () => {
    const stub = stubServices();
    stub.playlistService.list
      .mockRejectedValueOnce(new Error('timeout'))
      .mockResolvedValue(['Sonntag']);
    renderWithServices(stub.services, Playlists, {});

    expect(await screen.findByText('Die Playlisten konnten nicht geladen werden.')).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Erneut versuchen' }));
    expect(await screen.findByRole('link', { name: 'Sonntag' })).toBeVisible();
    expect(stub.playlistService.list).toHaveBeenCalledTimes(2);
  });

  it('reloads when a helper broadcast arrives', async () => {
    const stub = stubServices();
    stub.playlistService.list.mockResolvedValueOnce(['Alt']).mockResolvedValueOnce(['Alt', 'Neu']);
    renderWithServices(stub.services, Playlists, {});
    await screen.findByRole('link', { name: 'Alt' });

    stub.emitChange(['Neu']);
    expect(await screen.findByRole('link', { name: 'Neu' })).toBeVisible();
    expect(stub.playlistService.list).toHaveBeenCalledTimes(2);
  });

  it('disables creating a playlist while disconnected', async () => {
    const stub = stubServices();
    renderWithServices(stub.services, Playlists, {});
    await screen.findByText('Noch keine Playlists');

    stub.connection.drop();
    flushSync();

    expect(screen.getByRole('button', { name: 'Neue Playlist' })).toBeDisabled();
  });

  it('creates a playlist through the dialog', async () => {
    const stub = stubServices();
    stub.playlistService.list.mockResolvedValue(['Alt']);
    renderWithServices(stub.services, Playlists, {});
    await screen.findByRole('link', { name: 'Alt' });

    await userEvent.click(screen.getByRole('button', { name: 'Neue Playlist' }));
    const dialog = screen.getByRole('dialog', { name: 'Neue Playlist' });
    await fireEvent.input(within(dialog).getByRole('textbox', { name: 'Name' }), {
      target: { value: 'Sonntag' },
    });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Speichern' }));

    await waitFor(() =>
      expect(stub.playlistService.create).toHaveBeenCalledExactlyOnceWith('Sonntag', []),
    );
  });

  it('shows the failure toast and reloads when creation fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const stub = stubServices();
    stub.playlistService.list.mockResolvedValue(['Alt']);
    stub.playlistService.create.mockRejectedValueOnce(new PlaylistHelperError('exists'));
    renderWithServices(stub.services, Playlists, {});
    await screen.findByRole('link', { name: 'Alt' });

    await userEvent.click(screen.getByRole('button', { name: 'Neue Playlist' }));
    const dialog = screen.getByRole('dialog', { name: 'Neue Playlist' });
    await fireEvent.input(within(dialog).getByRole('textbox', { name: 'Name' }), {
      target: { value: 'Sonntag' },
    });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Speichern' }));

    await waitFor(() =>
      expect(toasts.items.map((toast) => toast.message)).toEqual([
        'Es gibt schon eine Playlist mit diesem Namen.',
      ]),
    );
    await waitFor(() => expect(stub.playlistService.list).toHaveBeenCalledTimes(2));
  });
});
