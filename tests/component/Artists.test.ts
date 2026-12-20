import { fireEvent, screen, waitFor } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { kodiArtistId } from '../../src/lib/library/ids';
import type { ArtistSummary } from '../../src/lib/library/types';
import { artistDomId } from '../../src/routes/artists-list';
import Artists from '../../src/routes/Artists.svelte';
import { renderWithServices, stubServices } from '../helpers/stub-services';

function makeArtist(id: number, name: string): ArtistSummary {
  return {
    id: kodiArtistId(id),
    name,
    sortName: name.toLowerCase(),
  };
}

const abba = makeArtist(1, 'ABBA');
const beatles = makeArtist(2, 'Beatles');

afterEach(() => {
  vi.restoreAllMocks();
});

describe('Artists', () => {
  it('shows loading until artists arrive, then renders sorted links', async () => {
    let resolve: (artists: ArtistSummary[]) => void = () => {};
    const stub = stubServices();
    stub.library.getArtists.mockReturnValue(new Promise((r) => (resolve = r)));
    renderWithServices(stub.services, Artists, {});

    expect(screen.getByText('Wird geladen …')).toBeVisible();
    resolve([beatles, abba]);

    const first = await screen.findByRole('link', { name: 'ABBA' });
    expect(first).toHaveAttribute('href', `#/artist/${encodeURIComponent(abba.id)}`);
    expect(screen.getByRole('link', { name: 'Beatles' })).toHaveAttribute(
      'href',
      `#/artist/${encodeURIComponent(beatles.id)}`,
    );
    expect(
      screen
        .getAllByRole('link', { name: /ABBA|Beatles/ })
        .map((link) => link.getAttribute('href')),
    ).toEqual([
      `#/artist/${encodeURIComponent(abba.id)}`,
      `#/artist/${encodeURIComponent(beatles.id)}`,
    ]);
  });

  it('shows the empty message when there are no artists', async () => {
    const stub = stubServices();
    renderWithServices(stub.services, Artists, {});
    expect(await screen.findByText('Keine Interpreten gefunden.')).toBeVisible();
  });

  it('shows the error message and retries on button click', async () => {
    const stub = stubServices();
    stub.library.getArtists.mockRejectedValueOnce(new Error('offline')).mockResolvedValue([abba]);
    renderWithServices(stub.services, Artists, {});

    expect(await screen.findByText('Die Interpreten konnten nicht geladen werden.')).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Erneut versuchen' }));
    expect(await screen.findByRole('link', { name: 'ABBA' })).toBeVisible();
    expect(stub.library.getArtists).toHaveBeenCalledTimes(2);
  });

  it('waits for the connection before loading', async () => {
    const stub = stubServices();
    stub.connection.status = 'connecting';
    renderWithServices(stub.services, Artists, {});
    expect(stub.library.getArtists).not.toHaveBeenCalled();

    stub.connection.connect();
    await waitFor(() => expect(stub.library.getArtists).toHaveBeenCalledOnce());
  });

  it('hides the scrubber for a single letter and scrolls to selected anchors', async () => {
    const single = stubServices();
    single.library.getArtists.mockResolvedValue([abba, makeArtist(3, 'Adele')]);
    const first = renderWithServices(single.services, Artists, {});
    await screen.findByRole('link', { name: 'ABBA' });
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
      multi.library.getArtists.mockResolvedValue([abba, beatles]);
      const { container } = renderWithServices(multi.services, Artists, {});
      await screen.findByRole('link', { name: 'ABBA' });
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
      const target = document.getElementById(artistDomId(beatles.id));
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
