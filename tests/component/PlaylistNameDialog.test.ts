import { fireEvent, screen, waitFor } from '@testing-library/svelte';
import { describe, expect, it, vi } from 'vitest';
import PlaylistNameDialog from '../../src/routes/PlaylistNameDialog.svelte';
import { renderWithServices, stubServices } from '../helpers/stub-services';

function setup(
  props: {
    open?: boolean;
    mode?: 'create' | 'rename';
    current?: string;
    existing?: string[];
  } = {},
) {
  const stub = stubServices();
  stub.playlistService.list.mockResolvedValue(props.existing ?? ['Sonntag']);
  const onsubmit = vi.fn();
  const oncancel = vi.fn();
  const rendered = renderWithServices(stub.services, PlaylistNameDialog, {
    open: props.open ?? true,
    mode: props.mode ?? 'create',
    current: props.current,
    onsubmit,
    oncancel,
  });
  return { stub, onsubmit, oncancel, ...rendered };
}

describe('PlaylistNameDialog', () => {
  it('does not load playlists while closed and loads once opened', async () => {
    const { stub, rerender } = setup({ open: false });
    expect(stub.playlistService.list).not.toHaveBeenCalled();

    await rerender({ open: true });
    await waitFor(() => expect(stub.playlistService.list).toHaveBeenCalledOnce());
  });

  it('uses create and rename titles and prefills the current name when renaming', () => {
    const create = setup({ mode: 'create' });
    expect(screen.getByRole('dialog', { name: 'Neue Playlist' })).toBeVisible();
    expect(screen.getByRole('textbox', { name: 'Name' })).toHaveValue('');
    create.unmount();

    setup({ mode: 'rename', current: 'Sonntag' });
    expect(screen.getByRole('dialog', { name: 'Playlist umbenennen' })).toBeVisible();
    expect(screen.getByRole('textbox', { name: 'Name' })).toHaveValue('Sonntag');
  });

  it('rejects invalid and duplicate names in create mode', async () => {
    const { stub, onsubmit } = setup({ existing: ['Sonntag'] });
    await waitFor(() => expect(stub.playlistService.list).toHaveBeenCalledOnce());
    const field = screen.getByRole('textbox', { name: 'Name' });
    const save = screen.getByRole('button', { name: 'Speichern' });

    const cases: Array<[string, string]> = [
      ['   ', 'Bitte einen Namen eingeben.'],
      ['a/b', 'Der Name darf kein „/“ oder „\\“ enthalten.'],
      ['a\\b', 'Der Name darf kein „/“ oder „\\“ enthalten.'],
      ['.hidden', 'Der Name darf nicht mit einem Punkt beginnen.'],
      ['sonntag', 'Es gibt schon eine Playlist mit diesem Namen.'],
    ];

    for (const [value, message] of cases) {
      await fireEvent.input(field, { target: { value } });
      await fireEvent.click(save);
      expect(screen.getByText(message)).toBeVisible();
      expect(onsubmit).not.toHaveBeenCalled();
    }
  });

  it('allows keeping or recasing the current name in rename mode and trims valid input', async () => {
    const { stub, onsubmit } = setup({ mode: 'rename', current: 'Sonntag', existing: ['Sonntag'] });
    await waitFor(() => expect(stub.playlistService.list).toHaveBeenCalledOnce());
    const field = screen.getByRole('textbox', { name: 'Name' });
    const save = screen.getByRole('button', { name: 'Speichern' });

    await fireEvent.input(field, { target: { value: '  sonntag  ' } });
    await fireEvent.click(save);
    expect(onsubmit).toHaveBeenCalledExactlyOnceWith('sonntag');
  });

  it('clears a validation error when closed and reopened', async () => {
    const { rerender } = setup();
    await fireEvent.click(screen.getByRole('button', { name: 'Speichern' }));
    expect(screen.getByText('Bitte einen Namen eingeben.')).toBeVisible();

    await rerender({ open: false });
    await rerender({ open: true });
    expect(screen.queryByText('Bitte einen Namen eingeben.')).toBeNull();
  });

  it('calls oncancel when cancelled', async () => {
    const { oncancel, onsubmit } = setup();
    await fireEvent.click(screen.getByRole('button', { name: 'Abbrechen' }));
    expect(oncancel).toHaveBeenCalledOnce();
    expect(onsubmit).not.toHaveBeenCalled();
  });
});
