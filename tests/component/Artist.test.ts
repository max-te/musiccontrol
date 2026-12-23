import { fireEvent, screen, waitFor, within } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { flushSync } from 'svelte';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { kodiAlbumId, kodiArtistId, kodiTrackId } from '../../src/lib/library/ids';
import { AlbumNotFoundError, ArtistNotFoundError } from '../../src/lib/library/repository';
import type { AlbumDetail, AlbumSummary, ArtistDetail, Track } from '../../src/lib/library/types';
import Artist from '../../src/routes/Artist.svelte';
import { toasts } from '../../src/ui/toasts.svelte';
import { renderWithServices, stubServices } from '../helpers/stub-services';

const artistId = kodiArtistId(5);
const ownAlbumId = kodiAlbumId(10);
const compAlbumId = kodiAlbumId(20);

const ownAlbum: AlbumSummary = {
  id: ownAlbumId,
  title: 'Arrival',
  displayArtist: 'ABBA',
  sortTitle: 'arrival',
  sortArtist: 'abba',
};

const ownTrack: Track = {
  id: kodiTrackId(1),
  title: 'Dancing Queen',
  displayArtist: 'ABBA',
  albumId: ownAlbumId,
  albumTitle: 'Arrival',
  disc: 1,
  trackNumber: 1,
  duration: 230,
};

const guestTrack: Track = {
  id: kodiTrackId(2),
  title: 'Guest Hit',
  displayArtist: 'ABBA',
  albumId: compAlbumId,
  albumTitle: 'Mega Hits',
  disc: 1,
  trackNumber: 2,
  duration: 200,
};

const otherTrack: Track = {
  id: kodiTrackId(3),
  title: 'Intro',
  displayArtist: 'Other',
  albumId: compAlbumId,
  albumTitle: 'Mega Hits',
  disc: 1,
  trackNumber: 1,
  duration: 60,
};

const compAlbumDetail: AlbumDetail = {
  id: compAlbumId,
  title: 'Mega Hits',
  displayArtist: 'Various',
  sortTitle: 'mega hits',
  sortArtist: 'various',
  isCompilation: true,
  albumArtists: [],
  tracks: [otherTrack, guestTrack],
  totalDuration: 260,
  discCount: 1,
};

function makeArtistDetail(overrides: Partial<ArtistDetail> = {}): ArtistDetail {
  return {
    artist: { id: artistId, name: 'ABBA', sortName: 'abba' },
    albums: [ownAlbum],
    tracks: [ownTrack, guestTrack],
    ...overrides,
  };
}

afterEach(() => {
  toasts.items = [];
  vi.restoreAllMocks();
});

describe('Artist', () => {
  it('renders own albums and appears-on tracks', async () => {
    const stub = stubServices();
    stub.library.getArtist.mockResolvedValue(makeArtistDetail());
    renderWithServices(stub.services, Artist, { id: artistId });

    expect(await screen.findByRole('heading', { level: 1, name: 'ABBA' })).toBeVisible();
    expect(screen.getByRole('heading', { level: 2, name: 'Alben' })).toBeVisible();
    expect(screen.getByRole('link', { name: /Arrival/ })).toHaveAttribute(
      'href',
      `#/album/${encodeURIComponent(ownAlbumId)}`,
    );
    expect(screen.getByRole('heading', { level: 2, name: 'Erscheint auf' })).toBeVisible();
    expect(screen.getByRole('button', { name: /Guest Hit/ })).toBeVisible();
    expect(screen.queryByRole('button', { name: /Dancing Queen/ })).toBeNull();
  });

  it('hides missing sections and shows an empty message with no actions when there are no songs', async () => {
    const stub = stubServices();
    stub.library.getArtist.mockResolvedValue(makeArtistDetail({ albums: [], tracks: [] }));
    renderWithServices(stub.services, Artist, { id: artistId });

    expect(await screen.findByText('Keine Titel von diesem Interpreten.')).toBeVisible();
    expect(screen.queryByRole('heading', { level: 2, name: 'Alben' })).toBeNull();
    expect(screen.queryByRole('heading', { level: 2, name: 'Erscheint auf' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Abspielen' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Zufällig' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Weitere Aktionen' })).toBeNull();
  });

  it('shows the not-found message with a link back to artists', async () => {
    const stub = stubServices();
    stub.library.getArtist.mockRejectedValue(new ArtistNotFoundError(artistId));
    renderWithServices(stub.services, Artist, { id: artistId });

    expect(await screen.findByText('Diesen Interpreten gibt es nicht mehr.')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Zu den Interpreten' })).toHaveAttribute(
      'href',
      '#/artists',
    );
  });

  it('retries generic errors and keeps loaded content on refresh failure', async () => {
    const stub = stubServices();
    stub.library.getArtist
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(makeArtistDetail())
      .mockRejectedValueOnce(new Error('offline'));
    renderWithServices(stub.services, Artist, { id: artistId });

    expect(await screen.findByText('Der Interpret konnte nicht geladen werden.')).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Erneut versuchen' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'ABBA' })).toBeVisible();

    stub.connection.drop();
    flushSync();
    stub.connection.connect();
    await waitFor(() => expect(stub.library.getArtist).toHaveBeenCalledTimes(3));
    expect(screen.getByRole('heading', { level: 1, name: 'ABBA' })).toBeVisible();
    expect(screen.queryByText('Der Interpret konnte nicht geladen werden.')).toBeNull();
  });

  it('plays all songs, plays an appears-on track in its album, and handles missing album fallback and errors', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const detail = makeArtistDetail();
    const stub = stubServices();
    stub.library.getArtist.mockResolvedValue(detail);
    stub.library.getAlbum.mockResolvedValueOnce(compAlbumDetail);
    renderWithServices(stub.services, Artist, { id: artistId });
    await screen.findByRole('heading', { level: 1, name: 'ABBA' });

    await userEvent.click(screen.getByRole('button', { name: 'Abspielen' }));
    expect(stub.playback.playTracks).toHaveBeenLastCalledWith(detail.tracks, 0, {
      shuffled: false,
    });

    await userEvent.click(screen.getByRole('button', { name: 'Zufällig' }));
    expect(stub.playback.playTracks).toHaveBeenLastCalledWith(detail.tracks, expect.any(Number), {
      shuffled: true,
    });

    await userEvent.click(screen.getByRole('button', { name: /Guest Hit/ }));
    await waitFor(() =>
      expect(stub.playback.playTracks).toHaveBeenLastCalledWith(compAlbumDetail.tracks, 1),
    );
    expect(stub.library.getAlbum).toHaveBeenCalledWith(compAlbumId);

    stub.library.getAlbum.mockRejectedValueOnce(new AlbumNotFoundError(compAlbumId));
    await userEvent.click(screen.getByRole('button', { name: /Guest Hit/ }));
    await waitFor(() => expect(stub.playback.playTracks).toHaveBeenLastCalledWith([guestTrack], 0));

    stub.library.getAlbum.mockRejectedValueOnce(new Error('network'));
    await userEvent.click(screen.getByRole('button', { name: /Guest Hit/ }));
    await waitFor(() =>
      expect(toasts.items.map((toast) => toast.message)).toEqual(['Wiedergabe fehlgeschlagen']),
    );
  });

  it('disables actions while disconnected and opens the track menu for artist or track', async () => {
    const detail = makeArtistDetail();
    const stub = stubServices();
    stub.library.getArtist.mockResolvedValue(detail);
    renderWithServices(stub.services, Artist, { id: artistId });
    const header = (await screen.findByRole('heading', { level: 1, name: 'ABBA' })).closest(
      'header',
    )!;

    await fireEvent.click(within(header).getByRole('button', { name: 'Weitere Aktionen' }));
    const artistMenu = screen.getByRole('dialog', { name: 'ABBA' });
    await fireEvent.click(within(artistMenu).getByRole('button', { name: 'Als Nächstes spielen' }));
    expect(stub.queue.playNext).toHaveBeenLastCalledWith(detail.tracks);

    const trackMore = screen.getByRole('button', {
      name: 'Weitere Aktionen',
      description: 'Guest Hit',
    });
    await fireEvent.click(trackMore);
    const trackMenu = screen.getByRole('dialog', { name: 'Guest Hit' });
    await fireEvent.click(within(trackMenu).getByRole('button', { name: 'Als Nächstes spielen' }));
    expect(stub.queue.playNext).toHaveBeenLastCalledWith([guestTrack]);

    stub.connection.drop();
    flushSync();

    expect(screen.getByRole('button', { name: 'Abspielen' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Zufällig' })).toBeDisabled();
    expect(screen.getByRole('button', { name: /Guest Hit/ })).toBeDisabled();
    for (const more of screen.getAllByRole('button', { name: 'Weitere Aktionen' })) {
      expect(more).toBeDisabled();
    }
  });
});
