import { fireEvent, screen, waitFor } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { kodiAlbumId } from '../../src/lib/library/ids';
import type { AlbumSummary } from '../../src/lib/library/types';
import { SORT_STORAGE_KEY, tileDomId } from '../../src/routes/albums-grid';
import Albums from '../../src/routes/Albums.svelte';
import { renderWithServices, stubServices } from '../helpers/stub-services';

function makeAlbum(id: number, title: string, displayArtist: string): AlbumSummary {
  return {
    id: kodiAlbumId(id),
    title,
    displayArtist,
    sortTitle: title.toLowerCase(),
    sortArtist: displayArtist.toLowerCase(),
  };
}

const arrival = makeAlbum(1, 'Arrival', 'Zappa');
const blue = makeAlbum(2, 'Blue', 'ABBA');

const shownTitles = () =>
  screen.getAllByRole('link', { name: /Arrival|Blue/ }).map((link) => link.textContent?.trim());

afterEach(() => {
  localStorage.removeItem(SORT_STORAGE_KEY);
  vi.restoreAllMocks();
});

describe('Albums', () => {
  it('shows loading until albums arrive, then renders links in title order', async () => {
    let resolve: (albums: AlbumSummary[]) => void = () => {};
    const stub = stubServices();
    stub.library.getAlbums.mockReturnValue(new Promise((r) => (resolve = r)));
    renderWithServices(stub.services, Albums, {});

    expect(screen.getByText('Wird geladen …')).toBeVisible();
    resolve([blue, arrival]);

    const first = await screen.findByRole('link', { name: /Arrival/ });
    expect(first).toHaveAttribute('href', `#/album/${encodeURIComponent(arrival.id)}`);
    expect(screen.getByRole('link', { name: /Blue/ })).toHaveAttribute(
      'href',
      `#/album/${encodeURIComponent(blue.id)}`,
    );
    expect(shownTitles()).toEqual([
      expect.stringContaining('Arrival'),
      expect.stringContaining('Blue'),
    ]);
  });

  it('switches sort order and persists the choice across remounts', async () => {
    const stub = stubServices();
    stub.library.getAlbums.mockResolvedValue([arrival, blue]);
    const first = renderWithServices(stub.services, Albums, {});
    await screen.findByRole('link', { name: /Arrival/ });

    const byTitle = screen.getByRole('button', { name: 'Titel' });
    const byArtist = screen.getByRole('button', { name: 'Interpret' });
    expect(byTitle).toHaveAttribute('aria-pressed', 'true');
    expect(byArtist).toHaveAttribute('aria-pressed', 'false');

    await userEvent.click(byArtist);
    expect(byArtist).toHaveAttribute('aria-pressed', 'true');
    expect(byTitle).toHaveAttribute('aria-pressed', 'false');
    expect(shownTitles()).toEqual([
      expect.stringContaining('Blue'),
      expect.stringContaining('Arrival'),
    ]);
    expect(localStorage.getItem(SORT_STORAGE_KEY)).toBe('artist');
    first.unmount();

    const second = stubServices();
    second.library.getAlbums.mockResolvedValue([arrival, blue]);
    renderWithServices(second.services, Albums, {});
    await screen.findByRole('link', { name: /Arrival/ });
    expect(screen.getByRole('button', { name: 'Interpret' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(shownTitles()).toEqual([
      expect.stringContaining('Blue'),
      expect.stringContaining('Arrival'),
    ]);
  });

  it('shows the empty message when there are no albums', async () => {
    const stub = stubServices();
    renderWithServices(stub.services, Albums, {});
    expect(await screen.findByRole('heading', { name: 'Keine Alben gefunden' })).toBeVisible();
  });

  it('shows the error message and retries on button click', async () => {
    const stub = stubServices();
    stub.library.getAlbums.mockRejectedValueOnce(new Error('offline')).mockResolvedValue([arrival]);
    renderWithServices(stub.services, Albums, {});

    expect(await screen.findByText('Die Alben konnten nicht geladen werden.')).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Erneut versuchen' }));
    expect(await screen.findByRole('link', { name: /Arrival/ })).toBeVisible();
    expect(stub.library.getAlbums).toHaveBeenCalledTimes(2);
  });

  it('waits for the connection before loading', async () => {
    const stub = stubServices();
    stub.connection.status = 'connecting';
    renderWithServices(stub.services, Albums, {});
    expect(stub.library.getAlbums).not.toHaveBeenCalled();

    stub.connection.connect();
    await waitFor(() => expect(stub.library.getAlbums).toHaveBeenCalledOnce());
  });

  it('hides the scrubber for a single letter and scrolls to selected anchors', async () => {
    const single = stubServices();
    single.library.getAlbums.mockResolvedValue([
      makeAlbum(1, 'Alpha', 'One'),
      makeAlbum(2, 'Atlas', 'Two'),
    ]);
    const first = renderWithServices(single.services, Albums, {});
    await screen.findByRole('link', { name: /Alpha/ });
    expect(first.container.querySelector('.scrubber')).toBeNull();
    first.unmount();

    const scrollIntoView = vi.fn();
    const originalScroll = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollIntoView');
    Object.defineProperty(Element.prototype, 'scrollIntoView', {
      configurable: true,
      writable: true,
      value: scrollIntoView,
    });
    try {
      const multi = stubServices();
      multi.library.getAlbums.mockResolvedValue([arrival, blue]);
      const { container } = renderWithServices(multi.services, Albums, {});
      await screen.findByRole('link', { name: /Arrival/ });
      const strip = container.querySelector('.scrubber') as HTMLElement;
      expect(strip).not.toBeNull();
      strip.getBoundingClientRect = () =>
        ({
          top: 0,
          height: 100,
          left: 0,
          width: 24,
          bottom: 100,
          right: 24,
          x: 0,
          y: 0,
        }) as DOMRect;

      await fireEvent.pointerDown(strip, { clientY: 75 });
      const target = document.getElementById(tileDomId(blue.id));
      expect(target).not.toBeNull();
      expect(scrollIntoView).toHaveBeenCalledExactlyOnceWith({ block: 'start' });
      expect(scrollIntoView.mock.instances[0]).toBe(target);
    } finally {
      if (originalScroll) {
        Object.defineProperty(Element.prototype, 'scrollIntoView', originalScroll);
      } else {
        delete (Element.prototype as Partial<Element>).scrollIntoView;
      }
    }
  });
});
