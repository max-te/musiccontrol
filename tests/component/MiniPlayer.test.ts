import { fireEvent, render, screen } from '@testing-library/svelte';
import { describe, expect, it, vi } from 'vitest';
import MiniPlayer from '../../src/ui/MiniPlayer.svelte';

function setup(playing = true) {
  const ontoggle = vi.fn();
  const onopen = vi.fn();
  render(MiniPlayer, {
    title: 'Dancing Queen',
    artist: 'ABBA',
    placeholder: { initials: 'AR', hue: 1 },
    playing,
    ontoggle,
    onopen,
  });
  return { ontoggle, onopen };
}

describe('MiniPlayer', () => {
  it('is a labelled region showing title and artist', () => {
    setup();
    const region = screen.getByRole('region', { name: 'Läuft gerade' });
    expect(region).toHaveTextContent('Dancing Queen');
    expect(region).toHaveTextContent('ABBA');
  });

  it('toggles playback without opening', async () => {
    const { ontoggle, onopen } = setup(true);
    await fireEvent.click(screen.getByRole('button', { name: 'Pause' }));
    expect(ontoggle).toHaveBeenCalledOnce();
    expect(onopen).not.toHaveBeenCalled();
  });

  it('shows Play when paused', () => {
    setup(false);
    expect(screen.getByRole('button', { name: 'Abspielen' })).toBeInTheDocument();
  });

  it('opens Now Playing when the track info is tapped', async () => {
    const { onopen } = setup();
    await fireEvent.click(screen.getByRole('button', { name: /Dancing Queen/ }));
    expect(onopen).toHaveBeenCalledOnce();
  });
});
