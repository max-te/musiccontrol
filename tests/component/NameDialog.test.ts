import { fireEvent, render, screen } from '@testing-library/svelte';
import { describe, expect, it, vi } from 'vite-plus/test';
import NameDialog from '../../src/ui/NameDialog.svelte';

function setup(props: { error?: string | null; initial?: string } = {}) {
  const onsubmit = vi.fn();
  const oncancel = vi.fn();
  const result = render(NameDialog, {
    open: true,
    title: 'Playlist umbenennen',
    initial: props.initial ?? 'Alt',
    error: props.error ?? null,
    onsubmit,
    oncancel,
  });
  return { ...result, onsubmit, oncancel };
}

describe('NameDialog', () => {
  it('submits the typed text', async () => {
    const { onsubmit } = setup();
    const field = screen.getByRole('textbox', { name: 'Name' });
    expect(field).toHaveValue('Alt');
    await fireEvent.input(field, { target: { value: 'Neu' } });
    await fireEvent.click(screen.getByRole('button', { name: 'Speichern' }));
    expect(onsubmit).toHaveBeenCalledExactlyOnceWith('Neu');
  });

  it('submits on Enter', async () => {
    const { onsubmit } = setup();
    await fireEvent.submit(screen.getByRole('textbox', { name: 'Name' }).closest('form')!);
    expect(onsubmit).toHaveBeenCalledExactlyOnceWith('Alt');
  });

  it('shows the error and links it to the field', () => {
    setup({ error: 'Bitte einen Namen eingeben.' });
    const field = screen.getByRole('textbox', { name: 'Name' });
    expect(screen.getByText('Bitte einen Namen eingeben.')).toBeVisible();
    expect(field).toHaveAccessibleDescription('Bitte einen Namen eingeben.');
    expect(field).toBeInvalid();
  });

  it('cancel calls oncancel', async () => {
    const { oncancel, onsubmit } = setup();
    await fireEvent.click(screen.getByRole('button', { name: 'Abbrechen' }));
    expect(oncancel).toHaveBeenCalledOnce();
    expect(onsubmit).not.toHaveBeenCalled();
  });

  it('keeps Escape from reaching window listeners', async () => {
    const onWindowKey = vi.fn();
    window.addEventListener('keydown', onWindowKey);
    try {
      setup();
      await fireEvent.keyDown(screen.getByRole('textbox', { name: 'Name' }), { key: 'Escape' });
      expect(onWindowKey).not.toHaveBeenCalled();
    } finally {
      window.removeEventListener('keydown', onWindowKey);
    }
  });
});
