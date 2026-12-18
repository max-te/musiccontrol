import { fireEvent, render, screen } from '@testing-library/svelte';
import { describe, expect, it, vi } from 'vite-plus/test';
import type { PositionClock } from '../../src/lib/player/position';
import MiniPlayer from '../../src/ui/MiniPlayer.svelte';

function setup(playing = true, clock: Partial<PositionClock> = {}) {
  const ontoggle = vi.fn();
  const onopen = vi.fn();
  const { container } = render(MiniPlayer, {
    title: 'Dancing Queen',
    artist: 'ABBA',
    placeholder: { initials: 'AR', hue: 1 },
    playing,
    clock: { base: 0, at: Date.now(), playing, duration: 0, ...clock },
    ontoggle,
    onopen,
  });
  const progressFill = () => container.querySelector<HTMLElement>('.progress-fill');
  return { ontoggle, onopen, progressFill };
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

  it('opens on a swipe up and ignores a cancelled gesture', async () => {
    const { onopen } = setup();
    const region = screen.getByRole('region', { name: 'Läuft gerade' });
    await fireEvent.pointerDown(region, { clientY: 100 });
    await fireEvent.pointerUp(region, { clientY: 40 });
    expect(onopen).toHaveBeenCalledOnce();
    onopen.mockClear();
    await fireEvent.pointerDown(region, { clientY: 100 });
    await fireEvent.pointerCancel(region);
    await fireEvent.pointerUp(region, { clientY: 40 });
    expect(onopen).not.toHaveBeenCalled();
  });

  it('fills the progress stripe by the share of the track played', () => {
    const { progressFill } = setup(false, { base: 30, duration: 120 });
    expect(progressFill()?.style.transform).toBe('scaleX(0.25)');
  });

  it('advances the progress stripe while playing', async () => {
    vi.useFakeTimers();
    try {
      const { progressFill } = setup(true, { base: 30, at: Date.now(), duration: 100 });
      expect(progressFill()?.style.transform).toBe('scaleX(0.3)');
      await vi.advanceTimersByTimeAsync(10_000);
      expect(progressFill()?.style.transform).toBe('scaleX(0.4)');
    } finally {
      vi.useRealTimers();
    }
  });

  it('shows no progress stripe when the duration is unknown', () => {
    const { progressFill } = setup(true, { base: 30, duration: 0 });
    expect(progressFill()).toBeNull();
  });
});
