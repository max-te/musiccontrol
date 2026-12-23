import { fireEvent, render, screen, within } from '@testing-library/svelte';
import { afterEach, describe, expect, it, vi } from 'vitest';
import PlaylistTracks from '../../src/ui/PlaylistTracks.svelte';
import type { PlaylistRow } from '../../src/ui/playlist-tracks';

const rows: PlaylistRow[] = [
  { key: 'a', title: 'Eins', artist: 'A', duration: 65, available: true },
  { key: 'b', title: 'Zwei', artist: 'B', duration: 120, available: false },
  { key: 'c', title: 'Drei', artist: 'C', duration: 30, available: true },
];

function setup() {
  const onplay = vi.fn();
  const onmore = vi.fn();
  const onmove = vi.fn();
  const result = render(PlaylistTracks, { rows, onplay, onmore, onmove });
  return { ...result, onplay, onmore, onmove };
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('PlaylistTracks', () => {
  it('plays a row by position', async () => {
    const { onplay } = setup();
    await fireEvent.click(screen.getByRole('button', { name: /Drei/ }));
    expect(onplay).toHaveBeenCalledExactlyOnceWith(2);
  });

  it('shows title, artist and duration', () => {
    setup();
    const button = screen.getByRole('button', { name: /Eins/ });
    expect(button).toHaveTextContent('A');
    expect(button).toHaveTextContent('1:05');
  });

  it('unavailable rows cannot be played but keep ⋯ and the handle', () => {
    const { container } = setup();
    const item = screen.getAllByRole('listitem')[1]!;
    expect(within(item).getByRole('button', { name: /Zwei/ })).toBeDisabled();
    expect(within(item).getByRole('button', { name: 'Weitere Aktionen' })).toBeEnabled();
    expect(item.querySelector('[data-no-sheet-drag]')).not.toBeNull();
    expect(container.querySelectorAll('[data-no-sheet-drag]')).toHaveLength(3);
  });

  it('⋯ reports the position and is described by the title', async () => {
    const { onmore } = setup();
    const more = screen.getAllByRole('button', { name: 'Weitere Aktionen' })[1]!;
    expect(more).toHaveAccessibleDescription('Zwei');
    await fireEvent.click(more);
    expect(onmore).toHaveBeenCalledExactlyOnceWith(1, expect.any(HTMLButtonElement));
  });

  it('marks the playing row', () => {
    render(PlaylistTracks, {
      rows,
      playingKey: 'c',
      onplay: vi.fn(),
      onmore: vi.fn(),
      onmove: vi.fn(),
    });
    expect(screen.getByRole('button', { name: /Drei/ })).toHaveAttribute('aria-current', 'true');
  });

  it('drags a row by its handle', async () => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
      height: 56,
    } as DOMRect);
    const { container, onmove } = setup();
    const handle = container.querySelectorAll<HTMLElement>('[data-no-sheet-drag]')[0]!;
    await fireEvent.pointerDown(handle, { clientY: 100, pointerId: 3 });
    await fireEvent.pointerMove(handle, { clientY: 160, pointerId: 3 });
    await fireEvent.pointerMove(handle, { clientY: 212, pointerId: 3 });
    await fireEvent.pointerUp(handle, { clientY: 212, pointerId: 3 });
    expect(onmove).toHaveBeenCalledExactlyOnceWith(0, 2);
  });

  it('describes ⋯ by the title even when the row key contains spaces and slashes', () => {
    render(PlaylistTracks, {
      rows: [
        {
          key: '/music/Abbey Road/01 Come Together.mp3#0',
          title: 'Come Together',
          artist: 'The Beatles',
          duration: 259,
          available: true,
        },
        {
          key: '/music/Abbey Road/02 Something.mp3#0',
          title: 'Something',
          artist: 'The Beatles',
          duration: 183,
          available: true,
        },
      ],
      onplay: vi.fn(),
      onmore: vi.fn(),
      onmove: vi.fn(),
    });
    const more = screen.getAllByRole('button', { name: 'Weitere Aktionen' });
    expect(more[0]).toHaveAccessibleDescription('Come Together');
    expect(more[1]).toHaveAccessibleDescription('Something');
  });

  describe('edge auto-scrolling', () => {
    const manyRows: PlaylistRow[] = Array.from({ length: 20 }, (_, i) => ({
      key: `t-${i}`,
      title: `Track ${i}`,
      artist: 'A',
      duration: 60,
      available: true,
    }));

    function mockWindowScroll(innerHeight = 600, maxScroll = 1000) {
      let y = 0;
      const scrollYDesc = Object.getOwnPropertyDescriptor(window, 'scrollY');
      const innerHeightDesc = Object.getOwnPropertyDescriptor(window, 'innerHeight');
      Object.defineProperty(window, 'scrollY', {
        configurable: true,
        get: () => y,
      });
      Object.defineProperty(window, 'innerHeight', {
        configurable: true,
        get: () => innerHeight,
      });
      const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation((...args: unknown[]) => {
        const nextY = typeof args[1] === 'number' ? args[1] : 0;
        y = Math.max(0, Math.min(maxScroll, nextY));
      });
      return {
        getY: () => y,
        scrollTo,
        restore: () => {
          if (scrollYDesc) Object.defineProperty(window, 'scrollY', scrollYDesc);
          if (innerHeightDesc) Object.defineProperty(window, 'innerHeight', innerHeightDesc);
        },
      };
    }

    it('scrolls the window down when dragging into the bottom edge and commits the combined move', async () => {
      vi.useFakeTimers();
      vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
        height: 56,
      } as DOMRect);
      const win = mockWindowScroll(600, 1000);
      try {
        const onmove = vi.fn();
        const { container } = render(PlaylistTracks, {
          rows: manyRows,
          onplay: vi.fn(),
          onmore: vi.fn(),
          onmove,
        });
        const handle = container.querySelectorAll<HTMLElement>('[data-no-sheet-drag]')[0]!;
        await fireEvent.pointerDown(handle, { clientY: 100, pointerId: 1 });
        // Move to the very bottom edge (600px) so speed reaches max (900 px/s).
        await fireEvent.pointerMove(window, { clientY: 600, pointerId: 1 });
        await vi.advanceTimersByTimeAsync(150);

        const scrolledY = win.getY();
        expect(scrolledY).toBeGreaterThan(0);

        await fireEvent.pointerUp(window, { clientY: 600, pointerId: 1 });
        const expectedTo = Math.min(manyRows.length - 1, Math.round((500 + scrolledY) / 56));
        expect(onmove).toHaveBeenCalledExactlyOnceWith(0, expectedTo);

        // Auto-scrolling stops after pointerUp.
        await vi.advanceTimersByTimeAsync(200);
        expect(win.getY()).toBe(scrolledY);
      } finally {
        win.restore();
      }
    });

    it('does not scroll down when a drag starts inside the bottom edge and moves upward', async () => {
      vi.useFakeTimers();
      vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
        height: 56,
      } as DOMRect);
      const win = mockWindowScroll(600, 1000);
      try {
        const onmove = vi.fn();
        const { container } = render(PlaylistTracks, {
          rows: manyRows,
          onplay: vi.fn(),
          onmore: vi.fn(),
          onmove,
        });
        const handle = container.querySelectorAll<HTMLElement>('[data-no-sheet-drag]')[5]!;
        await fireEvent.pointerDown(handle, { clientY: 580, pointerId: 2 });
        await fireEvent.pointerMove(window, { clientY: 560, pointerId: 2 });
        await vi.advanceTimersByTimeAsync(200);

        expect(win.getY()).toBe(0);
        expect(win.scrollTo).not.toHaveBeenCalled();

        await fireEvent.pointerUp(window, { clientY: 560, pointerId: 2 });
      } finally {
        win.restore();
      }
    });

    it('clamps drag transform and stops at the bottom of the playlist', async () => {
      vi.useFakeTimers();
      vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
        height: 56,
      } as DOMRect);
      const maxScroll = 600;
      const win = mockWindowScroll(600, maxScroll);
      try {
        const onmove = vi.fn();
        const { container } = render(PlaylistTracks, {
          rows: manyRows,
          onplay: vi.fn(),
          onmore: vi.fn(),
          onmove,
        });
        const handle = container.querySelectorAll<HTMLElement>('[data-no-sheet-drag]')[0]!;
        await fireEvent.pointerDown(handle, { clientY: 100, pointerId: 4 });
        await fireEvent.pointerMove(window, { clientY: 650, pointerId: 4 });
        await vi.advanceTimersByTimeAsync(1500);

        const dragging = container.querySelector<HTMLElement>('li.dragging')!;
        expect(win.getY()).toBe(maxScroll);
        expect(dragging.style.transform).toBe('translateY(0px)');

        await fireEvent.pointerUp(window, { clientY: 650, pointerId: 4 });
        expect(onmove).toHaveBeenCalledExactlyOnceWith(0, manyRows.length - 1);
      } finally {
        win.restore();
      }
    });
  });
});
