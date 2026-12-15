import { fireEvent, screen, within } from '@testing-library/svelte';
import { createRawSnippet } from 'svelte';
import { describe, expect, it } from 'vite-plus/test';
import { kodiAlbumId } from '../../src/lib/library/ids';
import type { AlbumSummary } from '../../src/lib/library/types';
import { hrefFor } from '../../src/lib/router/router.svelte';
import AlbumShelf from '../../src/routes/AlbumShelf.svelte';
import { renderWithServices, stubServices } from '../helpers/stub-services';

const arrival: AlbumSummary = {
  id: kodiAlbumId(3),
  title: 'Arrival',
  displayArtist: 'ABBA',
  sortTitle: 'arrival',
  sortArtist: 'abba',
};

type List = { items: AlbumSummary[] | null; error: Error | null };

function renderShelf(list: List, props: Record<string, unknown> = {}) {
  const { services } = stubServices();
  return renderWithServices(services, AlbumShelf, { title: 'Zuletzt gespielt', list, ...props });
}

describe('AlbumShelf', () => {
  it('shows the header and placeholder tiles while loading', () => {
    const { container } = renderShelf({ items: null, error: null });
    expect(screen.getByRole('heading', { level: 2, name: 'Zuletzt gespielt' })).toBeVisible();
    expect(container.querySelectorAll('[data-placeholder]')).toHaveLength(4);
    expect(screen.queryByRole('link', { name: /Arrival/ })).toBeNull();
  });

  it('gives placeholders a title and an artist line, like a real tile', () => {
    const { container } = renderShelf({ items: null, error: null });
    for (const slot of container.querySelectorAll('[data-placeholder]')) {
      expect(slot.querySelectorAll('[data-placeholder-line]')).toHaveLength(2);
    }
  });

  it('shows the albums as links to their pages', () => {
    renderShelf({ items: [arrival], error: null });
    const shelf = screen.getByRole('region', { name: 'Zuletzt gespielt' });
    expect(within(shelf).getByRole('link', { name: /Arrival/ })).toHaveAttribute(
      'href',
      hrefFor({ name: 'album', id: arrival.id }),
    );
  });

  it('keeps showing loaded albums after a later failure', () => {
    renderShelf({ items: [arrival], error: new Error('offline') });
    expect(screen.getByRole('link', { name: /Arrival/ })).toBeVisible();
  });

  it('renders nothing when the list is empty', () => {
    const { container } = renderShelf({ items: [], error: null });
    expect(container.querySelector('section')).toBeNull();
  });

  it('renders nothing when the list failed before loading', () => {
    const { container } = renderShelf({ items: null, error: new Error('offline') });
    expect(container.querySelector('section')).toBeNull();
  });

  it('keeps only the header after a failure when asked to', () => {
    renderShelf({ items: null, error: new Error('offline') }, { keepHeader: true });
    expect(screen.getByRole('heading', { level: 2, name: 'Zuletzt gespielt' })).toBeVisible();
    expect(screen.queryAllByRole('listitem')).toHaveLength(0);
  });

  it('links to the see-all page', () => {
    renderShelf({ items: [arrival], error: null }, { seeAllHref: '#/library/played' });
    expect(screen.getByRole('link', { name: 'Alle anzeigen: Zuletzt gespielt' })).toHaveAttribute(
      'href',
      '#/library/played',
    );
  });

  it('renders header actions', () => {
    const actions = createRawSnippet(() => ({
      render: () => '<button type="button">Mix</button>',
    }));
    renderShelf({ items: [arrival], error: null }, { actions });
    const header = screen.getByRole('heading', { level: 2 }).parentElement!;
    expect(within(header).getByRole('button', { name: 'Mix' })).toBeVisible();
  });

  describe('scroll position', () => {
    const rowOf = () =>
      within(screen.getByRole('region', { name: 'Zuletzt gespielt' })).getByRole('list');

    function scrollRow(left: number) {
      const row = rowOf();
      row.scrollLeft = left;
      void fireEvent.scroll(row);
    }

    it('returns to where the row was left on the same history entry', () => {
      history.replaceState({ scrollKey: 'entry-a' }, '');
      const first = renderShelf({ items: [arrival], error: null }, { rememberScrollAs: 'played' });
      scrollRow(240);
      first.unmount();
      renderShelf({ items: [arrival], error: null }, { rememberScrollAs: 'played' });
      expect(rowOf().scrollLeft).toBe(240);
    });

    it('starts at the first album on another history entry', () => {
      history.replaceState({ scrollKey: 'entry-b' }, '');
      const first = renderShelf({ items: [arrival], error: null }, { rememberScrollAs: 'played' });
      scrollRow(240);
      first.unmount();
      history.replaceState({ scrollKey: 'entry-c' }, '');
      renderShelf({ items: [arrival], error: null }, { rememberScrollAs: 'played' });
      expect(rowOf().scrollLeft).toBe(0);
    });

    it('forgets the position of a row without an id', () => {
      history.replaceState({ scrollKey: 'entry-d' }, '');
      const first = renderShelf({ items: [arrival], error: null });
      scrollRow(240);
      first.unmount();
      renderShelf({ items: [arrival], error: null });
      expect(rowOf().scrollLeft).toBe(0);
    });
  });
});
