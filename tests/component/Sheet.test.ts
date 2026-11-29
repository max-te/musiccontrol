import { fireEvent, render, screen } from '@testing-library/svelte';
import { createRawSnippet } from 'svelte';
import { describe, expect, it, vi } from 'vitest';
import Sheet from '../../src/ui/Sheet.svelte';

const children = createRawSnippet(() => ({
  render: () => '<div><p>Inhalt</p><button type="button">Taste</button></div>',
}));

async function drag(from: Element, dy: number) {
  const sheet = screen.getByRole('dialog');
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

  it('is hidden from the accessibility tree when closed', () => {
    render(Sheet, { open: false, label: 'Läuft gerade', onclose: vi.fn(), children });
    expect(screen.queryByRole('dialog')).toBeNull();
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
  });
});
