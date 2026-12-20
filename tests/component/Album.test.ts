import { fireEvent, screen, waitFor, within } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { flushSync } from 'svelte';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { kodiAlbumId, kodiArtistId, kodiTrackId } from '../../src/lib/library/ids';
import type { AlbumDetail, Track } from '../../src/lib/library/types';
import Album from '../../src/routes/Album.svelte';
import { toasts } from '../../src/ui/toasts.svelte';
import { renderWithServices, stubServices } from '../helpers/stub-services';

const abbaId = kodiArtistId(1);
const albumId = kodiAlbumId(10);

function makeTrack(id: number, title: string, disc = 1, trackNumber = id): Track {
  return {
    id: kodiTrackId(id),
    title,
    displayArtist: 'ABBA',
    albumId,
    albumTitle: 'Arrival',
    disc,
    trackNumber,
    duration: 120,
  };
}

function makeAlbum(overrides: Partial<AlbumDetail> = {}): AlbumDetail {
  const tracks = overrides.tracks ?? [
    makeTrack(1, 'When I Kissed the Teacher'),
    makeTrack(2, 'Dancing Queen'),
  ];
  return {
    id: albumId,
    title: 'Arrival',
    displayArtist: 'ABBA',
    year: 1976,
    sortTitle: 'arrival',
    sortArtist: 'abba',
    isCompilation: false,
    albumArtists: [{ id: abbaId, name: 'ABBA' }],
    tracks,
    totalDuration: tracks.reduce((sum, track) => sum + track.duration, 0),
    discCount: 1,
    ...overrides,
  };
}

afterEach(() => {
  toasts.items = [];
  vi.restoreAllMocks();
});

describe('Album', () => {
  it('loads the album, renders metadata and tracks, and navigates to a single artist', async () => {
    const album = makeAlbum();
    const stub = stubServices();
    stub.library.getAlbum.mockResolvedValue(album);
    renderWithServices(stub.services, Album, { id: albumId });

    expect(stub.album).toHaveBeenCalledExactlyOnceWith(albumId);
    expect(await screen.findByRole('heading', { level: 1, name: 'Arrival' })).toBeVisible();
    expect(screen.getByText('1976 · 2 Titel · 4:00')).toBeVisible();
    expect(screen.getByRole('button', { name: /When I Kissed the Teacher/ })).toBeVisible();
    expect(screen.getByRole('button', { name: /Dancing Queen/ })).toBeVisible();
    expect(screen.queryByRole('heading', { level: 2, name: /^CD / })).toBeNull();

    await userEvent.click(screen.getByRole('button', { name: 'ABBA' }));
    expect(stub.router.navigate).toHaveBeenCalledExactlyOnceWith({ name: 'artist', id: abbaId });
  });

  it('shows disc headings only for multi-disc albums and marks the playing track', async () => {
    const first = makeTrack(1, 'Disc One Song', 1, 1);
    const second = makeTrack(2, 'Disc Two Song', 2, 1);
    const stub = stubServices();
    stub.library.getAlbum.mockResolvedValue(makeAlbum({ tracks: [first, second], discCount: 2 }));
    stub.player.item = {
      trackId: second.id,
      title: second.title,
      artist: 'ABBA',
      artists: [],
      album: 'Arrival',
      albumId,
    };
    renderWithServices(stub.services, Album, { id: albumId });

    expect(await screen.findByRole('heading', { level: 2, name: 'CD 1' })).toBeVisible();
    expect(screen.getByRole('heading', { level: 2, name: 'CD 2' })).toBeVisible();
    expect(screen.getByRole('button', { name: /Disc One Song/ })).not.toHaveAttribute(
      'aria-current',
    );
    expect(screen.getByRole('button', { name: /Disc Two Song/ })).toHaveAttribute(
      'aria-current',
      'true',
    );
  });

  it('plays, shuffles, plays a track by index, and toasts on failure', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const album = makeAlbum();
    const stub = stubServices();
    stub.library.getAlbum.mockResolvedValue(album);
    renderWithServices(stub.services, Album, { id: albumId });
    await screen.findByRole('heading', { level: 1, name: 'Arrival' });

    await userEvent.click(screen.getByRole('button', { name: 'Abspielen' }));
    expect(stub.playback.playTracks).toHaveBeenLastCalledWith(album.tracks, 0, { shuffled: false });

    await userEvent.click(screen.getByRole('button', { name: 'Zufällig' }));
    expect(stub.playback.playTracks).toHaveBeenLastCalledWith(album.tracks, expect.any(Number), {
      shuffled: true,
    });

    stub.playback.playTracks.mockRejectedValueOnce(new Error('failed'));
    await userEvent.click(screen.getByRole('button', { name: /Dancing Queen/ }));
    expect(stub.playback.playTracks).toHaveBeenLastCalledWith(album.tracks, 1, { shuffled: false });
    await waitFor(() =>
      expect(toasts.items.map((toast) => toast.message)).toEqual(['Wiedergabe fehlgeschlagen']),
    );
  });

  it('disables playback and menus while disconnected', async () => {
    const album = makeAlbum();
    const stub = stubServices();
    stub.library.getAlbum.mockResolvedValue(album);
    renderWithServices(stub.services, Album, { id: albumId });
    await screen.findByRole('heading', { level: 1, name: 'Arrival' });

    stub.connection.drop();
    flushSync();

    expect(screen.getByRole('button', { name: 'Abspielen' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Zufällig' })).toBeDisabled();
    for (const more of screen.getAllByRole('button', { name: 'Weitere Aktionen' })) {
      expect(more).toBeDisabled();
    }
    expect(screen.getByRole('button', { name: /Dancing Queen/ })).toBeDisabled();
  });

  it('opens the track menu for the whole album or a single track', async () => {
    const album = makeAlbum();
    const stub = stubServices();
    stub.library.getAlbum.mockResolvedValue(album);
    renderWithServices(stub.services, Album, { id: albumId });
    const header = (await screen.findByRole('heading', { level: 1, name: 'Arrival' })).closest(
      'header',
    )!;

    await fireEvent.click(within(header).getByRole('button', { name: 'Weitere Aktionen' }));
    const albumMenu = screen.getByRole('dialog', { name: 'Arrival' });
    await fireEvent.click(within(albumMenu).getByRole('button', { name: 'Als Nächstes spielen' }));
    expect(stub.queue.playNext).toHaveBeenLastCalledWith(album.tracks);

    const trackMore = screen.getByRole('button', {
      name: 'Weitere Aktionen',
      description: 'Dancing Queen',
    });
    await fireEvent.click(trackMore);
    const trackMenu = screen.getByRole('dialog', { name: 'Dancing Queen' });
    await fireEvent.click(within(trackMenu).getByRole('button', { name: 'Als Nächstes spielen' }));
    expect(stub.queue.playNext).toHaveBeenLastCalledWith([album.tracks[1]]);
  });

  it('shows loading, retries after an error, and keeps loaded content on refresh failure', async () => {
    let rejectFirst: (error: Error) => void = () => {};
    const stub = stubServices();
    const album = makeAlbum();
    stub.library.getAlbum
      .mockReturnValueOnce(new Promise((_resolve, reject) => (rejectFirst = reject)))
      .mockResolvedValueOnce(album)
      .mockRejectedValueOnce(new Error('offline'));
    renderWithServices(stub.services, Album, { id: albumId });

    expect(screen.getByText('Wird geladen …')).toBeVisible();
    rejectFirst(new Error('offline'));

    expect(await screen.findByText('Das Album konnte nicht geladen werden.')).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Erneut versuchen' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Arrival' })).toBeVisible();

    stub.connection.drop();
    flushSync();
    stub.connection.connect();
    await waitFor(() => expect(stub.library.getAlbum).toHaveBeenCalledTimes(3));
    expect(screen.getByRole('heading', { level: 1, name: 'Arrival' })).toBeVisible();
    expect(screen.queryByText('Das Album konnte nicht geladen werden.')).toBeNull();
  });
});
