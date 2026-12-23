import { fireEvent, render, screen, within } from '@testing-library/svelte';
import { flushSync } from 'svelte';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { kodiAlbumId, kodiArtistId, kodiTrackId } from '../../src/lib/library/ids';
import type { ArtistRef } from '../../src/lib/library/types';
import QueueList from '../../src/ui/QueueList.svelte';
import type { QueueRow } from '../../src/ui/queue-list';

const placeholder = { initials: 'X', hue: 1 };
const abba: ArtistRef = { id: kodiArtistId(1), name: 'ABBA' };
const albumId = kodiAlbumId(3);
// Playlist indexes start at 5: the playing song is the 6th playlist entry.
const rows: QueueRow[] = ['Jetzt', 'Zwei', 'Drei', 'Vier'].map((title, i) => ({
  key: `k:${i}#0`,
  index: 5 + i,
  trackId: kodiTrackId(100 + i),
  title,
  artist: 'A',
  artists: [abba],
  albumId,
  placeholder,
}));

function setup({ shown = rows }: { shown?: QueueRow[] } = {}) {
  const onjump = vi.fn();
  const onremove = vi.fn();
  const onmove = vi.fn();
  const onalbum = vi.fn();
  const onartist = vi.fn();
  const onplaylist = vi.fn();
  const result = render(QueueList, {
    rows: shown,
    onjump,
    onremove,
    onmove,
    onalbum,
    onartist,
    onplaylist,
  });
  return { ...result, onjump, onremove, onmove, onalbum, onartist, onplaylist };
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('QueueList', () => {
  it('marks the playing song and offers actions only on upcoming songs', () => {
    setup();
    const items = screen.getAllByRole('listitem');
    expect(items).toHaveLength(4);
    expect(within(items[0]!).getByText('Jetzt').closest('[aria-current]')).toHaveAttribute(
      'aria-current',
      'true',
    );
    expect(within(items[0]!).queryByRole('button', { name: 'Weitere Aktionen' })).toBeNull();
    expect(screen.getAllByRole('button', { name: 'Weitere Aktionen' })).toHaveLength(3);
  });

  it('puts headings before the playing and the next songs when sectioned', () => {
    const { rerender } = render(QueueList, {
      rows,
      sectioned: true,
      onjump: vi.fn(),
      onremove: vi.fn(),
      onmove: vi.fn(),
    });
    const headings = () =>
      screen.getAllByRole('heading', { level: 3 }).map((heading) => heading.textContent);
    expect(headings()).toEqual(['Läuft gerade', 'Als Nächstes']);
    void rerender({ rows: rows.slice(0, 1) });
    flushSync();
    expect(headings()).toEqual(['Läuft gerade']);
  });

  it('jumps to a tapped upcoming song by playlist index', async () => {
    const { onjump } = setup();
    await fireEvent.click(screen.getByRole('button', { name: /Drei/ }));
    expect(onjump).toHaveBeenCalledWith(7);
  });

  it('row menu: first upcoming song can move down but not up', async () => {
    const { onmove } = setup();
    await fireEvent.click(screen.getAllByRole('button', { name: 'Weitere Aktionen' })[0]!);
    const menu = screen.getByRole('dialog', { name: 'Zwei' });
    expect(within(menu).queryByRole('button', { name: 'Nach oben' })).toBeNull();
    await fireEvent.click(within(menu).getByRole('button', { name: 'Nach unten' }));
    expect(onmove).toHaveBeenCalledWith(6, 7);
  });

  it('row menu: last song can move up, and remove sends its playlist index', async () => {
    const { onmove, onremove } = setup();
    const last = () => screen.getAllByRole('button', { name: 'Weitere Aktionen' })[2]!;
    await fireEvent.click(last());
    let menu = screen.getByRole('dialog', { name: 'Vier' });
    expect(within(menu).queryByRole('button', { name: 'Nach unten' })).toBeNull();
    await fireEvent.click(within(menu).getByRole('button', { name: 'Nach oben' }));
    expect(onmove).toHaveBeenCalledWith(8, 7);

    await fireEvent.click(last());
    menu = screen.getByRole('dialog', { name: 'Vier' });
    await fireEvent.click(within(menu).getByRole('button', { name: 'Entfernen' }));
    expect(onremove).toHaveBeenCalledWith(8);
  });

  it('row menu: goes to the album and artist of a row', async () => {
    const { onalbum, onartist } = setup();
    const first = () => screen.getAllByRole('button', { name: 'Weitere Aktionen' })[0]!;
    await fireEvent.click(first());
    await fireEvent.click(
      within(screen.getByRole('dialog', { name: 'Zwei' })).getByRole('button', {
        name: 'Zum Album',
      }),
    );
    expect(onalbum).toHaveBeenCalledExactlyOnceWith(albumId);

    await fireEvent.click(first());
    await fireEvent.click(
      within(screen.getByRole('dialog', { name: 'Zwei' })).getByRole('button', {
        name: 'Zum Interpreten',
      }),
    );
    expect(onartist).toHaveBeenCalledExactlyOnceWith(abba);
  });

  it('row menu: asks which artist when a row has several', async () => {
    const queen: ArtistRef = { id: kodiArtistId(2), name: 'Queen' };
    const together = rows.map((row) => ({ ...row, artists: [abba, queen] }));
    const { onartist } = setup({ shown: together });
    await fireEvent.click(screen.getAllByRole('button', { name: 'Weitere Aktionen' })[0]!);
    const menu = screen.getByRole('dialog', { name: 'Zwei' });
    await fireEvent.click(within(menu).getByRole('button', { name: 'Zum Interpreten' }));
    const chooser = screen.getByRole('dialog', { name: 'Zum Interpreten' });
    await fireEvent.click(within(chooser).getByRole('button', { name: 'Queen' }));
    expect(onartist).toHaveBeenCalledExactlyOnceWith(queen);
  });

  it('row menu: adds the row to a playlist', async () => {
    const { onplaylist } = setup();
    await fireEvent.click(screen.getAllByRole('button', { name: 'Weitere Aktionen' })[0]!);
    const menu = screen.getByRole('dialog', { name: 'Zwei' });
    await fireEvent.click(within(menu).getByRole('button', { name: 'Zur Playlist hinzufügen…' }));
    expect(onplaylist).toHaveBeenCalledWith(
      expect.objectContaining({ index: 6, trackId: kodiTrackId(101) }),
      expect.any(HTMLElement),
    );
  });

  it('row menu: disables adding to a playlist without a library track or live playlists', async () => {
    const { unmount } = setup({
      shown: rows.map((row) => ({ ...row, trackId: null })),
    });
    await fireEvent.click(screen.getAllByRole('button', { name: 'Weitere Aktionen' })[0]!);
    expect(
      within(screen.getByRole('dialog', { name: 'Zwei' })).getByRole('button', {
        name: 'Zur Playlist hinzufügen…',
      }),
    ).toBeDisabled();
    unmount();

    render(QueueList, {
      rows,
      onjump: vi.fn(),
      onremove: vi.fn(),
      onmove: vi.fn(),
      playlistsAvailable: false,
    });
    await fireEvent.click(screen.getAllByRole('button', { name: 'Weitere Aktionen' })[0]!);
    expect(
      within(screen.getByRole('dialog', { name: 'Zwei' })).getByRole('button', {
        name: 'Zur Playlist hinzufügen…',
      }),
    ).toBeDisabled();
  });

  it('drags an upcoming song by its handle', async () => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
      height: 56,
    } as DOMRect);
    const { container, onmove } = setup();
    const handle = container.querySelectorAll<HTMLElement>('[data-no-sheet-drag]')[0]!;
    await fireEvent.pointerDown(handle, { clientY: 100, pointerId: 3 });
    await fireEvent.pointerMove(handle, { clientY: 160, pointerId: 3 });
    await fireEvent.pointerMove(handle, { clientY: 212, pointerId: 3 });
    await fireEvent.pointerUp(handle, { clientY: 212, pointerId: 3 });
    expect(onmove).toHaveBeenCalledWith(6, 8);
  });

  it('cannot drag above the playing song', async () => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
      height: 56,
    } as DOMRect);
    const { container, onmove } = setup();
    const handle = container.querySelectorAll<HTMLElement>('[data-no-sheet-drag]')[0]!;
    await fireEvent.pointerDown(handle, { clientY: 300, pointerId: 3 });
    await fireEvent.pointerMove(handle, { clientY: 100, pointerId: 3 });
    await fireEvent.pointerUp(handle, { clientY: 100, pointerId: 3 });
    expect(onmove).not.toHaveBeenCalled();
  });

  describe('rows changing underneath', () => {
    const mock56 = () =>
      vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
        height: 56,
      } as DOMRect);
    // Another client moved "Zwei" one position later; playlist indexes follow.
    const swapped: QueueRow[] = [rows[0]!, rows[2]!, rows[1]!, rows[3]!].map((r, i) => ({
      ...r,
      index: 5 + i,
    }));
    const handleOf = (container: HTMLElement) =>
      container.querySelectorAll<HTMLElement>('[data-no-sheet-drag]')[0]!;

    it('(a) drag follows the dragged song when rows change mid-drag', async () => {
      mock56();
      const { container, onmove, rerender } = setup();
      await fireEvent.pointerDown(handleOf(container), { clientY: 100, pointerId: 3 });
      await rerender({ rows: swapped });
      await fireEvent.pointerMove(window, { clientY: 160, pointerId: 3 });
      await fireEvent.pointerUp(window, { clientY: 160, pointerId: 3 });
      // "Zwei" is now at list position 2 (index 7); one row down is "Vier" (index 8).
      expect(onmove).toHaveBeenCalledWith(7, 8);
    });

    it('(b) no move when the dragged song disappears mid-drag', async () => {
      mock56();
      const { container, onmove, rerender } = setup();
      await fireEvent.pointerDown(handleOf(container), { clientY: 100, pointerId: 3 });
      await fireEvent.pointerMove(window, { clientY: 160, pointerId: 3 });
      await rerender({ rows: [rows[0]!, rows[2]!, rows[3]!] });
      await fireEvent.pointerUp(window, { clientY: 160, pointerId: 3 });
      expect(onmove).not.toHaveBeenCalled();
    });

    it('(c) pointerup on window commits', async () => {
      mock56();
      const { container, onmove } = setup();
      await fireEvent.pointerDown(handleOf(container), { clientY: 100, pointerId: 3 });
      await fireEvent.pointerMove(window, { clientY: 212, pointerId: 3 });
      await fireEvent.pointerUp(window, { clientY: 212, pointerId: 3 });
      expect(onmove).toHaveBeenCalledWith(6, 8);
    });

    it('(d) pointercancel cancels without commit and ends the drag', async () => {
      mock56();
      const { container, onmove } = setup();
      await fireEvent.pointerDown(handleOf(container), { clientY: 100, pointerId: 3 });
      await fireEvent.pointerMove(window, { clientY: 160, pointerId: 3 });
      await fireEvent.pointerCancel(window, { pointerId: 3 });
      await fireEvent.pointerMove(window, { clientY: 212, pointerId: 3 });
      await fireEvent.pointerUp(window, { clientY: 212, pointerId: 3 });
      expect(onmove).not.toHaveBeenCalled();
    });

    it('(e) row menu follows the row when rows change', async () => {
      const { onremove, rerender } = setup();
      await fireEvent.click(screen.getAllByRole('button', { name: 'Weitere Aktionen' })[0]!);
      await rerender({ rows: swapped });
      const menu = screen.getByRole('dialog', { name: 'Zwei' });
      await fireEvent.click(within(menu).getByRole('button', { name: 'Entfernen' }));
      expect(onremove).toHaveBeenCalledWith(7);
    });

    it('(e) row menu closes when its row vanishes', async () => {
      const { onremove, rerender } = setup();
      await fireEvent.click(screen.getAllByRole('button', { name: 'Weitere Aktionen' })[0]!);
      await rerender({ rows: [rows[0]!, rows[2]!, rows[3]!] });
      expect(screen.queryByRole('dialog', { name: 'Zwei' })).toBeNull();
      expect(onremove).not.toHaveBeenCalled();
    });
  });

  it('auto-scrolls its scrollable container instead of the window', async () => {
    vi.useFakeTimers();
    const manyRows: QueueRow[] = Array.from({ length: 20 }, (_, i) => ({
      key: `q:${i}`,
      index: 5 + i,
      trackId: kodiTrackId(200 + i),
      title: `Song ${i}`,
      artist: 'A',
      artists: [],
      albumId,
      placeholder,
    }));
    const wrapper = document.createElement('div');
    wrapper.style.overflowY = 'auto';
    Object.defineProperty(wrapper, 'scrollHeight', { configurable: true, get: () => 1200 });
    Object.defineProperty(wrapper, 'clientHeight', { configurable: true, get: () => 300 });
    wrapper.scrollTop = 0;
    document.body.appendChild(wrapper);

    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: HTMLElement,
    ) {
      if (this === wrapper) {
        return { top: 100, bottom: 400, height: 300 } as DOMRect;
      }
      return { height: 56 } as DOMRect;
    });

    try {
      const onmove = vi.fn();
      render(QueueList, {
        props: { rows: manyRows, onjump: vi.fn(), onremove: vi.fn(), onmove },
        target: wrapper,
      });
      const handle = wrapper.querySelectorAll<HTMLElement>('[data-no-sheet-drag]')[0]!;
      await fireEvent.pointerDown(handle, { clientY: 200, pointerId: 7 });
      // Drag to the bottom edge of the wrapper (400px).
      await fireEvent.pointerMove(window, { clientY: 400, pointerId: 7 });
      await vi.advanceTimersByTimeAsync(150);

      const scrolled = wrapper.scrollTop;
      expect(scrolled).toBeGreaterThan(0);
      expect(scrollTo).not.toHaveBeenCalled();

      await fireEvent.pointerUp(window, { clientY: 400, pointerId: 7 });
      const expectedTargetIndex =
        5 + Math.min(manyRows.length - 1, 1 + Math.round((200 + scrolled) / 56));
      expect(onmove).toHaveBeenCalledExactlyOnceWith(6, expectedTargetIndex);
    } finally {
      wrapper.remove();
    }
  });

  it('leaves the page still while a list that fits its container is dragged', async () => {
    vi.useFakeTimers();
    const wrapper = document.createElement('div');
    wrapper.style.overflowY = 'auto';
    // The rows fit, so the browser keeps the scroll position at 0.
    Object.defineProperty(wrapper, 'scrollHeight', { value: 300 });
    Object.defineProperty(wrapper, 'clientHeight', { value: 300 });
    Object.defineProperty(wrapper, 'scrollTop', { get: () => 0, set: () => {} });
    document.body.appendChild(wrapper);
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: HTMLElement,
    ) {
      return (
        this === wrapper ? { top: 100, bottom: 400, height: 300 } : { height: 56 }
      ) as DOMRect;
    });

    try {
      render(QueueList, {
        props: { rows, onjump: vi.fn(), onremove: vi.fn(), onmove: vi.fn() },
        target: wrapper,
      });
      const handle = wrapper.querySelectorAll<HTMLElement>('[data-no-sheet-drag]')[0]!;
      await fireEvent.pointerDown(handle, { clientY: 200, pointerId: 7 });
      await fireEvent.pointerMove(window, { clientY: window.innerHeight, pointerId: 7 });
      await vi.advanceTimersByTimeAsync(150);
      expect(scrollTo).not.toHaveBeenCalled();
      await fireEvent.pointerUp(window, { clientY: window.innerHeight, pointerId: 7 });
    } finally {
      wrapper.remove();
    }
  });

  it('clamps drag transform and stops auto-scrolling at the bottom of the queue', async () => {
    vi.useFakeTimers();
    const manyRows: QueueRow[] = Array.from({ length: 10 }, (_, i) => ({
      key: `q:${i}`,
      index: 5 + i,
      trackId: kodiTrackId(200 + i),
      title: `Song ${i}`,
      artist: 'A',
      artists: [],
      albumId,
      placeholder,
    }));
    const clientHeight = 300;
    const baseScrollHeight = manyRows.length * 56;
    const wrapper = document.createElement('div');
    wrapper.style.overflowY = 'auto';
    let scrollTop = 0;

    // Mirror browser overflow: a positive translateY on the last item extends scrollHeight.
    const overflowBelow = () => {
      const items = wrapper.querySelectorAll<HTMLElement>('li');
      const last = items[items.length - 1];
      const match = last?.style.transform.match(/translateY\(([-\d.]+)px\)/);
      return match ? Math.max(0, Number(match[1])) : 0;
    };
    const scrollHeight = () => baseScrollHeight + overflowBelow();

    Object.defineProperty(wrapper, 'scrollHeight', { configurable: true, get: scrollHeight });
    Object.defineProperty(wrapper, 'clientHeight', { configurable: true, get: () => clientHeight });
    Object.defineProperty(wrapper, 'scrollTop', {
      configurable: true,
      get: () => scrollTop,
      set: (value: number) => {
        scrollTop = Math.max(0, Math.min(scrollHeight() - clientHeight, value));
      },
    });
    document.body.appendChild(wrapper);

    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: HTMLElement,
    ) {
      if (this === wrapper) {
        return { top: 100, bottom: 400, height: clientHeight } as DOMRect;
      }
      return { height: 56 } as DOMRect;
    });

    try {
      const onmove = vi.fn();
      render(QueueList, {
        props: { rows: manyRows, onjump: vi.fn(), onremove: vi.fn(), onmove },
        target: wrapper,
      });
      const handle = wrapper.querySelectorAll<HTMLElement>('[data-no-sheet-drag]')[0]!;
      await fireEvent.pointerDown(handle, { clientY: 200, pointerId: 8 });
      await fireEvent.pointerMove(window, { clientY: 450, pointerId: 8 });
      await vi.advanceTimersByTimeAsync(1500);

      const dragging = wrapper.querySelector<HTMLElement>('li.dragging')!;
      expect(dragging.style.transform).toBe('translateY(0px)');
      expect(scrollTop).toBe(baseScrollHeight - clientHeight);

      await fireEvent.pointerUp(window, { clientY: 450, pointerId: 8 });
      expect(onmove).toHaveBeenCalledExactlyOnceWith(6, 14);
    } finally {
      wrapper.remove();
    }
  });

  it('clamps drag transform at the top boundary so rows do not slide over the playing song', async () => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
      height: 56,
    } as DOMRect);
    const { container, onmove } = setup();
    const handle = container.querySelectorAll<HTMLElement>('[data-no-sheet-drag]')[0]!;
    await fireEvent.pointerDown(handle, { clientY: 300, pointerId: 9 });
    await fireEvent.pointerMove(window, { clientY: 50, pointerId: 9 });

    const dragging = container.querySelector<HTMLElement>('li.dragging')!;
    expect(dragging.style.transform).toBe('translateY(0px)');

    await fireEvent.pointerUp(window, { clientY: 50, pointerId: 9 });
    expect(onmove).not.toHaveBeenCalled();
  });
});
