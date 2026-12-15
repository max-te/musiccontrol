import { fireEvent, screen, waitFor, within } from '@testing-library/svelte';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { kodiAlbumId, kodiTrackId } from '../../src/lib/library/ids';
import type { Track } from '../../src/lib/library/types';
import { PlaylistHelperError } from '../../src/lib/playlists/errors';
import type { PlaylistDetail, PlaylistEntry } from '../../src/lib/playlists/types';
import Playlist from '../../src/routes/Playlist.svelte';
import { toasts } from '../../src/ui/toasts.svelte';
import { renderWithServices, stubServices } from '../helpers/stub-services';

function track(id: number, title: string): Track {
  return {
    id: kodiTrackId(id),
    title,
    displayArtist: 'ABBA',
    albumId: kodiAlbumId(1),
    albumTitle: 'Arrival',
    disc: 1,
    trackNumber: id,
    duration: 60,
  };
}

function detail(name: string, titles: readonly string[]): PlaylistDetail {
  const tracks = titles.map((title, i) => track(i + 1, title));
  return {
    name,
    entries: tracks.map((t) => ({
      kind: 'track',
      key: `/m/${t.title}.mp3#0`,
      file: `/m/${t.title}.mp3`,
      track: t,
    })),
    tracks,
    totalDuration: tracks.length * 60,
  };
}

/** `full` as a read in progress reports it: entries from `pendingFrom` on not looked up yet. */
function loading(full: PlaylistDetail, pendingFrom: number): PlaylistDetail {
  const entries = full.entries.map((entry, i): PlaylistEntry =>
    i < pendingFrom
      ? entry
      : {
          kind: 'pending',
          key: entry.key,
          file: entry.file,
          label: entry.file.slice('/m/'.length),
        },
  );
  return {
    ...full,
    entries,
    tracks: full.tracks.slice(0, pendingFrom),
    totalDuration: pendingFrom * 60,
  };
}

type OnProgress = (detail: PlaylistDetail) => void;

/** A promise settled from the test, for edits still waiting on Kodi. */
function deferred() {
  let resolve!: () => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<void>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

const shownTitles = (container: HTMLElement) =>
  Array.from(container.querySelectorAll('.tracks .title'), (title) => title.textContent);

async function chooseRowAction(title: string, action: string) {
  await fireEvent.click(
    screen.getByRole('button', { name: 'Weitere Aktionen', description: title }),
  );
  await fireEvent.click(
    within(screen.getByRole('dialog', { name: title })).getByRole('button', { name: action }),
  );
}

function setup(name = 'Sonntag') {
  const stub = stubServices();
  stub.playlistService.get.mockResolvedValue(detail(name, ['Eins', 'Zwei', 'Drei']));
  const show = () => renderWithServices(stub.services, Playlist, { name });
  return { stub, show };
}

afterEach(() => {
  vi.restoreAllMocks();
  toasts.items = [];
});

describe('Playlist', () => {
  it('shows the gone message', async () => {
    const { stub, show } = setup();
    stub.playlistService.get.mockRejectedValue(new PlaylistHelperError('not_found'));
    show();
    expect(await screen.findByText('Diese Playlist gibt es nicht mehr.')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Playlisten' })).toHaveAttribute('href', '#/playlists');
  });

  it('failed reorder shows the toast and reloads', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
      height: 56,
    } as DOMRect);
    const { stub, show } = setup();
    stub.playlistService.move.mockRejectedValue(new PlaylistHelperError('failed'));
    const { container } = show();
    await screen.findByRole('button', { name: /Eins/ });

    const handle = container.querySelectorAll<HTMLElement>('.handle')[0]!;
    await fireEvent.pointerDown(handle, { clientY: 100, pointerId: 1 });
    await fireEvent.pointerMove(handle, { clientY: 212, pointerId: 1 });
    await fireEvent.pointerUp(handle, { clientY: 212, pointerId: 1 });

    expect(stub.playlistService.move).toHaveBeenCalledExactlyOnceWith('Sonntag', 0, 2);
    await waitFor(() => expect(stub.playlistService.get).toHaveBeenCalledTimes(2));
    expect(toasts.items.map((toast) => toast.message)).toEqual([
      'Playlist konnte nicht gespeichert werden',
    ]);
  });

  it('shows only the live-connection message in HTTP mode', () => {
    const { stub, show } = setup();
    stub.connection.mode = 'http';
    show();
    expect(
      screen.getByText('Playlisten sind ohne Live-Verbindung zu Kodi nicht verfügbar.'),
    ).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Abspielen' })).toBeNull();
    expect(stub.playlistService.get).not.toHaveBeenCalled();
  });

  it('reloads when a broadcast names this playlist', async () => {
    const { stub, show } = setup();
    show();
    await screen.findByRole('button', { name: /Eins/ });
    stub.emitChange(['Andere']);
    stub.emitChange(['Sonntag']);
    await waitFor(() => expect(stub.playlistService.get).toHaveBeenCalledTimes(2));
  });

  async function deleteSonntag() {
    await screen.findByRole('button', { name: /Eins/ });
    await fireEvent.click(screen.getAllByRole('button', { name: 'Weitere Aktionen' })[0]!);
    const menu = screen.getByRole('dialog', { name: 'Sonntag' });
    await fireEvent.click(within(menu).getByRole('button', { name: 'Löschen' }));
    const confirm = screen.getByRole('dialog', { name: '„Sonntag“ löschen?' });
    await fireEvent.click(within(confirm).getByRole('button', { name: 'Löschen' }));
  }

  it('deletes after confirmation and goes back to the list it came from', async () => {
    vi.spyOn(history, 'length', 'get').mockReturnValue(3);
    const back = vi.spyOn(history, 'back').mockImplementation(() => {});
    const { stub, show } = setup();
    show();
    await deleteSonntag();
    expect(stub.playlistService.delete).toHaveBeenCalledExactlyOnceWith('Sonntag');
    await waitFor(() => expect(back).toHaveBeenCalledOnce());
    expect(stub.router.replace).not.toHaveBeenCalled();
  });

  it('deletes and replaces the page with the list when there is no history', async () => {
    vi.spyOn(history, 'length', 'get').mockReturnValue(1);
    const back = vi.spyOn(history, 'back').mockImplementation(() => {});
    const { stub, show } = setup();
    show();
    await deleteSonntag();
    await waitFor(() =>
      expect(stub.router.replace).toHaveBeenCalledExactlyOnceWith({ name: 'playlists' }),
    );
    expect(back).not.toHaveBeenCalled();
  });

  describe('while edits are still saving', () => {
    it('a reload in between never reverts the list', async () => {
      const { stub, show } = setup();
      const first = deferred();
      const second = deferred();
      stub.playlistService.move
        .mockImplementationOnce(() => first.promise)
        .mockImplementationOnce(() => second.promise);
      const { container } = show();
      await screen.findByRole('button', { name: /Eins/ });

      await chooseRowAction('Eins', 'Nach unten');
      await chooseRowAction('Eins', 'Nach unten');
      expect(stub.playlistService.move.mock.calls).toEqual([
        ['Sonntag', 0, 1],
        ['Sonntag', 1, 2],
      ]);
      expect(shownTitles(container)).toEqual(['Zwei', 'Drei', 'Eins']);

      // Kodi has stored the first move only.
      stub.playlistService.get.mockResolvedValue(detail('Sonntag', ['Zwei', 'Eins', 'Drei']));
      first.resolve();
      stub.emitChange(['Sonntag']);
      await flush();
      await flush();
      expect(shownTitles(container)).toEqual(['Zwei', 'Drei', 'Eins']);

      stub.playlistService.get.mockResolvedValue(detail('Sonntag', ['Zwei', 'Drei', 'Eins']));
      second.resolve();
      stub.emitChange(['Sonntag']);
      await waitFor(() => expect(stub.playlistService.get).toHaveBeenCalledTimes(2));
      await flush();
      expect(shownTitles(container)).toEqual(['Zwei', 'Drei', 'Eins']);
    });

    it('after a failed move it shows what Kodi stored once nothing is pending', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const { stub, show } = setup();
      const first = deferred();
      const second = deferred();
      stub.playlistService.move
        .mockImplementationOnce(() => first.promise)
        .mockImplementationOnce(() => second.promise);
      const { container } = show();
      await screen.findByRole('button', { name: /Eins/ });

      await chooseRowAction('Eins', 'Nach unten');
      await chooseRowAction('Eins', 'Nach unten');
      first.reject(new PlaylistHelperError('failed'));
      await flush();
      await flush();
      expect(toasts.items.map((toast) => toast.message)).toEqual([
        'Playlist konnte nicht gespeichert werden',
      ]);
      expect(stub.playlistService.get).toHaveBeenCalledOnce();
      expect(shownTitles(container)).toEqual(['Zwei', 'Drei', 'Eins']);

      // Only the second move (positions 1 and 2) reached Kodi.
      stub.playlistService.get.mockResolvedValue(detail('Sonntag', ['Eins', 'Drei', 'Zwei']));
      second.resolve();
      await waitFor(() => expect(shownTitles(container)).toEqual(['Eins', 'Drei', 'Zwei']));
      expect(stub.playlistService.get).toHaveBeenCalledTimes(2);
    });

    it('drops a read that started before an edit and reads again', async () => {
      const { stub, show } = setup();
      const { container } = show();
      await screen.findByRole('button', { name: /Eins/ });

      let answerStaleRead!: () => void;
      stub.playlistService.get.mockImplementationOnce(
        () =>
          new Promise<PlaylistDetail>((resolve) => {
            answerStaleRead = () => resolve(detail('Sonntag', ['Eins', 'Zwei', 'Drei']));
          }),
      );
      stub.emitChange(['Sonntag']);
      await waitFor(() => expect(stub.playlistService.get).toHaveBeenCalledTimes(2));

      stub.playlistService.get.mockResolvedValue(detail('Sonntag', ['Zwei', 'Eins', 'Drei']));
      await chooseRowAction('Eins', 'Nach unten');
      await flush();
      answerStaleRead();
      await waitFor(() => expect(stub.playlistService.get).toHaveBeenCalledTimes(3));
      await flush();
      expect(shownTitles(container)).toEqual(['Zwei', 'Eins', 'Drei']);
    });
  });

  describe('while the playlist loads', () => {
    it('shows pending rows and disables actions until the read completes', async () => {
      const { stub, show } = setup();
      const full = detail('Sonntag', ['Eins', 'Zwei', 'Drei']);
      let finish!: (detail: PlaylistDetail) => void;
      stub.playlistService.get.mockImplementation((_name: string, onProgress?: OnProgress) => {
        onProgress?.(loading(full, 1));
        return new Promise<PlaylistDetail>((resolve) => (finish = resolve));
      });
      const { container } = show();
      await waitFor(() => expect(shownTitles(container)).toEqual(['Eins', 'Zwei.mp3', 'Drei.mp3']));
      expect(screen.getAllByText('Wird geladen …')).toHaveLength(2);
      expect(screen.getByRole('button', { name: 'Abspielen' })).toBeDisabled();
      expect(screen.getByRole('button', { name: 'Zufällig' })).toBeDisabled();
      for (const button of screen.getAllByRole('button', { name: 'Weitere Aktionen' })) {
        expect(button).toBeDisabled();
      }
      finish(full);
      await waitFor(() => expect(screen.getByRole('button', { name: 'Abspielen' })).toBeEnabled());
      expect(shownTitles(container)).toEqual(['Eins', 'Zwei', 'Drei']);
    });

    it('fills known songs at once on a reload', async () => {
      const { stub, show } = setup();
      const { container } = show();
      await screen.findByRole('button', { name: /Eins/ });
      stub.playlistService.get.mockImplementation((_name: string, onProgress?: OnProgress) => {
        onProgress?.(loading(detail('Sonntag', ['Drei', 'Eins', 'Zwei']), 0));
        return new Promise<PlaylistDetail>(() => {});
      });
      stub.emitChange(['Sonntag']);
      await waitFor(() => expect(stub.playlistService.get).toHaveBeenCalledTimes(2));
      await flush();
      expect(shownTitles(container)).toEqual(['Drei', 'Eins', 'Zwei']);
      expect(screen.getByRole('button', { name: 'Abspielen' })).toBeEnabled();
    });

    it('keeps every row filled when a reorder is reloaded', async () => {
      const { stub, show } = setup();
      const { container } = show();
      await screen.findByRole('button', { name: /Eins/ });
      await chooseRowAction('Eins', 'Nach unten');
      await flush();
      expect(shownTitles(container)).toEqual(['Zwei', 'Eins', 'Drei']);

      stub.playlistService.get.mockImplementation((_name: string, onProgress?: OnProgress) => {
        onProgress?.(loading(detail('Sonntag', ['Zwei', 'Eins', 'Drei']), 0));
        return new Promise<PlaylistDetail>(() => {});
      });
      stub.emitChange(['Sonntag']);
      await waitFor(() => expect(stub.playlistService.get).toHaveBeenCalledTimes(2));
      await flush();
      expect(shownTitles(container)).toEqual(['Zwei', 'Eins', 'Drei']);
      expect(screen.queryByText('Wird geladen …')).toBeNull();
    });

    it('shows the load error with Retry when a read fails after progress', async () => {
      const { stub, show } = setup();
      stub.playlistService.get.mockImplementation(
        async (_name: string, onProgress?: OnProgress) => {
          onProgress?.(loading(detail('Sonntag', ['Eins', 'Zwei', 'Drei']), 1));
          await flush();
          throw new Error('down');
        },
      );
      const { container } = show();
      await screen.findByText('Die Playlist konnte nicht geladen werden.');
      expect(screen.getByRole('button', { name: 'Erneut versuchen' })).toBeEnabled();
      expect(shownTitles(container)).toEqual([]);
    });

    it('does not show progress from a read that overlapped an edit', async () => {
      const { stub, show } = setup();
      const { container } = show();
      await screen.findByRole('button', { name: /Eins/ });
      let progress!: OnProgress;
      stub.playlistService.get.mockImplementationOnce((_name: string, onProgress?: OnProgress) => {
        progress = onProgress!;
        return new Promise<PlaylistDetail>(() => {});
      });
      stub.emitChange(['Sonntag']);
      await waitFor(() => expect(stub.playlistService.get).toHaveBeenCalledTimes(2));
      stub.playlistService.move.mockImplementationOnce(() => new Promise<void>(() => {}));
      await chooseRowAction('Eins', 'Nach unten');
      progress(loading(detail('Sonntag', ['Eins', 'Zwei', 'Drei']), 0));
      await flush();
      expect(shownTitles(container)).toEqual(['Zwei', 'Eins', 'Drei']);
    });
  });

  describe('row menu', () => {
    it('acts on its row after a reload moved it', async () => {
      const { stub, show } = setup();
      show();
      await screen.findByRole('button', { name: /Eins/ });
      await fireEvent.click(
        screen.getByRole('button', { name: 'Weitere Aktionen', description: 'Zwei' }),
      );
      stub.playlistService.get.mockResolvedValue(detail('Sonntag', ['Zwei', 'Eins', 'Drei']));
      stub.emitChange(['Sonntag']);
      await waitFor(() => expect(stub.playlistService.get).toHaveBeenCalledTimes(2));
      await flush();

      const menu = screen.getByRole('dialog', { name: 'Zwei' });
      await fireEvent.click(within(menu).getByRole('button', { name: 'Aus Playlist entfernen' }));
      expect(stub.playlistService.remove).toHaveBeenCalledExactlyOnceWith('Sonntag', 0);
    });

    it('closes when a reload removed its row', async () => {
      const { stub, show } = setup();
      const { container } = show();
      await screen.findByRole('button', { name: /Eins/ });
      await fireEvent.click(
        screen.getByRole('button', { name: 'Weitere Aktionen', description: 'Zwei' }),
      );
      expect(container.ownerDocument.querySelector('dialog[open]')).not.toBeNull();
      stub.playlistService.get.mockResolvedValue(detail('Sonntag', ['Eins', 'Drei']));
      stub.emitChange(['Sonntag']);
      await waitFor(() => expect(shownTitles(container)).toEqual(['Eins', 'Drei']));
      expect(container.ownerDocument.querySelector('dialog[open]')).toBeNull();
    });
  });
});
