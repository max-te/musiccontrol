import { fireEvent, render, screen } from '@testing-library/svelte';
import { describe, expect, it, vi } from 'vitest';
import ActionSheet from '../../src/ui/ActionSheet.svelte';

function setup(open = true) {
  const onclose = vi.fn();
  const onselect = vi.fn();
  const result = render(ActionSheet, {
    open,
    title: 'Fernando',
    actions: [
      { label: 'Als Nächstes spielen', onselect },
      { label: 'Gesperrt', onselect: vi.fn(), disabled: true },
    ],
    onclose,
  });
  return { ...result, onclose, onselect };
}

describe('ActionSheet', () => {
  it('opens as a modal dialog titled after the item', () => {
    const { container } = setup();
    expect(container.querySelector('dialog')).toHaveAttribute('open');
    expect(screen.getByRole('dialog', { name: 'Fernando' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Gesperrt' })).toBeDisabled();
  });

  it('is marked so an enclosing Sheet does not start a close-drag from it', () => {
    const { container } = setup();
    expect(container.querySelector('dialog')).toHaveAttribute('data-no-sheet-drag');
  });

  it('runs the chosen action, then closes', async () => {
    const { onclose, onselect } = setup();
    await fireEvent.click(screen.getByRole('button', { name: 'Als Nächstes spielen' }));
    expect(onclose).toHaveBeenCalledOnce();
    expect(onselect).toHaveBeenCalledOnce();
    expect(onselect.mock.invocationCallOrder[0]).toBeLessThan(onclose.mock.invocationCallOrder[0]!);
  });

  it('still closes when the chosen action throws', async () => {
    const onclose = vi.fn();
    const failure = new Error('boom');
    render(ActionSheet, {
      open: true,
      title: 'Fernando',
      actions: [
        {
          label: 'Kaputt',
          onselect: () => {
            throw failure;
          },
        },
      ],
      onclose,
    });
    const errors: unknown[] = [];
    const onerror = (event: ErrorEvent) => {
      event.preventDefault();
      errors.push(event.error);
    };
    window.addEventListener('error', onerror);
    try {
      await fireEvent.click(screen.getByRole('button', { name: 'Kaputt' }));
    } finally {
      window.removeEventListener('error', onerror);
    }
    expect(errors).toEqual([failure]);
    expect(onclose).toHaveBeenCalledOnce();
  });

  it('cancels via the cancel button', async () => {
    const { onclose, onselect } = setup();
    await fireEvent.click(screen.getByRole('button', { name: 'Abbrechen' }));
    expect(onclose).toHaveBeenCalledOnce();
    expect(onselect).not.toHaveBeenCalled();
  });

  it('keeps Escape from reaching window listeners (the Now Playing sheet)', async () => {
    const onWindowKey = vi.fn();
    window.addEventListener('keydown', onWindowKey);
    try {
      setup();
      await fireEvent.keyDown(screen.getByRole('button', { name: 'Abbrechen' }), { key: 'Escape' });
      expect(onWindowKey).not.toHaveBeenCalled();
    } finally {
      window.removeEventListener('keydown', onWindowKey);
    }
  });

  it('closes the dialog when open turns false', async () => {
    const { container, rerender } = setup();
    await rerender({ open: false });
    expect(container.querySelector('dialog')).not.toHaveAttribute('open');
  });

  it('renders group headings once per group', () => {
    render(ActionSheet, {
      open: true,
      title: 'Playlist',
      actions: [
        { label: 'Eins', onselect: vi.fn() },
        { label: 'Zwei', onselect: vi.fn(), group: 'R' },
        { label: 'Drei', onselect: vi.fn(), group: 'R' },
        { label: 'Vier', onselect: vi.fn(), group: 'A' },
      ],
      onclose: vi.fn(),
    });
    expect(screen.getAllByRole('heading').map((h) => h.textContent)).toEqual(['R', 'A']);
    const labels = ['Eins', 'Zwei', 'Drei', 'Vier'];
    for (const label of labels) expect(screen.getByRole('button', { name: label })).toBeVisible();
    expect(screen.getAllByRole('button')).toHaveLength(5); // four actions + cancel
  });
});
