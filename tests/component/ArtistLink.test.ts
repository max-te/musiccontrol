import { fireEvent, render, screen } from '@testing-library/svelte';
import { describe, expect, it, vi } from 'vite-plus/test';
import type { ArtistId } from '../../src/lib/library/ids';
import type { ArtistRef } from '../../src/lib/library/types';
import ArtistLink from '../../src/ui/ArtistLink.svelte';

const abba: ArtistRef = { id: 'k:4' as ArtistId, name: 'ABBA' };
const queen: ArtistRef = { id: 'k:7' as ArtistId, name: 'Queen' };

function setup(label: string, artists: ArtistRef[]) {
  const onselect = vi.fn();
  render(ArtistLink, { label, artists, onselect });
  return onselect;
}

describe('ArtistLink', () => {
  it('opens the only artist directly', async () => {
    const onselect = setup('ABBA', [abba]);
    await fireEvent.click(screen.getByRole('button', { name: 'ABBA' }));
    expect(onselect).toHaveBeenCalledWith(abba);
  });

  it('asks which artist to open when there are several', async () => {
    const onselect = setup('ABBA & Queen', [abba, queen]);
    await fireEvent.click(screen.getByRole('button', { name: 'ABBA & Queen' }));
    expect(onselect).not.toHaveBeenCalled();
    await fireEvent.click(screen.getByRole('button', { name: 'Queen' }));
    expect(onselect).toHaveBeenCalledWith(queen);
  });

  it('shows plain text without a known artist', () => {
    setup('Sender', []);
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getByText('Sender')).toBeInTheDocument();
  });
});
