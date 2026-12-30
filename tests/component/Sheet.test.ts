import { fireEvent, render, screen } from '@testing-library/svelte';
import { createRawSnippet } from 'svelte';
import { describe, expect, it, vi } from 'vitest';
import Sheet from '../../src/ui/Sheet.svelte';

const children = createRawSnippet(() => ({
  render: () => '<div><p>Inhalt</p><button type="button">Taste</button></div>',
}));

async function drag(from: Element, dy: number) {
  const sheet = screen.getByRole('dialog', { name: 'Läuft gerade' });
  await fireEvent.pointerDown(from, { clientY: 100, pointerId: 1 });
  await fireEvent.pointerMove(sheet, { clientY: 100 + dy / 2, pointerId: 1 });
  await fireEvent.pointerMove(sheet, { clientY: 100 + dy, pointerId: 1 });
  await fireEvent.pointerUp(sheet, { clientY: 100 + dy, pointerId: 1 });
}

describe('Sheet', () => {
  it('exposes an accessible dialog when open', () => {
    render(Sheet, { open: true, label: 'Läuft gerade', onclose: vi.fn(), children });
    expect(screen.getByRole('dialog', { name: 'Läuft gerade' })).toHaveTextContent('Inhalt');
  });

  it('portals the dialog to document.body and removes it on unmount', () => {
    const view = render(Sheet, { open: true, label: 'Tag-Details', onclose: vi.fn(), children });
    const dialog = screen.getByRole('dialog', { name: 'Tag-Details' });
    expect(dialog.parentNode).toBe(document.body);
    expect(dialog.parentNode).not.toBe(view.container);
    view.unmount();
    expect(dialog.isConnected).toBe(false);
  });

  it('is hidden from the accessibility tree when closed', () => {
    render(Sheet, { open: false, label: 'Läuft gerade', onclose: vi.fn(), children });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('does not start a close-drag on [data-no-sheet-drag] elements', async () => {
    const withHandle = createRawSnippet(() => ({
      render: () => '<div><span data-no-sheet-drag>Griff</span></div>',
    }));
    const onclose = vi.fn();
    render(Sheet, { open: true, label: 'Läuft gerade', onclose, children: withHandle });
    await drag(screen.getByText('Griff'), 300);
    expect(onclose).not.toHaveBeenCalled();
  });

  it('ignores pointer events bubbling from a nested [data-no-sheet-drag] dialog', async () => {
    const nested = createRawSnippet(() => ({
      render: () => '<div><dialog data-no-sheet-drag open><p>Titel</p></dialog></div>',
    }));
    const onclose = vi.fn();
    render(Sheet, { open: true, label: 'Läuft gerade', onclose, children: nested });
    await drag(screen.getByText('Titel'), 300);
    expect(onclose).not.toHaveBeenCalled();
  });

  it('closes on Escape', async () => {
    const onclose = vi.fn();
    render(Sheet, { open: true, label: 'Läuft gerade', onclose, children });
    await fireEvent.keyDown(window, { key: 'Escape' });
    expect(onclose).toHaveBeenCalledOnce();
  });

  it('moves focus into the dialog on open and restores it on close', async () => {
    const outside = document.createElement('button');
    outside.textContent = 'Außen';
    document.body.appendChild(outside);
    outside.focus();
    try {
      const { rerender } = render(Sheet, {
        open: false,
        label: 'Läuft gerade',
        onclose: vi.fn(),
        children,
      });
      expect(outside).toHaveFocus();

      await rerender({ open: true });
      expect(screen.getByRole('dialog', { name: 'Läuft gerade' })).toHaveFocus();

      await rerender({ open: false });
      expect(outside).toHaveFocus();
    } finally {
      outside.remove();
    }
  });

  describe('drag down to close', () => {
    it('closes when dragged down from the content, not only the grabber', async () => {
      const onclose = vi.fn();
      render(Sheet, { open: true, label: 'Läuft gerade', onclose, children });
      await drag(screen.getByText('Inhalt'), 200);
      expect(onclose).toHaveBeenCalledOnce();
    });

    it('stays open after a short drag', async () => {
      const onclose = vi.fn();
      render(Sheet, { open: true, label: 'Läuft gerade', onclose, children });
      await drag(screen.getByText('Inhalt'), 60);
      expect(onclose).not.toHaveBeenCalled();
    });

    it('ignores drags that start on a control', async () => {
      const onclose = vi.fn();
      render(Sheet, { open: true, label: 'Läuft gerade', onclose, children });
      await drag(screen.getByRole('button', { name: 'Taste' }), 200);
      expect(onclose).not.toHaveBeenCalled();
    });

    // Content taller than the screen keeps touch-action: auto so it can scroll; the browser
    // would claim a downward pan (pointercancel) unless the sheet cancels the touchmove.
    describe('touch on scrollable content', () => {
      function touchMove(clientY: number) {
        const sheet = screen.getByRole('dialog');
        const event = new Event('touchmove', { bubbles: true, cancelable: true });
        Object.defineProperty(event, 'touches', { value: [{ clientY }] });
        sheet.dispatchEvent(event);
        return event;
      }

      it('keeps a downward drag from the top for itself', async () => {
        render(Sheet, { open: true, label: 'Läuft gerade', onclose: vi.fn(), children });
        await fireEvent.pointerDown(screen.getByText('Inhalt'), { clientY: 100, pointerId: 1 });
        expect(touchMove(130).defaultPrevented).toBe(true);
      });

      it('leaves an upward drag to the browser so the content scrolls', async () => {
        render(Sheet, { open: true, label: 'Läuft gerade', onclose: vi.fn(), children });
        await fireEvent.pointerDown(screen.getByText('Inhalt'), { clientY: 100, pointerId: 1 });
        expect(touchMove(70).defaultPrevented).toBe(false);
      });

      it('leaves touches that started on a control alone', async () => {
        render(Sheet, { open: true, label: 'Läuft gerade', onclose: vi.fn(), children });
        await fireEvent.pointerDown(screen.getByRole('button', { name: 'Taste' }), {
          clientY: 100,
          pointerId: 1,
        });
        expect(touchMove(130).defaultPrevented).toBe(false);
      });
    });
  });
});
