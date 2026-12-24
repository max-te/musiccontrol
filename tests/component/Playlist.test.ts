import { fireEvent, screen, waitFor, within } from '@testing-library/svelte';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  MUSICCONTROL_ADDON_ID,
  type HelperProgress,
  type HelperReply,
} from '../../src/lib/kodi/api/types';
import { kodiAlbumId } from '../../src/lib/library/ids';
import { PlaylistEditor } from '../../src/lib/playlists/playlist-editor.svelte';
import Playlist from '../../src/routes/Playlist.svelte';
import { toasts } from '../../src/ui/toasts.svelte';
import { songEntry } from '../helpers/fake-playlist-helper';
import { fakePlaylistService } from '../helpers/fake-playlist-service';
import { renderWithServices, stubServices } from '../helpers/stub-services';

const shownTitles = (container: HTMLElement) =>
  Array.from(container.querySelectorAll('.tracks .title'), (title) => title.textContent);

function setup(name = 'Sonntag') {
  const stub = stubServices();
  const { rpc, helper, service } = fakePlaylistService();
  helper.playlists.set(name, [1, 2, 3].map(songEntry));
  stub.openPlaylist.mockImplementation(
    (opened) => new PlaylistEditor(opened, { service, connection: stub.connection }),
  );
  const show = () => renderWithServices(stub.services, Playlist, { name });
  const reads = () =>
    rpc.calls
      .filter((call) => call.method === 'Addons.ExecuteAddon')
      .map((call) => call.params?.['params'] as string[])
      .filter(([command]) => command === 'read').length;
  const broadcast = (names: string[]) =>
    rpc.emit(
      'Other.playlists',
      { request: 'broadcast', ok: true, changed: names },
      MUSICCONTROL_ADDON_ID,
    );
  return { stub, helper, rpc, show, reads, broadcast };
}

const storedFiles = (helper: ReturnType<typeof setup>['helper'], name = 'Sonntag') =>
  helper.playlists.get(name)?.map((entry) => entry.file);

afterEach(() => {
  vi.restoreAllMocks();
  toasts.items = [];
});

describe('Playlist', () => {
  it('shows the gone message', async () => {
    const { helper, show } = setup();
    helper.playlists.clear();
    show();
    expect(await screen.findByText('Diese Playlist gibt es nicht mehr.')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Playlisten' })).toHaveAttribute('href', '#/playlists');
  });

  it('shows pending rows and disables actions until the read completes', async () => {
    const { helper, rpc, show } = setup();
    helper.serve(rpc, { silent: true });
    const { container } = show();
    const requests = () =>
      rpc.calls
        .filter((call) => call.method === 'Addons.ExecuteAddon')
        .map((call) => call.params?.['params'] as string[])
        .map(([, id]) => id ?? '');
    await waitFor(() => expect(requests()).toHaveLength(1));
    const request = requests()[0] ?? '';
    const emit = (data: HelperProgress | HelperReply) =>
      rpc.emit('Other.playlists', data, MUSICCONTROL_ADDON_ID);

    emit({
      request,
      ok: true,
      partial: true,
      changed: [],
      files: ['/m/1.mp3', '/m/2.mp3', '/m/3.mp3'],
    });
    emit({ request, ok: true, partial: true, changed: [], offset: 0, entries: [songEntry(1)] });
    await waitFor(() => expect(shownTitles(container)).toEqual(['T1', '2.mp3', '3.mp3']));
    expect(screen.getAllByText('Wird geladen …')).toHaveLength(2);
    expect(screen.getByRole('button', { name: 'Abspielen' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Zufällig' })).toBeDisabled();
    for (const button of screen.getAllByRole('button', { name: 'Weitere Aktionen' })) {
      expect(button).toBeDisabled();
    }

    emit({ request, ok: true, changed: [], entries: [1, 2, 3].map(songEntry) });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Abspielen' })).toBeEnabled());
    expect(shownTitles(container)).toEqual(['T1', 'T2', 'T3']);
  });

  it('failed reorder shows the toast and reloads', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
      height: 56,
    } as DOMRect);
    const { helper, show, reads } = setup();
    helper.failure = { command: 'move', error: 'failed' };
    const { container } = show();
    await screen.findByRole('button', { name: /T1/ });

    const handle = container.querySelectorAll<HTMLElement>('.handle')[0]!;
    await fireEvent.pointerDown(handle, { clientY: 100, pointerId: 1 });
    await fireEvent.pointerMove(handle, { clientY: 212, pointerId: 1 });
    await fireEvent.pointerUp(handle, { clientY: 212, pointerId: 1 });

    await waitFor(() => expect(reads()).toBe(2));
    expect(toasts.items.map((toast) => toast.message)).toEqual([
      'Playlist konnte nicht gespeichert werden',
    ]);
    await waitFor(() => expect(shownTitles(container)).toEqual(['T1', 'T2', 'T3']));
  });

  it('shows only the live-connection message in HTTP mode', () => {
    const { stub, rpc, show } = setup();
    stub.connection.mode = 'http';
    show();
    expect(
      screen.getByText('Playlisten sind ohne Live-Verbindung zu Kodi nicht verfügbar.'),
    ).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Abspielen' })).toBeNull();
    expect(rpc.calls).toEqual([]);
  });

  it('keeps the loaded playlist on screen while HTTP is parked for the background', async () => {
    const { stub, show } = setup();
    const { container } = show();
    await screen.findByRole('button', { name: /T1/ });

    stub.connection.mode = 'http';
    stub.connection.parked = true;
    await waitFor(() => expect(screen.getByRole('button', { name: 'Abspielen' })).toBeDisabled());
    expect(shownTitles(container)).toEqual(['T1', 'T2', 'T3']);
    expect(
      screen.queryByText('Playlisten sind ohne Live-Verbindung zu Kodi nicht verfügbar.'),
    ).toBeNull();
  });

  async function deleteSonntag() {
    await screen.findByRole('button', { name: /T1/ });
    await fireEvent.click(screen.getAllByRole('button', { name: 'Weitere Aktionen' })[0]!);
    const menu = screen.getByRole('dialog', { name: 'Sonntag' });
    await fireEvent.click(within(menu).getByRole('button', { name: 'Löschen' }));
    const confirm = screen.getByRole('dialog', { name: '„Sonntag“ löschen?' });
    await fireEvent.click(within(confirm).getByRole('button', { name: 'Löschen' }));
  }

  it('deletes after confirmation and goes back to the list it came from', async () => {
    vi.spyOn(history, 'length', 'get').mockReturnValue(3);
    const back = vi.spyOn(history, 'back').mockImplementation(() => {});
    const { stub, helper, show } = setup();
    show();
    await deleteSonntag();
    await waitFor(() => expect(back).toHaveBeenCalledOnce());
    expect(helper.playlists.has('Sonntag')).toBe(false);
    expect(stub.router.replace).not.toHaveBeenCalled();
  });

  it('deletes and replaces the page with the list when there is no history', async () => {
    vi.spyOn(history, 'length', 'get').mockReturnValue(1);
    const back = vi.spyOn(history, 'back').mockImplementation(() => {});
    const { stub, helper, show } = setup();
    show();
    await deleteSonntag();
    await waitFor(() =>
      expect(stub.router.replace).toHaveBeenCalledExactlyOnceWith({ name: 'playlists' }),
    );
    expect(helper.playlists.has('Sonntag')).toBe(false);
    expect(back).not.toHaveBeenCalled();
  });

  describe('row menu', () => {
    it('acts on its row after a reload moved it', async () => {
      const { helper, show, broadcast } = setup();
      const { container } = show();
      await screen.findByRole('button', { name: /T1/ });
      await fireEvent.click(
        screen.getByRole('button', { name: 'Weitere Aktionen', description: 'T2' }),
      );
      helper.playlists.set('Sonntag', [2, 1, 3].map(songEntry));
      broadcast(['Sonntag']);
      await waitFor(() => expect(shownTitles(container)).toEqual(['T2', 'T1', 'T3']));

      const menu = screen.getByRole('dialog', { name: 'T2' });
      await fireEvent.click(within(menu).getByRole('button', { name: 'Aus Playlist entfernen' }));
      await waitFor(() => expect(storedFiles(helper)).toEqual(['/m/1.mp3', '/m/3.mp3']));
    });

    it('closes when a reload removed its row', async () => {
      const { helper, show, broadcast } = setup();
      const { container } = show();
      await screen.findByRole('button', { name: /T1/ });
      await fireEvent.click(
        screen.getByRole('button', { name: 'Weitere Aktionen', description: 'T2' }),
      );
      expect(container.ownerDocument.querySelector('dialog[open]')).not.toBeNull();
      helper.playlists.set('Sonntag', [1, 3].map(songEntry));
      broadcast(['Sonntag']);
      await waitFor(() => expect(shownTitles(container)).toEqual(['T1', 'T3']));
      expect(container.ownerDocument.querySelector('dialog[open]')).toBeNull();
    });

    it('goes to the album of its track', async () => {
      const { stub, show } = setup();
      show();
      await screen.findByRole('button', { name: /T1/ });
      await fireEvent.click(
        screen.getByRole('button', { name: 'Weitere Aktionen', description: 'T2' }),
      );
      const menu = screen.getByRole('dialog', { name: 'T2' });
      await fireEvent.click(within(menu).getByRole('button', { name: 'Zum Album' }));
      expect(stub.router.navigate).toHaveBeenCalledExactlyOnceWith({
        name: 'album',
        id: kodiAlbumId(1),
      });
    });

    it('offers only its own actions for a file outside the library', async () => {
      const { helper, show } = setup();
      helper.playlists.set('Sonntag', [songEntry(1), { file: '/m/weg.mp3', song: null }]);
      show();
      await screen.findByRole('button', { name: /T1/ });
      await fireEvent.click(
        screen.getByRole('button', { name: 'Weitere Aktionen', description: 'weg.mp3' }),
      );
      const menu = screen.getByRole('dialog', { name: 'weg.mp3' });
      expect(within(menu).queryByRole('button', { name: 'Zum Album' })).toBeNull();
      expect(within(menu).queryByRole('button', { name: 'Als Nächstes spielen' })).toBeNull();
      expect(within(menu).getByRole('button', { name: 'Aus Playlist entfernen' })).toBeEnabled();
    });

    it('hides moving up on the first row and down on the last', async () => {
      const { show } = setup();
      show();
      await screen.findByRole('button', { name: /T1/ });
      await fireEvent.click(
        screen.getByRole('button', { name: 'Weitere Aktionen', description: 'T1' }),
      );
      const menu = screen.getByRole('dialog', { name: 'T1' });
      expect(within(menu).queryByRole('button', { name: 'Nach oben' })).toBeNull();
      expect(within(menu).getByRole('button', { name: 'Nach unten' })).toBeEnabled();
    });
  });
});
