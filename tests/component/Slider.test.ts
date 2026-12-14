import { fireEvent, render, screen } from '@testing-library/svelte';
import { describe, expect, it, vi } from 'vite-plus/test';
import Slider from '../../src/ui/Slider.svelte';

describe('Slider', () => {
  it('previews while dragging and commits once on release', async () => {
    const oncommit = vi.fn();
    const onpreview = vi.fn();
    render(Slider, { value: 10, max: 100, label: 'Position', oncommit, onpreview });
    const input = screen.getByRole('slider', { name: 'Position' }) as HTMLInputElement;
    await fireEvent.input(input, { target: { value: '40' } });
    expect(onpreview).toHaveBeenLastCalledWith(40);
    expect(oncommit).not.toHaveBeenCalled();
    await fireEvent.change(input, { target: { value: '42' } });
    expect(oncommit).toHaveBeenCalledExactlyOnceWith(42);
    expect(onpreview).toHaveBeenLastCalledWith(null);
  });

  it('can be disabled', () => {
    render(Slider, { value: 0, max: 10, label: 'Position', disabled: true, oncommit: vi.fn() });
    expect(screen.getByRole('slider')).toBeDisabled();
  });
});
