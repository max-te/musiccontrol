import { fireEvent, screen, waitFor, within } from '@testing-library/svelte';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { kodiAlbumId, kodiTrackId } from '../../src/lib/library/ids';
import type { Track } from '../../src/lib/library/types';
import { PlaylistHelperError } from '../../src/lib/playlists/errors';
import type { PlaylistDetail } from '../../src/lib/playlists/types';
import Playlist from '../../src/routes/Playlist.svelte';
import { toasts } from '../../src/ui/toasts.svelte';
import { renderWithServices, stubServices } from '../helpers/stub-services';

function track(id: number, title: string): Track {
  return {
    id: kodiTrackId(id),
    title,
    displayArtist: 'ABBA',
    albumId: kodiAlbumId(1),
    albumTitle: 'Arrival',
    disc: 1,
    trackNumber: id,
    duration: 60,
  };
}

function detail(name: string, titles: readonly string[]): PlaylistDetail {
  const tracks = titles.map((title, i) => track(i + 1, title));
  return {
    name,
    entries: tracks.map((t, i) => ({
      kind: 'track',
      key: `${i}:/m/${t.title}.mp3`,
      file: `/m/${t.title}.mp3`,
      track: t,
    })),
    tracks,
    totalDuration: tracks.length * 60,
  };
}

function setup(name = 'Sonntag') {
  const stub = stubServices();
  stub.playlistService.get.mockResolvedValue(detail(name, ['Eins', 'Zwei', 'Drei']));
  const show = () => renderWithServices(stub.services, Playlist, { name });
  return { stub, show };
}

afterEach(() => {
  vi.restoreAllMocks();
  toasts.items = [];
});

describe('Playlist', () => {
  it('shows the gone message', async () => {
    const { stub, show } = setup();
    stub.playlistService.get.mockRejectedValue(new PlaylistHelperError('not_found'));
    show();
    expect(await screen.findByText('Diese Playlist gibt es nicht mehr.')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Playlisten' })).toHaveAttribute('href', '#/playlists');
  });

  it('failed reorder shows the toast and reloads', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
      height: 56,
    } as DOMRect);
    const { stub, show } = setup();
    stub.playlistService.move.mockRejectedValue(new PlaylistHelperError('failed'));
    const { container } = show();
    await screen.findByRole('button', { name: /Eins/ });

    const handle = container.querySelectorAll<HTMLElement>('.handle')[0]!;
    await fireEvent.pointerDown(handle, { clientY: 100, pointerId: 1 });
    await fireEvent.pointerMove(handle, { clientY: 212, pointerId: 1 });
    await fireEvent.pointerUp(handle, { clientY: 212, pointerId: 1 });

    expect(stub.playlistService.move).toHaveBeenCalledExactlyOnceWith('Sonntag', 0, 2);
    await waitFor(() => expect(stub.playlistService.get).toHaveBeenCalledTimes(2));
    expect(toasts.items.map((toast) => toast.message)).toEqual([
      'Playlist konnte nicht gespeichert werden',
    ]);
  });

  it('shows only the live-connection message in HTTP mode', () => {
    const { stub, show } = setup();
    stub.connection.mode = 'http';
    show();
    expect(
      screen.getByText('Playlisten sind ohne Live-Verbindung zu Kodi nicht verfügbar.'),
    ).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Abspielen' })).toBeNull();
    expect(stub.playlistService.get).not.toHaveBeenCalled();
  });

  it('reloads when a broadcast names this playlist', async () => {
    const { stub, show } = setup();
    show();
    await screen.findByRole('button', { name: /Eins/ });
    stub.emitChange(['Andere']);
    stub.emitChange(['Sonntag']);
    await waitFor(() => expect(stub.playlistService.get).toHaveBeenCalledTimes(2));
  });

  it('deletes after confirmation and returns to the list', async () => {
    const { stub, show } = setup();
    show();
    await screen.findByRole('button', { name: /Eins/ });
    await fireEvent.click(screen.getAllByRole('button', { name: 'Weitere Aktionen' })[0]!);
    const menu = screen.getByRole('dialog', { name: 'Sonntag' });
    await fireEvent.click(within(menu).getByRole('button', { name: 'Löschen' }));
    const confirm = screen.getByRole('dialog', { name: '„Sonntag“ löschen?' });
    await fireEvent.click(within(confirm).getByRole('button', { name: 'Löschen' }));
    expect(stub.playlistService.delete).toHaveBeenCalledExactlyOnceWith('Sonntag');
    await waitFor(() =>
      expect(stub.router.replace).toHaveBeenCalledExactlyOnceWith({ name: 'playlists' }),
    );
  });
});
