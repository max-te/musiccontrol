import { afterEach, describe, expect, it, vi } from 'vitest';
import { KodiApi } from '../../../src/lib/kodi/api/api';
import {
  MUSICCONTROL_ADDON_ID,
  type HelperEntry,
  type HelperProgress,
  type HelperReply,
} from '../../../src/lib/kodi/api/types';
import type { Connection } from '../../../src/lib/connection/connection.svelte';
import { PlaylistHelperError } from '../../../src/lib/playlists/errors';
import { PlaylistEditor } from '../../../src/lib/playlists/playlist-editor.svelte';
import { PlaylistService } from '../../../src/lib/playlists/playlist-service';
import { RecentPlaylists } from '../../../src/lib/playlists/recent-playlists.svelte';
import { FakeHelper, songEntry } from '../../helpers/fake-playlist-helper';
import { FakeRpc } from '../../helpers/fake-rpc';

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

function setup(songs: readonly number[] = [1, 2, 3]) {
  const rpc = new FakeRpc();
  const helper = new FakeHelper();
  helper.serve(rpc);
  if (songs.length > 0) helper.playlists.set('P', songs.map(songEntry));
  let next = 0;
  const service = new PlaylistService(new KodiApi(rpc), {
    recent: new RecentPlaylists(),
    requestId: () => `r${++next}`,
  });
  const connection: Pick<Connection, 'status' | 'mode'> = {
    status: 'connected',
    mode: 'websocket',
  };
  const editor = new PlaylistEditor('P', { service, connection });
  const stops = [service.start(), editor.start()];
  const emit = (data: HelperReply | HelperProgress) =>
    rpc.emit('Other.playlists', data, MUSICCONTROL_ADDON_ID);
  const helperCalls = () =>
    rpc.calls
      .filter((call) => call.method === 'Addons.ExecuteAddon')
      .map((call) => call.params?.['params'] as string[]);
  const reads = () => helperCalls().filter(([command]) => command === 'read').length;
  const lastRequest = () => helperCalls().at(-1)?.[1] ?? '';
  const progress = (request: string, rest: Partial<HelperProgress>) =>
    emit({ request, ok: true, partial: true, changed: [], ...rest });
  const finish = (request: string, entries: HelperEntry[]) =>
    emit({ request, ok: true, changed: [], entries });
  return {
    rpc,
    helper,
    editor,
    connection,
    emit,
    reads,
    lastRequest,
    progress,
    finish,
    stop: () => stops.forEach((stop) => stop()),
  };
}

const titles = (editor: PlaylistEditor) =>
  editor.entries.map((entry) => (entry.kind === 'track' ? entry.track.title : entry.label));

const files = (...songs: number[]) => songs.map((song) => `/m/${song}.mp3`);

afterEach(() => {
  vi.restoreAllMocks();
});

describe('PlaylistEditor status', () => {
  it('is loading until the first read arrives, then ready', async () => {
    const { editor } = setup();
    expect(editor.status).toBe('loading');
    expect(editor.entries).toEqual([]);
    await editor.reload();
    expect(editor.status).toBe('ready');
    expect(titles(editor)).toEqual(['T1', 'T2', 'T3']);
    expect(editor.complete).toBe(true);
    expect(editor.tracks.map((track) => track.title)).toEqual(['T1', 'T2', 'T3']);
    expect(editor.totalDuration).toBe(180);
  });

  it('is gone when the playlist is not found', async () => {
    const { editor } = setup([]);
    await editor.reload();
    expect(editor.status).toBe('gone');
  });

  it('is failed on any other read error', async () => {
    const { editor, helper } = setup();
    helper.failure = { command: 'read', error: 'failed' };
    await editor.reload();
    expect(editor.status).toBe('failed');
  });

  it('is unsupported in HTTP mode and reads nothing', async () => {
    const { editor, connection, rpc } = setup();
    connection.mode = 'http';
    await editor.reload();
    expect(editor.status).toBe('unsupported');
    expect(rpc.calls).toEqual([]);
  });

  it('reads nothing while the connection is down', async () => {
    const { editor, connection, rpc } = setup();
    connection.status = 'reconnecting';
    await editor.reload();
    expect(editor.status).toBe('loading');
    expect(rpc.calls).toEqual([]);
  });
});

describe('PlaylistEditor triggers', () => {
  it('reloads on a broadcast that names the playlist, and on no other', async () => {
    const { editor, emit, reads } = setup();
    await editor.reload();
    expect(reads()).toBe(1);
    emit({ request: 'x1', ok: true, changed: ['Other'] });
    await tick();
    expect(reads()).toBe(1);
    emit({ request: 'x2', ok: true, changed: ['Other', 'P'] });
    await tick();
    expect(reads()).toBe(2);
  });

  it('stops reacting to broadcasts when the subscription ends', async () => {
    const { editor, emit, reads, stop } = setup();
    await editor.reload();
    stop();
    emit({ request: 'x1', ok: true, changed: ['P'] });
    await tick();
    expect(reads()).toBe(1);
  });

  it('coalesces reloads asked for during a read into one more read', async () => {
    const { editor, helper, reads } = setup();
    const hold = helper.hold('read');
    const first = editor.reload();
    await tick();
    const rest = [editor.reload(), editor.reload()];
    await tick();
    expect(reads()).toBe(1);
    hold.release();
    await Promise.all([first, ...rest]);
    expect(reads()).toBe(2);
    expect(titles(editor)).toEqual(['T1', 'T2', 'T3']);
  });
});

describe('PlaylistEditor edits', () => {
  it('shows a move and a removal at once, before Kodi has replied', async () => {
    const { editor, helper } = setup();
    await editor.reload();
    const moveHold = helper.hold('move');
    const move = editor.move(0, 2);
    expect(titles(editor)).toEqual(['T2', 'T3', 'T1']);
    const removeHold = helper.hold('remove');
    const remove = editor.remove(1);
    expect(titles(editor)).toEqual(['T2', 'T1']);
    moveHold.release();
    removeHold.release();
    expect(await move).toBeNull();
    expect(await remove).toBeNull();
    expect(titles(editor)).toEqual(['T2', 'T1']);
    expect(helper.playlists.get('P')?.map((entry) => entry.file)).toEqual(files(2, 1));
  });

  it('reports a failed edit, logs it, and shows what Kodi stored', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { editor, helper } = setup();
    await editor.reload();
    helper.failure = { command: 'remove', error: 'bad_position' };
    const failure = await editor.remove(0);
    expect(failure).toBe('failed');
    expect(log).toHaveBeenCalledExactlyOnceWith(
      'Playlist edit failed',
      expect.any(PlaylistHelperError),
    );
    helper.failure = null;
    await tick();
    expect(titles(editor)).toEqual(['T1', 'T2', 'T3']);
  });

  it('maps rename and delete failures', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { editor, helper } = setup();
    helper.playlists.set('Q', []);
    expect(await editor.rename('Q')).toBe('name_taken');
    helper.failure = { command: 'delete', error: 'not_found' };
    expect(await editor.delete()).toBe('gone');
  });

  it('makes a read wait for a rename that is saving', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { editor, helper, reads } = setup();
    await editor.reload();
    helper.playlists.set('Q', []);
    const hold = helper.hold('rename');
    const rename = editor.rename('Q');
    await tick();
    const reload = editor.reload();
    await tick();
    expect(reads()).toBe(1);
    hold.release();
    expect(await rename).toBe('name_taken');
    await reload;
    expect(reads()).toBe(2);
  });

  it.each([
    ['rename', (editor: PlaylistEditor) => editor.rename('Q')],
    ['delete', (editor: PlaylistEditor) => editor.delete()],
  ])('ignores broadcasts and reloads after a successful %s', async (_name, edit) => {
    const { editor, emit, reads } = setup();
    await editor.reload();
    expect(await edit(editor)).toBeNull();
    await tick();
    // The helper's reply names the old playlist, and a read of it would answer not_found.
    emit({ request: 'x1', ok: true, changed: ['P'] });
    await editor.reload();
    await tick();
    expect(reads()).toBe(1);
    expect(editor.status).toBe('ready');
  });
});

describe('PlaylistEditor while edits are saving', () => {
  it('never reverts the list when a reload comes in between', async () => {
    const { editor, helper, reads } = setup();
    await editor.reload();
    const first = helper.hold('move');
    const second = helper.hold('move');
    const moves = [editor.move(0, 1), editor.move(1, 2)];
    expect(titles(editor)).toEqual(['T2', 'T3', 'T1']);
    const reload = editor.reload();
    // Kodi has stored the first move only.
    first.release();
    await tick();
    expect(titles(editor)).toEqual(['T2', 'T3', 'T1']);
    expect(reads()).toBe(1);
    second.release();
    await Promise.all([...moves, reload]);
    expect(titles(editor)).toEqual(['T2', 'T3', 'T1']);
    expect(reads()).toBe(2);
  });

  it('shows what Kodi stored after a failed move, once nothing is pending', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { editor, helper, reads } = setup();
    await editor.reload();
    const first = helper.hold('move');
    const second = helper.hold('move');
    helper.failure = { command: 'move', error: 'failed' };
    const failing = editor.move(0, 1);
    await tick();
    helper.failure = null;
    const succeeding = editor.move(1, 2);
    first.release();
    expect(await failing).toBe('failed');
    expect(log).toHaveBeenCalledOnce();
    await tick();
    expect(titles(editor)).toEqual(['T2', 'T3', 'T1']);
    expect(reads()).toBe(1);
    // Only the second move (positions 1 and 2) reached Kodi.
    second.release();
    expect(await succeeding).toBeNull();
    await tick();
    expect(titles(editor)).toEqual(['T1', 'T3', 'T2']);
    expect(reads()).toBe(2);
  });

  it('drops a read that started before an edit, and reads again', async () => {
    const { editor, helper, reads } = setup();
    await editor.reload();
    const stale = helper.hold('read');
    const repeat = helper.hold('read');
    const reload = editor.reload();
    await tick();
    // Kodi stores the move after the read began, and answers the move first.
    expect(await editor.move(0, 1)).toBeNull();
    stale.release();
    await tick();
    expect(reads()).toBe(3);
    expect(titles(editor)).toEqual(['T2', 'T1', 'T3']);
    repeat.release();
    await reload;
    expect(titles(editor)).toEqual(['T2', 'T1', 'T3']);
  });

  it('drops a read whose reply arrives while an edit is still saving', async () => {
    const { editor, helper, reads } = setup();
    await editor.reload();
    const read = helper.hold('read');
    const move = helper.hold('move');
    const stale = editor.reload();
    await tick();
    const moving = editor.move(0, 1);
    await tick();
    read.release();
    await tick();
    expect(titles(editor)).toEqual(['T2', 'T1', 'T3']);
    expect(reads()).toBe(2);
    move.release();
    await Promise.all([stale, moving]);
    expect(reads()).toBe(3);
    expect(titles(editor)).toEqual(['T2', 'T1', 'T3']);
  });

  it('does not show progress from a read that overlapped an edit', async () => {
    const { editor, helper, rpc, lastRequest, progress } = setup();
    await editor.reload();
    helper.serve(rpc, { silent: true });
    void editor.reload();
    await tick();
    const read = lastRequest();
    void editor.move(0, 1);
    await tick();
    progress(read, { files: files(1, 2, 3) });
    expect(titles(editor)).toEqual(['T2', 'T1', 'T3']);
    expect(editor.complete).toBe(true);
  });
});

describe('PlaylistEditor while the playlist loads', () => {
  it('keeps complete false while entries are pending', async () => {
    const { editor, helper, rpc, lastRequest, progress, finish } = setup();
    helper.serve(rpc, { silent: true });
    const load = editor.reload();
    await tick();
    const read = lastRequest();
    progress(read, { files: files(1, 2) });
    expect(editor.status).toBe('ready');
    expect(editor.complete).toBe(false);
    progress(read, { offset: 0, entries: [songEntry(1)] });
    expect(editor.complete).toBe(false);
    finish(read, [songEntry(1), songEntry(2)]);
    await load;
    expect(editor.complete).toBe(true);
    expect(titles(editor)).toEqual(['T1', 'T2']);
  });

  it('fills known songs at once on a reload', async () => {
    const { editor, helper, rpc, lastRequest, progress } = setup();
    await editor.reload();
    helper.serve(rpc, { silent: true });
    void editor.reload();
    await tick();
    progress(lastRequest(), { files: files(3, 1, 2) });
    expect(titles(editor)).toEqual(['T3', 'T1', 'T2']);
    expect(editor.complete).toBe(true);
  });

  it('keeps every row filled when a reordered list reloads', async () => {
    const { editor, helper, rpc, lastRequest, progress } = setup();
    await editor.reload();
    await editor.move(0, 1);
    expect(titles(editor)).toEqual(['T2', 'T1', 'T3']);
    helper.serve(rpc, { silent: true });
    void editor.reload();
    await tick();
    progress(lastRequest(), { files: files(2, 1, 3) });
    expect(titles(editor)).toEqual(['T2', 'T1', 'T3']);
    expect(editor.complete).toBe(true);
  });

  it('ends in failed when a read errors after progress', async () => {
    const { editor, helper, rpc, lastRequest, progress, emit } = setup();
    helper.serve(rpc, { silent: true });
    const load = editor.reload();
    await tick();
    const read = lastRequest();
    progress(read, { files: files(1, 2) });
    expect(editor.status).toBe('ready');
    emit({ request: read, ok: false, error: 'failed' });
    await load;
    expect(editor.status).toBe('failed');
  });
});
