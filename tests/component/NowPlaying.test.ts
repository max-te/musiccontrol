import { fireEvent, screen, waitFor, within } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { flushSync } from 'svelte';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { kodiAlbumId, kodiArtistId, kodiTrackId } from '../../src/lib/library/ids';
import type { NowPlaying as NowPlayingItem } from '../../src/lib/player/now-playing';
import type { QueueItem } from '../../src/lib/queue/types';
import NowPlaying from '../../src/routes/NowPlaying.svelte';
import { toasts } from '../../src/ui/toasts.svelte';
import { renderWithServices, stubServices } from '../helpers/stub-services';

const abbaId = kodiArtistId(1);
const albumId = kodiAlbumId(3);

function makeItem(overrides: Partial<NowPlayingItem> = {}): NowPlayingItem {
  return {
    trackId: kodiTrackId(1),
    title: 'Dancing Queen',
    artist: 'ABBA',
    artists: [{ id: abbaId, name: 'ABBA' }],
    album: 'Arrival',
    albumId,
    ...overrides,
  };
}

function makeQueueItems(count: number): QueueItem[] {
  return Array.from({ length: count }, (_, index) => ({
    key: `track:${index + 1}`,
    index,
    trackId: kodiTrackId(index + 1),
    title: `Song ${index + 1}`,
    artist: 'ABBA',
    artists: [],
    album: 'Arrival',
    albumId,
    duration: 180,
  }));
}

function setup(options: { open?: boolean; item?: NowPlayingItem | null; playing?: boolean } = {}) {
  const stub = stubServices();
  stub.player.item = options.item === undefined ? makeItem() : options.item;
  stub.player.playing = options.playing ?? true;
  stub.player.clock = { base: 30, at: Date.now(), playing: false, duration: 200 };
  const onclose = vi.fn();
  const rendered = renderWithServices(stub.services, NowPlaying, {
    open: options.open ?? true,
    onclose,
  });
  return { stub, onclose, ...rendered };
}

afterEach(() => {
  toasts.items = [];
  vi.restoreAllMocks();
});

describe('NowPlaying', () => {
  it('shows the idle message when nothing is playing', () => {
    setup({ item: null });
    expect(screen.getByText('Gerade läuft nichts.')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Pause' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Stopp' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Warteschlange' })).toBeNull();
    expect(screen.queryByRole('slider', { name: 'Lautstärke' })).toBeNull();
  });

  it('navigates to artist and album and renders album as plain text without albumId', async () => {
    const first = setup();
    await userEvent.click(screen.getByRole('button', { name: 'ABBA' }));
    expect(first.onclose).toHaveBeenCalledOnce();
    expect(first.stub.router.navigate).toHaveBeenCalledWith({ name: 'artist', id: abbaId });

    await userEvent.click(screen.getByRole('button', { name: 'Arrival' }));
    expect(first.onclose).toHaveBeenCalledTimes(2);
    expect(first.stub.router.navigate).toHaveBeenCalledWith({ name: 'album', id: albumId });
    first.unmount();

    setup({ item: makeItem({ albumId: undefined }) });
    expect(screen.queryByRole('button', { name: 'Arrival' })).toBeNull();
    expect(screen.getByText('Arrival')).toBeVisible();
  });

  it('runs transport commands and shows an error toast on failure', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { stub } = setup({ playing: true });

    await userEvent.click(screen.getByRole('button', { name: 'Pause' }));
    expect(stub.playback.togglePause).toHaveBeenCalledOnce();

    await userEvent.click(screen.getByRole('button', { name: 'Nächster Titel' }));
    expect(stub.playback.next).toHaveBeenCalledOnce();

    await userEvent.click(screen.getByRole('button', { name: 'Vorheriger Titel' }));
    expect(stub.playback.previous).toHaveBeenCalledOnce();

    await userEvent.click(screen.getByRole('button', { name: 'Zufallswiedergabe' }));
    expect(stub.playback.setShuffle).toHaveBeenCalledWith(true);

    await userEvent.click(screen.getByRole('button', { name: 'Wiederholen: aus' }));
    expect(stub.playback.cycleRepeat).toHaveBeenCalledWith('off');

    stub.player.playing = false;
    stub.player.repeat = 'one';
    flushSync();
    expect(screen.getByRole('button', { name: 'Wiederholen: einen' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    stub.playback.togglePause.mockRejectedValueOnce(new Error('failed'));
    await userEvent.click(screen.getByRole('button', { name: 'Abspielen' }));
    await waitFor(() =>
      expect(toasts.items.map((toast) => toast.message)).toEqual(['Aktion fehlgeschlagen']),
    );
  });

  it('disables transport, seek, and volume controls while disconnected', () => {
    const { stub } = setup();
    stub.connection.drop();
    flushSync();

    expect(screen.getByRole('button', { name: 'Pause' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Stopp' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Nächster Titel' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Vorheriger Titel' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Zufallswiedergabe' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Wiederholen: aus' })).toBeDisabled();
    expect(screen.getByRole('slider', { name: 'Position' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Stumm' })).toBeDisabled();
    expect(screen.getByRole('slider', { name: 'Lautstärke' })).toBeDisabled();
  });

  it('previews seek without committing and holds the committed value until player.clock changes', async () => {
    const { stub } = setup();
    const seek = screen.getByRole('slider', { name: 'Position' }) as HTMLInputElement;
    expect(seek).toHaveValue('30');

    await fireEvent.input(seek, { target: { value: '80' } });
    expect(stub.playback.seek).not.toHaveBeenCalled();
    expect(seek).toHaveValue('80');

    await fireEvent.change(seek, { target: { value: '90' } });
    expect(stub.playback.seek).toHaveBeenCalledExactlyOnceWith(90);
    expect(seek).toHaveValue('90');

    stub.player.clock = { base: 92, at: Date.now(), playing: false, duration: 200 };
    flushSync();
    expect(seek).toHaveValue('92');
  });

  it('supports slider hold, stepper buttons, and mute for volume control', async () => {
    const { stub } = setup();
    stub.player.volume = 50;
    flushSync();

    const slider = screen.getByRole('slider', { name: 'Lautstärke' }) as HTMLInputElement;
    expect(slider).toHaveValue('50');
    await fireEvent.change(slider, { target: { value: '70' } });
    expect(stub.playback.setVolume).toHaveBeenCalledExactlyOnceWith(70);
    expect(slider).toHaveValue('70');

    stub.player.volume = 72;
    flushSync();
    expect(slider).toHaveValue('72');

    await userEvent.click(screen.getByRole('button', { name: 'Stumm' }));
    expect(stub.playback.toggleMute).toHaveBeenCalledOnce();

    stub.volumeControl.setStyle('buttons');
    flushSync();
    expect(screen.queryByRole('slider', { name: 'Lautstärke' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Leiser' }));
    expect(stub.playback.volumeDown).toHaveBeenCalledOnce();
    await userEvent.click(screen.getByRole('button', { name: 'Lauter' }));
    expect(stub.playback.volumeUp).toHaveBeenCalledOnce();
  });

  it('shows the party mode banner only when active and stops party mode', async () => {
    const { stub } = setup();
    expect(screen.queryByText('Zufallsmix läuft')).toBeNull();

    stub.player.partyMode = true;
    flushSync();
    expect(screen.getByText('Zufallsmix läuft')).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Zufallsmix beenden' }));
    expect(stub.queue.stopPartyMode).toHaveBeenCalledOnce();
  });

  it('activates the queue only while open, toggled on, and playing an item', async () => {
    const { stub, rerender } = setup({ open: false });
    expect(stub.queue.activate).not.toHaveBeenCalled();

    await rerender({ open: true });
    expect(stub.queue.activate).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole('button', { name: 'Warteschlange' }));
    expect(stub.queue.activate).toHaveBeenCalledOnce();
    expect(stub.queue.active).toBe(true);

    await userEvent.click(screen.getByRole('button', { name: 'Warteschlange' }));
    expect(stub.queue.active).toBe(false);

    await userEvent.click(screen.getByRole('button', { name: 'Warteschlange' }));
    expect(stub.queue.active).toBe(true);
    await rerender({ open: false });
    expect(stub.queue.active).toBe(false);

    await rerender({ open: true });
    await userEvent.click(screen.getByRole('button', { name: 'Warteschlange' }));
    expect(stub.queue.active).toBe(true);
    stub.player.item = null;
    flushSync();
    expect(stub.queue.active).toBe(false);
  });

  it('renders queue states and forwards jump, move, remove, and retry actions', async () => {
    const { stub } = setup();
    stub.queue.status = 'loading';
    await userEvent.click(screen.getByRole('button', { name: 'Warteschlange' }));
    expect(screen.getByText('Wird geladen …')).toBeVisible();

    stub.queue.status = 'error';
    flushSync();
    expect(screen.getByText('Die Warteschlange konnte nicht geladen werden.')).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Erneut versuchen' }));
    expect(stub.queue.reload).toHaveBeenCalledOnce();

    stub.queue.status = 'ready';
    stub.queue.items = makeQueueItems(1);
    stub.queue.currentIndex = 0;
    flushSync();
    expect(screen.getByText('Danach kommt nichts mehr.')).toBeVisible();

    stub.queue.items = makeQueueItems(3);
    flushSync();
    expect(screen.queryByText('Danach kommt nichts mehr.')).toBeNull();

    await userEvent.click(screen.getByRole('button', { name: /Song 2/ }));
    expect(stub.queue.jumpTo).toHaveBeenCalledWith(1);

    const rows = screen.getAllByRole('listitem');
    await fireEvent.click(within(rows[1]!).getByRole('button', { name: 'Weitere Aktionen' }));
    let menu = screen.getByRole('dialog', { name: 'Song 2' });
    await fireEvent.click(within(menu).getByRole('button', { name: 'Nach unten' }));
    expect(stub.queue.move).toHaveBeenCalledWith(1, 2);

    await fireEvent.click(within(rows[2]!).getByRole('button', { name: 'Weitere Aktionen' }));
    menu = screen.getByRole('dialog', { name: 'Song 3' });
    await fireEvent.click(within(menu).getByRole('button', { name: 'Entfernen' }));
    expect(stub.queue.remove).toHaveBeenCalledWith(2);
  });

  it('clears only upcoming items from the queue clear button regardless of play state', async () => {
    const { stub } = setup({ playing: false });
    stub.queue.status = 'ready';
    stub.queue.items = makeQueueItems(1);
    stub.queue.currentIndex = 0;
    await userEvent.click(screen.getByRole('button', { name: 'Warteschlange' }));
    expect(screen.getByRole('button', { name: 'Warteschlange leeren' })).toBeDisabled();

    stub.queue.items = makeQueueItems(3);
    flushSync();
    await userEvent.click(screen.getByRole('button', { name: 'Warteschlange leeren' }));
    const upcomingDialog = screen.getByRole('dialog', {
      name: 'Die Titel nach dem aktuellen entfernen?',
    });
    await userEvent.click(
      within(upcomingDialog).getByRole('button', { name: 'Warteschlange leeren' }),
    );
    expect(stub.queue.clearUpcoming).toHaveBeenCalledOnce();
    expect(stub.queue.clear).not.toHaveBeenCalled();
  });

  it('confirms stop playback, clears the queue, and closes the sheet only on success', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { stub, onclose } = setup({ playing: true });

    await userEvent.click(screen.getByRole('button', { name: 'Stopp' }));
    const stopDialog = screen.getByRole('dialog', {
      name: 'Wiedergabe beenden und die ganze Warteschlange leeren?',
    });
    await userEvent.click(within(stopDialog).getByRole('button', { name: 'Stopp' }));
    await waitFor(() => expect(onclose).toHaveBeenCalledOnce());
    expect(stub.queue.clear).toHaveBeenCalledOnce();

    stub.queue.clear.mockRejectedValueOnce(new Error('failed'));
    await userEvent.click(screen.getByRole('button', { name: 'Stopp' }));
    const retryDialog = screen.getByRole('dialog', {
      name: 'Wiedergabe beenden und die ganze Warteschlange leeren?',
    });
    await userEvent.click(within(retryDialog).getByRole('button', { name: 'Stopp' }));
    await waitFor(() =>
      expect(toasts.items.map((toast) => toast.message)).toEqual(['Aktion fehlgeschlagen']),
    );
    expect(onclose).toHaveBeenCalledOnce();
  });
});
