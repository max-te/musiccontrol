import { fireEvent, render, screen } from '@testing-library/svelte';
import { describe, expect, it, vi } from 'vite-plus/test';
import TrackRow from '../../src/ui/TrackRow.svelte';

describe('TrackRow', () => {
  it('shows number, title, duration and plays on tap', async () => {
    const onplay = vi.fn();
    render(TrackRow, { number: 3, title: 'Dritter Titel', duration: 60, onplay });
    const row = screen.getByRole('button', { name: /Dritter Titel/ });
    expect(row).toHaveTextContent('3');
    expect(row).toHaveTextContent('1:00');
    await fireEvent.click(row);
    expect(onplay).toHaveBeenCalledOnce();
  });

  it('shows the track artist only when given', () => {
    render(TrackRow, {
      number: 1,
      title: 'Fernando',
      artist: 'ABBA',
      duration: 250,
      onplay: vi.fn(),
    });
    expect(screen.getByRole('button')).toHaveTextContent('ABBA');
  });

  it('marks the playing track', () => {
    render(TrackRow, { number: 1, title: 'X', duration: 1, playing: true, onplay: vi.fn() });
    expect(screen.getByRole('button')).toHaveAttribute('aria-current', 'true');
  });

  it('offers a more-actions button described by the title, separate from play', async () => {
    const onplay = vi.fn();
    const onmore = vi.fn();
    render(TrackRow, { number: 1, title: 'Fernando', duration: 1, onplay, onmore });
    const more = screen.getByRole('button', { name: 'Weitere Aktionen' });
    expect(more).toHaveAccessibleDescription('Fernando');
    await fireEvent.click(more);
    expect(onmore).toHaveBeenCalledOnce();
    expect(onplay).not.toHaveBeenCalled();
    // The song title still names exactly one button: the play row.
    expect(screen.getAllByRole('button', { name: /Fernando/ })).toHaveLength(1);
  });

  it('has no more-actions button without onmore', () => {
    render(TrackRow, { number: 1, title: 'X', duration: 1, onplay: vi.fn() });
    expect(screen.queryByRole('button', { name: 'Weitere Aktionen' })).toBeNull();
  });
});
