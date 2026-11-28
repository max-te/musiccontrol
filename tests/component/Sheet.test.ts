import { fireEvent, render, screen } from '@testing-library/svelte';
import { createRawSnippet } from 'svelte';
import { describe, expect, it, vi } from 'vitest';
import Sheet from '../../src/ui/Sheet.svelte';

const children = createRawSnippet(() => ({ render: () => '<p>Inhalt</p>' }));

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
});
