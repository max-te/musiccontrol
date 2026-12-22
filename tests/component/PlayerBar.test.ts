import { fireEvent, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { kodiTrackId } from '../../src/lib/library/ids';
import PlayerBar from '../../src/routes/PlayerBar.svelte';
import { renderWithServices, stubServices } from '../helpers/stub-services';

function setup({ loaded = true, queueOpen = false } = {}) {
  const stub = stubServices();
  if (loaded) {
    stub.player.item = {
      trackId: kodiTrackId(1),
      title: 'Dancing Queen',
      artist: 'ABBA',
      artists: [],
      album: 'Arrival',
      albumId: null,
    };
  }
  stub.player.clock = { base: 30, at: Date.now(), playing: false, duration: 200 };
  const onopen = vi.fn();
  const ontogglequeue = vi.fn();
  renderWithServices(stub.services, PlayerBar, { queueOpen, onopen, ontogglequeue });
  return { stub, onopen, ontogglequeue };
}

describe('PlayerBar', () => {
  it('renders nothing while no item is loaded', () => {
    setup({ loaded: false });
    expect(screen.queryByRole('region', { name: 'Läuft gerade' })).toBeNull();
  });

  it('shows the elapsed time and the total duration', () => {
    setup();
    const region = screen.getByRole('region', { name: 'Läuft gerade' });
    expect(region).toHaveTextContent('0:30');
    expect(region).toHaveTextContent('3:20');
    expect(region).not.toHaveTextContent('-2:50');
  });

  it('opens Now Playing from the track', async () => {
    const { onopen } = setup();
    await userEvent.click(screen.getByRole('button', { name: /Dancing Queen/ }));
    expect(onopen).toHaveBeenCalledOnce();
  });

  it('toggles the queue and shows whether it is open', async () => {
    const { ontogglequeue } = setup({ queueOpen: true });
    const button = screen.getByRole('button', { name: 'Warteschlange' });
    expect(button).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(button);
    expect(ontogglequeue).toHaveBeenCalledOnce();
  });

  it('seeks, skips and sets the volume', async () => {
    const { stub } = setup();
    await fireEvent.change(screen.getByRole('slider', { name: 'Position' }), {
      target: { value: '90' },
    });
    expect(stub.playback.seek).toHaveBeenCalledExactlyOnceWith(90);
    await userEvent.click(screen.getByRole('button', { name: 'Nächster Titel' }));
    expect(stub.playback.next).toHaveBeenCalledOnce();
    await fireEvent.change(screen.getByRole('slider', { name: 'Lautstärke' }), {
      target: { value: '70' },
    });
    expect(stub.playback.setVolume).toHaveBeenCalledExactlyOnceWith(70);
  });
});
