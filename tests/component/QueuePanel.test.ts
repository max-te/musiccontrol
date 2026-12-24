import { fireEvent, screen, within } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { flushSync } from 'svelte';
import { describe, expect, it, vi } from 'vitest';
import { kodiAlbumId, kodiArtistId, kodiTrackId } from '../../src/lib/library/ids';
import type { QueueItem } from '../../src/lib/queue/types';
import QueuePanel from '../../src/routes/QueuePanel.svelte';
import { renderWithServices, stubServices } from '../helpers/stub-services';

const albumId = kodiAlbumId(3);
const artistId = kodiArtistId(4);

function queueItem(index: number): QueueItem {
  return {
    key: `track:${index}`,
    index,
    trackId: kodiTrackId(index + 1),
    title: `Song ${index + 1}`,
    artist: 'ABBA',
    artists: [{ id: artistId, name: 'ABBA' }],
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

  it('opens album, artist and playlist actions from a queue row menu', async () => {
    const { stub } = setup();
    const row = screen.getByText('Song 2').closest('li')!;
    await userEvent.click(within(row).getByRole('button', { name: 'Weitere Aktionen' }));
    let menu = screen.getByRole('dialog', { name: 'Song 2' });
    await userEvent.click(within(menu).getByRole('button', { name: 'Zum Album' }));
    expect(stub.router.navigate).toHaveBeenCalledWith({ name: 'album', id: albumId });

    await userEvent.click(within(row).getByRole('button', { name: 'Weitere Aktionen' }));
    menu = screen.getByRole('dialog', { name: 'Song 2' });
    await userEvent.click(within(menu).getByRole('button', { name: 'Zum Interpreten' }));
    expect(stub.router.navigate).toHaveBeenCalledWith({ name: 'artist', id: artistId });

    await userEvent.click(within(row).getByRole('button', { name: 'Weitere Aktionen' }));
    menu = screen.getByRole('dialog', { name: 'Song 2' });
    await userEvent.click(within(menu).getByRole('button', { name: 'Zur Playlist hinzufügen…' }));
    expect(screen.getByRole('dialog', { name: 'Zur Playlist hinzufügen' })).toBeVisible();
  });

  describe('queue row menu', () => {
    const openMenu = async (title: string) => {
      const row = screen.getByText(title).closest('li')!;
      await userEvent.click(within(row).getByRole('button', { name: 'Weitere Aktionen' }));
      return screen.getByRole('dialog', { name: title });
    };

    it('does not offer queueing a song that is already queued', async () => {
      setup();
      const menu = await openMenu('Song 2');
      expect(within(menu).queryByRole('button', { name: 'Als Nächstes spielen' })).toBeNull();
    });

    it('opens the menu of the playing song without move or remove', async () => {
      const { stub } = setup();
      const menu = await openMenu('Song 1');
      expect(within(menu).queryByRole('button', { name: 'Nach oben' })).toBeNull();
      expect(within(menu).queryByRole('button', { name: 'Nach unten' })).toBeNull();
      expect(within(menu).queryByRole('button', { name: 'Entfernen' })).toBeNull();
      expect(stub.queue.move).not.toHaveBeenCalled();
      expect(stub.queue.remove).not.toHaveBeenCalled();
    });

    it('moves the first upcoming song down but not up, and removes it', async () => {
      const { stub } = setup();
      let menu = await openMenu('Song 2');
      expect(within(menu).queryByRole('button', { name: 'Nach oben' })).toBeNull();
      await userEvent.click(within(menu).getByRole('button', { name: 'Nach unten' }));
      expect(stub.queue.move).toHaveBeenCalledExactlyOnceWith(1, 2);

      menu = await openMenu('Song 2');
      await userEvent.click(within(menu).getByRole('button', { name: 'Entfernen' }));
      expect(stub.queue.remove).toHaveBeenCalledExactlyOnceWith(1);
    });

    it('moves the last song up but not down', async () => {
      const { stub } = setup();
      const menu = await openMenu('Song 3');
      expect(within(menu).queryByRole('button', { name: 'Nach unten' })).toBeNull();
      await userEvent.click(within(menu).getByRole('button', { name: 'Nach oben' }));
      expect(stub.queue.move).toHaveBeenCalledExactlyOnceWith(2, 1);
    });

    it('asks which artist when a song has several', async () => {
      const { stub } = setup();
      const queen = { id: kodiArtistId(5), name: 'Queen' };
      stub.queue.items = stub.queue.items.map((item) => ({
        ...item,
        artists: [...item.artists, queen],
      }));
      const menu = await openMenu('Song 2');
      await userEvent.click(within(menu).getByRole('button', { name: 'Zum Interpreten' }));
      const chooser = screen.getByRole('dialog', { name: 'Zum Interpreten' });
      await userEvent.click(within(chooser).getByRole('button', { name: 'Queen' }));
      expect(stub.router.navigate).toHaveBeenCalledExactlyOnceWith({
        name: 'artist',
        id: queen.id,
      });
    });

    it('follows its song when the queue changes underneath', async () => {
      const { stub } = setup();
      const [first, second, third] = stub.queue.items;
      const menu = await openMenu('Song 2');
      stub.queue.items = [first!, { ...third!, index: 1 }, { ...second!, index: 2 }];
      flushSync();
      await userEvent.click(within(menu).getByRole('button', { name: 'Entfernen' }));
      expect(stub.queue.remove).toHaveBeenCalledExactlyOnceWith(2);
    });

    it('closes when its song leaves the queue', async () => {
      const { stub } = setup();
      await openMenu('Song 2');
      stub.queue.items = stub.queue.items.filter((item) => item.index !== 1);
      flushSync();
      expect(screen.queryByRole('dialog', { name: 'Song 2' })).toBeNull();
      expect(stub.queue.remove).not.toHaveBeenCalled();
    });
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
