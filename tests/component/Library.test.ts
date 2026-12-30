import { fireEvent, screen, waitFor, within } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { flushSync } from 'svelte';
import { describe, expect, it } from 'vitest';
import { kodiAlbumId, kodiTrackId } from '../../src/lib/library/ids';
import type { AlbumSummary } from '../../src/lib/library/types';
import type { NowPlaying } from '../../src/lib/player/now-playing';
import Library from '../../src/routes/Library.svelte';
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

function setup() {
  const stub = stubServices();
  for (const list of Object.values(stub.shelves)) list.load.mockResolvedValue([arrival]);
  return stub;
}

const loads = (stub: ReturnType<typeof setup>) =>
  Object.fromEntries(
    Object.entries(stub.shelves).map(([shelf, list]) => [shelf, list.load.mock.calls.length]),
  );

describe('Library', () => {
  it('links to the three sections with icon tiles', () => {
    const stub = setup();
    renderWithServices(stub.services, Library, {});
    expect(screen.getByRole('heading', { level: 1, name: 'Mediathek' })).toBeVisible();
    const sections = screen.getByRole('list', { name: 'Mediathek' });
    expect(within(sections).getByRole('link', { name: 'Alben' })).toHaveAttribute(
      'href',
      '#/albums',
    );
    expect(within(sections).getByRole('link', { name: 'Interpreten' })).toHaveAttribute(
      'href',
      '#/artists',
    );
    expect(within(sections).getByRole('link', { name: 'Playlisten' })).toHaveAttribute(
      'href',
      '#/playlists',
    );
    expect(within(sections).getByRole('link', { name: 'Ordner' })).toHaveAttribute(
      'href',
      '#/folders',
    );
  });

  it('shows the four shelves in order, with see-all links for the history shelves', async () => {
    const stub = setup();
    renderWithServices(stub.services, Library, {});
    await screen.findAllByRole('link', { name: /Arrival/ });
    const headings = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
    expect(headings).toEqual([
      'Zuletzt gespielt',
      'Neu hinzugefügt',
      'Meistgespielt',
      'Zufällige Alben',
    ]);
    const seeAll = screen.getAllByRole('link', { name: /^Alle anzeigen/ });
    expect(seeAll.map((link) => link.getAttribute('aria-label'))).toEqual([
      'Alle anzeigen: Zuletzt gespielt',
      'Alle anzeigen: Neu hinzugefügt',
      'Alle anzeigen: Meistgespielt',
    ]);
    expect(seeAll.map((link) => link.getAttribute('href'))).toEqual([
      '#/library/played',
      '#/library/added',
      '#/library/top',
    ]);
  });

  it('returns the history shelves, not random albums, to where they were scrolled', async () => {
    history.replaceState({ scrollKey: 'library-entry' }, '');
    const rows = () =>
      ['Neu hinzugefügt', 'Zufällige Alben'].map((name) =>
        within(screen.getByRole('region', { name })).getByRole('list'),
      );
    const first = renderWithServices(setup().services, Library, {});
    await screen.findAllByRole('link', { name: /Arrival/ });
    for (const row of rows()) {
      row.scrollLeft = 240;
      await fireEvent.scroll(row);
    }
    first.unmount();

    renderWithServices(setup().services, Library, {});
    await screen.findAllByRole('link', { name: /Arrival/ });
    expect(rows().map((row) => row.scrollLeft)).toEqual([240, 0]);
  });

  it('starts party mode from the random albums shelf', async () => {
    const stub = setup();
    renderWithServices(stub.services, Library, {});
    const random = await screen.findByRole('region', { name: 'Zufällige Alben' });
    await userEvent.click(within(random).getByRole('button', { name: 'Zufallsmix' }));
    expect(stub.queue.startPartyMode).toHaveBeenCalledOnce();
  });

  it('keeps party mode in reach when random albums fail to load', async () => {
    const stub = setup();
    stub.shelves.random.load.mockRejectedValue(new Error('offline'));
    renderWithServices(stub.services, Library, {});
    expect(await screen.findByText('Einige Listen konnten nicht geladen werden.')).toBeVisible();
    const random = screen.getByRole('region', { name: 'Zufällige Alben' });
    expect(within(random).getByRole('button', { name: 'Zufallsmix' })).toBeEnabled();
  });

  it('loads nothing until connected, then every shelf once', async () => {
    const stub = setup();
    stub.connection.status = 'connecting';
    renderWithServices(stub.services, Library, {});
    expect(screen.getByRole('button', { name: 'Zufallsmix' })).toBeDisabled();
    expect(loads(stub)).toEqual({ played: 0, added: 0, top: 0, random: 0 });
    stub.connection.connect();
    await waitFor(() => expect(loads(stub)).toEqual({ played: 1, added: 1, top: 1, random: 1 }));
  });

  it('keeps the random albums across a reconnect but reloads the history shelves', async () => {
    const stub = setup();
    renderWithServices(stub.services, Library, {});
    await waitFor(() => expect(loads(stub)).toEqual({ played: 1, added: 1, top: 1, random: 1 }));
    stub.connection.status = 'reconnecting';
    flushSync();
    stub.connection.connect();
    await waitFor(() => expect(loads(stub)).toEqual({ played: 2, added: 2, top: 2, random: 1 }));
  });

  it('retries failed random albums after a reconnect', async () => {
    const stub = setup();
    stub.shelves.random.load.mockRejectedValueOnce(new Error('offline'));
    renderWithServices(stub.services, Library, {});
    await screen.findByText('Einige Listen konnten nicht geladen werden.');
    stub.connection.status = 'reconnecting';
    flushSync();
    stub.connection.connect();
    await waitFor(() => expect(stub.shelves.random.load).toHaveBeenCalledTimes(2));
  });

  it('reloads the play-history shelves when the track changes, not on every player update', async () => {
    const stub = setup();
    stub.player.item = playing(1);
    renderWithServices(stub.services, Library, {});
    await waitFor(() => expect(loads(stub)).toEqual({ played: 1, added: 1, top: 1, random: 1 }));

    stub.player.item = playing(1);
    flushSync();
    await Promise.resolve();
    expect(loads(stub)).toEqual({ played: 1, added: 1, top: 1, random: 1 });

    stub.player.item = playing(2);
    flushSync();
    await waitFor(() => expect(loads(stub)).toEqual({ played: 2, added: 1, top: 2, random: 1 }));
  });
});
