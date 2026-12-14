import { fireEvent, render, screen, within } from '@testing-library/svelte';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import QueueList from '../../src/ui/QueueList.svelte';
import type { QueueRow } from '../../src/ui/queue-list';

const placeholder = { initials: 'X', hue: 1 };
// Playlist indexes start at 5: the playing song is the 6th playlist entry.
const rows: QueueRow[] = ['Jetzt', 'Zwei', 'Drei', 'Vier'].map((title, i) => ({
  key: `k:${i}#0`,
  index: 5 + i,
  title,
  artist: 'A',
  placeholder,
}));

function setup() {
  const onjump = vi.fn();
  const onremove = vi.fn();
  const onmove = vi.fn();
  const result = render(QueueList, { rows, onjump, onremove, onmove });
  return { ...result, onjump, onremove, onmove };
}

afterEach(() => vi.restoreAllMocks());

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
});
