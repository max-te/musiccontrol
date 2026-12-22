import { fireEvent, screen, within } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { flushSync } from 'svelte';
import { describe, expect, it, vi } from 'vitest';
import { kodiAlbumId, kodiTrackId } from '../../src/lib/library/ids';
import type { QueueItem } from '../../src/lib/queue/types';
import QueuePanel from '../../src/routes/QueuePanel.svelte';
import { renderWithServices, stubServices } from '../helpers/stub-services';

const albumId = kodiAlbumId(3);

function queueItem(index: number): QueueItem {
  return {
    key: `track:${index}`,
    index,
    trackId: kodiTrackId(index + 1),
    title: `Song ${index + 1}`,
    artist: 'ABBA',
    album: 'Arrival',
    albumId,
    duration: 180,
  };
}

function setup({ loaded = true, docked = false } = {}) {
  const stub = stubServices();
  if (loaded) {
    stub.player.item = {
      trackId: kodiTrackId(1),
      title: 'Song 1',
      artist: 'ABBA',
      artists: [],
      album: 'Arrival',
      albumId,
    };
    stub.queue.status = 'ready';
    stub.queue.items = [0, 1, 2].map(queueItem);
    stub.queue.currentIndex = 0;
  }
  const onclose = vi.fn();
  const rendered = renderWithServices(stub.services, QueuePanel, { docked, onclose });
  return { stub, onclose, ...rendered };
}

describe('QueuePanel', () => {
  it('says that nothing is playing and leaves the queue alone', () => {
    const { stub } = setup({ loaded: false, docked: true });
    expect(screen.getByText('Gerade läuft nichts.')).toBeVisible();
    expect(screen.queryByText('Wird geladen …')).toBeNull();
    expect(stub.queue.activate).not.toHaveBeenCalled();
  });

  it('follows the queue while mounted', () => {
    const { stub, unmount } = setup();
    expect(stub.queue.active).toBe(true);
    unmount();
    expect(stub.queue.active).toBe(false);
  });

  it('separates the playing song from the next ones and jumps to a song', async () => {
    const { stub } = setup();
    const panel = screen.getByRole('complementary', { name: 'Warteschlange' });
    expect(
      within(panel)
        .getAllByRole('heading')
        .map((h) => h.textContent),
    ).toEqual(['Warteschlange', 'Läuft gerade', 'Als Nächstes']);
    await userEvent.click(within(panel).getByRole('button', { name: /Song 2/ }));
    expect(stub.queue.jumpTo).toHaveBeenCalledWith(1);
  });

  it('closes with the button', async () => {
    const { onclose } = setup({ docked: true });
    await userEvent.click(screen.getByRole('button', { name: 'Schließen' }));
    expect(onclose).toHaveBeenCalledOnce();
  });

  it.each([
    { docked: false, calls: 1 },
    { docked: true, calls: 0 },
  ])('Escape closes only the drawer (docked: $docked)', async ({ docked, calls }) => {
    const { onclose } = setup({ docked });
    await fireEvent.keyDown(screen.getByRole('button', { name: 'Schließen' }), { key: 'Escape' });
    expect(onclose).toHaveBeenCalledTimes(calls);
  });

  it('stays open when Escape closes the confirmation', async () => {
    const { onclose } = setup();
    await userEvent.click(screen.getByRole('button', { name: 'Warteschlange leeren' }));
    const confirmation = screen.getByRole('dialog', {
      name: 'Die Titel nach dem aktuellen entfernen?',
    });
    await fireEvent.keyDown(within(confirmation).getByRole('button', { name: 'Abbrechen' }), {
      key: 'Escape',
    });
    expect(onclose).not.toHaveBeenCalled();
  });

  it('closes the confirmation when playback ends', async () => {
    const { stub } = setup({ docked: true });
    await userEvent.click(screen.getByRole('button', { name: 'Warteschlange leeren' }));
    const name = 'Die Titel nach dem aktuellen entfernen?';
    expect(screen.getByRole('dialog', { name })).toBeVisible();
    stub.player.item = null;
    flushSync();
    expect(screen.queryByRole('dialog', { name })).toBeNull();
  });
});
