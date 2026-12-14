import { fireEvent, render, screen } from '@testing-library/svelte';
import { describe, expect, it, vi } from 'vite-plus/test';
import IdleBar from '../../src/ui/IdleBar.svelte';

describe('IdleBar', () => {
  it('says nothing is playing and starts party mode', async () => {
    const onparty = vi.fn();
    render(IdleBar, { onparty });
    expect(screen.getByText('Gerade läuft nichts.')).toBeVisible();
    await fireEvent.click(screen.getByRole('button', { name: 'Zufallsmix' }));
    expect(onparty).toHaveBeenCalledOnce();
  });

  it('can be disabled', () => {
    render(IdleBar, { onparty: vi.fn(), disabled: true });
    expect(screen.getByRole('button', { name: 'Zufallsmix' })).toBeDisabled();
  });
});
