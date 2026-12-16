import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { KodiApi } from '../../../src/lib/kodi/api/api';
import {
  MUSICCONTROL_ADDON_ID,
  MUSIC_PLAYLIST_DIR,
  type HelperEntry,
  type HelperErrorCode,
  type HelperProgress,
  type HelperReply,
  type KodiSong,
} from '../../../src/lib/kodi/api/types';
import { JsonRpcClient } from '../../../src/lib/kodi/rpc/client';
import { kodiAlbumId, kodiTrackId } from '../../../src/lib/library/ids';
import type { Track } from '../../../src/lib/library/types';
import {
  PlaylistHelperError,
  PlaylistTimeoutError,
  PlaylistTooLargeError,
} from '../../../src/lib/playlists/errors';
import { toDetail } from '../../../src/lib/playlists/mappers';
import type { PlaylistDetail } from '../../../src/lib/playlists/types';
import { MAX_REQUEST_BYTES, PlaylistService } from '../../../src/lib/playlists/playlist-service';
import { RecentPlaylists } from '../../../src/lib/playlists/recent-playlists.svelte';
import { FakeRpc } from '../../helpers/fake-rpc';
import { FakeTransport } from '../../helpers/fake-transport';

function song(songid: number): KodiSong {
  return {
    songid,
    label: `T${songid}`,
    title: `T${songid}`,
    displayartist: 'X',
    albumid: 1,
    album: 'A',
    track: songid,
    disc: 1,
    duration: 60,
    thumbnail: '',
  };
}

function track(songid: number): Track {
  return {
    id: kodiTrackId(songid),
    title: `T${songid}`,
    displayArtist: 'X',
    albumId: kodiAlbumId(1),
    albumTitle: 'A',
    disc: 1,
    trackNumber: songid,
    duration: 60,
  };
}

function songEntry(songid: number): HelperEntry {
  return { file: `/m/${songid}.mp3`, song: song(songid) };
}

function byFile(tracks: readonly Track[] = []): Map<string, Track> {
  return new Map(tracks.map((t) => [`/m/${t.trackNumber}.mp3`, t]));
}

type Failure = { command: string; error: HelperErrorCode };

/** In-memory stand-in for addon/playlists.py. */
class FakeHelper {
  readonly playlists = new Map<string, HelperEntry[]>();
  failure: Failure | null = null;

  reply(params: readonly string[]): HelperReply {
    const [command = '', request = '', ...encoded] = params;
    const args = encoded.map(decodeURIComponent);
    if (this.failure?.command === command) return { request, ok: false, error: this.failure.error };
    const ok = (changed: string[], entries?: HelperEntry[]): HelperReply =>
      entries ? { request, ok: true, changed, entries } : { request, ok: true, changed };
    const fail = (error: HelperErrorCode): HelperReply => ({ request, ok: false, error });
    const [name = '', ...rest] = args;
    switch (command) {
      case 'read': {
        const entries = this.playlists.get(name);
        return entries ? ok([], entries) : fail('not_found');
      }
      case 'paths': {
        const entries = this.playlists.get(name);
        if (!entries) return fail('not_found');
        return { request, ok: true, changed: [], files: entries.map((entry) => entry.file) };
      }
      case 'look_up':
        return ok(
          [],
          args.map((file) => this.#lookUp(file)),
        );
      case 'create':
        if (this.playlists.has(name)) return fail('exists');
        return this.#save(name, rest, ok);
      case 'save':
        return this.#save(name, rest, ok);
      case 'rename': {
        const [to = ''] = rest;
        const entries = this.playlists.get(name);
        if (!entries) return fail('not_found');
        if (this.playlists.has(to)) return fail('exists');
        this.playlists.delete(name);
        this.playlists.set(to, entries);
        return ok([name, to]);
      }
      case 'delete':
        this.playlists.delete(name);
        return ok([name]);
      case 'remove':
      case 'move': {
        const entries = this.playlists.get(name);
        if (!entries) return fail('not_found');
        const positions = rest.map(Number);
        if (positions.some((position) => position >= entries.length)) return fail('bad_position');
        const [from = 0, to = from] = positions;
        const [entry] = entries.splice(from, 1);
        if (command === 'move' && entry) entries.splice(to, 0, entry);
        return ok([name]);
      }
      default:
        return fail('failed');
    }
  }

  /** Finds the file in any playlist, as Files.GetFileDetails finds it in the library. */
  #lookUp(file: string): HelperEntry {
    for (const entries of this.playlists.values()) {
      const found = entries.find((entry) => entry.file === file);
      if (found) return found;
    }
    return { file, song: null };
  }

  #save(
    name: string,
    entries: readonly string[],
    ok: (changed: string[]) => HelperReply,
  ): HelperReply {
    const written = entries.map((entry): HelperEntry => {
      if (entry.startsWith('song:')) return songEntry(Number(entry.slice('song:'.length)));
      return { file: entry.slice('file:'.length), song: null };
    });
    this.playlists.set(name, written);
    return ok([name]);
  }
}

/**
 * What addon/playlists.py sends before its reply: `read` sends the paths, then batches of 25;
 * `look_up` sends only the batches.
 */
function progressOf(command: string, reply: HelperReply): HelperProgress[] {
  if (!reply.ok || !reply.entries || !['read', 'look_up'].includes(command)) return [];
  const { request, entries } = reply;
  const progress: Omit<HelperProgress, 'files' | 'offset' | 'entries'> = {
    request,
    ok: true,
    partial: true,
    changed: [],
  };
  const batches: HelperProgress[] = [];
  for (let offset = 0; offset < entries.length; offset += 25) {
    batches.push({ ...progress, offset, entries: entries.slice(offset, offset + 25) });
  }
  if (command === 'look_up') return batches;
  return [{ ...progress, files: entries.map((entry) => entry.file) }, ...batches];
}

type SetupOptions = {
  silent?: boolean;
  timeoutMs?: number;
  progress?: boolean;
  /** The songs a library mirror knows; without it the service reads with lookups. */
  mirror?: Track[];
};

function setup(options: SetupOptions = {}) {
  const rpc = new FakeRpc();
  const helper = new FakeHelper();
  const emitReply = (data: HelperReply | HelperProgress, sender = MUSICCONTROL_ADDON_ID) =>
    rpc.emit('Other.playlists', data, sender);
  rpc.respond('Addons.ExecuteAddon', (params: Record<string, unknown> | undefined) => {
    const args = params?.['params'] as string[];
    if (!options.silent) {
      const reply = helper.reply(args);
      const progress = options.progress ? progressOf(args[0] ?? '', reply) : [];
      queueMicrotask(() => [...progress, reply].forEach((message) => emitReply(message)));
    }
    return 'OK';
  });
  rpc.respond('Files.GetDirectory', () => ({
    files: [...helper.playlists.keys()].map((name) => ({
      file: `${MUSIC_PLAYLIST_DIR}${name}.m3u`,
      filetype: 'directory',
      label: `${name}.m3u`,
    })),
  }));
  let next = 0;
  const recent = new RecentPlaylists();
  const service = new PlaylistService(new KodiApi(rpc), {
    recent,
    requestId: () => `r${++next}`,
    ...(options.mirror === undefined ? {} : { tracksByFile: async () => byFile(options.mirror) }),
    ...(options.timeoutMs === undefined ? {} : { timeoutMs: options.timeoutMs }),
  });
  return { rpc, helper, recent, service, emitReply };
}

const helperCalls = (rpc: FakeRpc) =>
  rpc.calls
    .filter((call) => call.method === 'Addons.ExecuteAddon')
    .map((call) => call.params?.['params'] as string[]);

const commands = (rpc: FakeRpc) => helperCalls(rpc).map(([command]) => command);

const songIds = (entries: readonly HelperEntry[] | undefined) =>
  entries?.map((entry) => entry.song?.songid ?? entry.file);

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

afterEach(() => {
  vi.useRealTimers();
});

describe('PlaylistService reading', () => {
  it('list returns sorted names', async () => {
    const { helper, service } = setup();
    helper.playlists.set('B', []);
    helper.playlists.set('a', []);
    expect(await service.list()).toEqual(['a', 'B']);
  });

  it('get maps the read reply', async () => {
    const { rpc, helper, service } = setup();
    helper.playlists.set('P', [songEntry(1), songEntry(2)]);
    expect(await service.get('P')).toEqual(toDetail('P', [songEntry(1), songEntry(2)]));
    expect(rpc.calls).toEqual([
      {
        method: 'Addons.ExecuteAddon',
        params: { addonid: MUSICCONTROL_ADDON_ID, params: ['read', 'r1', 'P'] },
      },
    ]);
  });

  it('resolves with the final read reply after progress', async () => {
    const { service, emitReply } = setup({ silent: true });
    const read = service.get('P');
    await tick();
    const entry = songEntry(1);
    emitReply({ request: 'r1', ok: true, partial: true, changed: [], files: [entry.file] });
    emitReply({ request: 'r1', ok: true, changed: [], entries: [entry] });
    expect((await read).entries).toEqual(toDetail('P', [entry]).entries);
  });

  it('reports progress as snapshots with pending entries', async () => {
    const { helper, service } = setup({ progress: true });
    const entries = Array.from({ length: 26 }, (_, i) => songEntry(i + 1));
    helper.playlists.set('P', entries);
    const snapshots: PlaylistDetail[] = [];
    const detail = await service.get('P', (snapshot) => snapshots.push(snapshot));
    const kinds = (snapshot: PlaylistDetail | undefined) => snapshot?.entries.map((e) => e.kind);
    expect(snapshots).toHaveLength(3);
    expect(kinds(snapshots[0])).toEqual(Array(26).fill('pending'));
    expect(kinds(snapshots[1])).toEqual([...Array(25).fill('track'), 'pending']);
    expect(kinds(snapshots[2])).toEqual(Array(26).fill('track'));
    expect(detail).toEqual(toDetail('P', entries));
  });

  it('restarts the timeout on each progress message', async () => {
    vi.useFakeTimers();
    const { service, emitReply } = setup({ silent: true, timeoutMs: 100 });
    const entry = songEntry(1);
    const read = service.get('P');
    await vi.advanceTimersByTimeAsync(80);
    emitReply({ request: 'r1', ok: true, partial: true, changed: [], files: [entry.file] });
    await vi.advanceTimersByTimeAsync(80);
    emitReply({ request: 'r1', ok: true, changed: [], entries: [entry] });
    await expect(read).resolves.toEqual(toDetail('P', [entry]));
  });

  it('ignores progress for another request', async () => {
    vi.useFakeTimers();
    const { service, emitReply } = setup({ silent: true, timeoutMs: 100 });
    const onProgress = vi.fn();
    const read = service.get('P', onProgress).catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(80);
    emitReply({ request: 'r9', ok: true, partial: true, changed: [], files: ['/m/1.mp3'] });
    await vi.advanceTimersByTimeAsync(30);
    expect(await read).toBeInstanceOf(PlaylistTimeoutError);
    expect(onProgress).not.toHaveBeenCalled();
  });

  it('reports no snapshot before the paths arrive', async () => {
    const { service, emitReply } = setup({ silent: true });
    const entry = songEntry(1);
    const onProgress = vi.fn();
    const read = service.get('P', onProgress);
    await tick();
    emitReply({ request: 'r1', ok: true, partial: true, changed: [], offset: 0, entries: [entry] });
    expect(onProgress).not.toHaveBeenCalled();
    emitReply({ request: 'r1', ok: true, changed: [], entries: [entry] });
    await expect(read).resolves.toEqual(toDetail('P', [entry]));
  });

  it('resolves without progress', async () => {
    const { helper, service } = setup();
    helper.playlists.set('P', [songEntry(1)]);
    const onProgress = vi.fn();
    expect(await service.get('P', onProgress)).toEqual(toDetail('P', [songEntry(1)]));
    expect(onProgress).not.toHaveBeenCalled();
  });

  it('add ignores progress', async () => {
    const { helper, service } = setup({ progress: true });
    helper.playlists.set('P', [songEntry(1)]);
    expect(await service.add('P', [track(2)])).toBe(1);
    expect(songIds(helper.playlists.get('P'))).toEqual([1, 2]);
  });

  it('progress never reaches change listeners', async () => {
    const { helper, service } = setup({ progress: true });
    helper.playlists.set('P', [songEntry(1)]);
    const listener = vi.fn();
    service.start();
    service.onChange(listener);
    await service.get('P');
    expect(listener).not.toHaveBeenCalled();
  });

  it('get of a missing playlist rejects with not_found', async () => {
    const { service } = setup();
    const error = await service.get('P').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(PlaylistHelperError);
    expect((error as PlaylistHelperError).code).toBe('not_found');
  });
});

describe('PlaylistService with a library mirror', () => {
  it('reads only the paths when the mirror knows every song', async () => {
    const { rpc, helper, service } = setup({ mirror: [track(1), track(2)] });
    helper.playlists.set('P', [songEntry(2), songEntry(1)]);
    const onProgress = vi.fn();
    expect(await service.get('P', onProgress)).toEqual(toDetail('P', [songEntry(2), songEntry(1)]));
    expect(helperCalls(rpc)).toEqual([['paths', 'r1', 'P']]);
    expect(onProgress).not.toHaveBeenCalled();
  });

  it('looks up only the files the mirror lacks', async () => {
    const { rpc, helper, service } = setup({ mirror: [track(1)] });
    const entries = [songEntry(1), songEntry(2), { file: '/x/weg.mp3', song: null }];
    helper.playlists.set('P', entries);
    const snapshots: PlaylistDetail[] = [];
    expect(await service.get('P', (snapshot) => snapshots.push(snapshot))).toEqual(
      toDetail('P', entries),
    );
    expect(helperCalls(rpc)).toEqual([
      ['paths', 'r1', 'P'],
      ['look_up', 'r2', '/m/2.mp3', '/x/weg.mp3'],
    ]);
    expect(snapshots.map((snapshot) => snapshot.entries.map((e) => e.kind))).toEqual([
      ['track', 'pending', 'pending'],
    ]);
  });

  it('fills looked-up batches as they arrive', async () => {
    const { helper, service } = setup({ mirror: [track(1)], progress: true });
    const entries = Array.from({ length: 27 }, (_, i) => songEntry(i + 1));
    helper.playlists.set('P', entries);
    const snapshots: PlaylistDetail[] = [];
    const detail = await service.get('P', (snapshot) => snapshots.push(snapshot));
    const pending = (snapshot: PlaylistDetail) =>
      snapshot.entries.filter((e) => e.kind === 'pending').length;
    expect(snapshots.map(pending)).toEqual([26, 1, 0]);
    expect(detail).toEqual(toDetail('P', entries));
  });

  it('splits lookups into requests within the size limit', async () => {
    const { rpc, helper, service } = setup({ mirror: [] });
    const files = Array.from({ length: 800 }, (_, i) => `/x/${'ü'.repeat(30)}/${i}.mp3`);
    helper.playlists.set(
      'P',
      files.map((file) => ({ file, song: null })),
    );
    const detail = await service.get('P');
    expect(detail.entries.map((entry) => entry.kind)).toEqual(Array(800).fill('missing'));
    const lookUps = helperCalls(rpc).filter(([command]) => command === 'look_up');
    expect(lookUps.length).toBeGreaterThan(1);
    for (const params of lookUps) {
      expect(new TextEncoder().encode(JSON.stringify(params)).length).toBeLessThanOrEqual(
        MAX_REQUEST_BYTES,
      );
    }
    expect(lookUps.flatMap((params) => params.slice(2).map(decodeURIComponent))).toEqual(files);
  });

  it('reads with lookups while the library answers live', async () => {
    const { rpc, helper } = setup();
    helper.playlists.set('P', [songEntry(1)]);
    const service = new PlaylistService(new KodiApi(rpc), {
      recent: new RecentPlaylists(),
      tracksByFile: async () => null,
    });
    expect(await service.get('P')).toEqual(toDetail('P', [songEntry(1)]));
    expect(commands(rpc)).toEqual(['read']);
  });

  it('add reads only the paths', async () => {
    const { rpc, helper, service } = setup({ mirror: [track(1)] });
    helper.playlists.set('P', [songEntry(1), { file: '/x/weg.mp3', song: null }]);
    expect(await service.add('P', [track(1), track(2)])).toBe(1);
    expect(helperCalls(rpc)).toEqual([
      ['paths', 'r1', 'P'],
      ['look_up', 'r2', '/x/weg.mp3'],
      ['save', 'r3', 'P', 'song:1', 'file:/x/weg.mp3', 'song:2'],
    ]);
  });
});

describe('PlaylistService arguments', () => {
  it('percent-encodes arguments so Kodi cannot split them at commas', async () => {
    const { rpc, helper, service } = setup();
    helper.playlists.set('Rock, Pop 100%', [{ file: '/x/A, B.mp3', song: null }]);
    expect(await service.add('Rock, Pop 100%', [track(2)])).toBe(1);
    expect(helperCalls(rpc)).toEqual([
      ['read', 'r1', 'Rock%2C%20Pop%20100%25'],
      ['save', 'r2', 'Rock%2C%20Pop%20100%25', 'file:/x/A%2C%20B.mp3', 'song:2'],
    ]);
    expect(helper.playlists.get('Rock, Pop 100%')).toEqual([
      { file: '/x/A, B.mp3', song: null },
      songEntry(2),
    ]);
  });
});

describe('PlaylistService.add', () => {
  it('add appends new songs and skips present ones', async () => {
    const { rpc, helper, recent, service } = setup();
    helper.playlists.set('P', [songEntry(1)]);
    expect(await service.add('P', [track(1), track(2), track(2)])).toBe(1);
    expect(helperCalls(rpc)).toEqual([
      ['read', 'r1', 'P'],
      ['save', 'r2', 'P', 'song:1', 'song:2'],
    ]);
    expect(recent.names).toEqual(['P']);
  });

  it('add with nothing new sends no save and touches nothing', async () => {
    const { rpc, helper, recent, service } = setup();
    helper.playlists.set('P', [songEntry(1)]);
    expect(await service.add('P', [track(1)])).toBe(0);
    expect(commands(rpc)).toEqual(['read']);
    expect(recent.names).toEqual([]);
  });

  it('serializes concurrent adds', async () => {
    const { helper, service } = setup();
    helper.playlists.set('P', [songEntry(1)]);
    await Promise.all([service.add('P', [track(2)]), service.add('P', [track(3)])]);
    expect(songIds(helper.playlists.get('P'))).toEqual([1, 2, 3]);
  });

  it('add to a missing playlist', async () => {
    const { rpc, service } = setup();
    const error = await service.add('P', [track(1)]).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(PlaylistHelperError);
    expect((error as PlaylistHelperError).code).toBe('not_found');
    expect(commands(rpc)).toEqual(['read']);
  });

  it('keeps entries that are not in the library', async () => {
    const { rpc, helper, service } = setup();
    helper.playlists.set('P', [songEntry(1), { file: '/x/weg.mp3', song: null }]);
    await service.add('P', [track(2)]);
    expect(helperCalls(rpc)[1]).toEqual(['save', 'r2', 'P', 'song:1', 'file:/x/weg.mp3', 'song:2']);
  });
});

describe('PlaylistService edits', () => {
  it('remove leaves the edit to the helper', async () => {
    const { rpc, helper, recent, service } = setup();
    helper.playlists.set('P', [songEntry(1), songEntry(2), songEntry(1)]);
    await service.remove('P', 2);
    expect(helperCalls(rpc)).toEqual([['remove', 'r1', 'P', '2']]);
    expect(songIds(helper.playlists.get('P'))).toEqual([1, 2]);
    expect(recent.names).toEqual(['P']);
  });

  it('move leaves the edit to the helper', async () => {
    const { rpc, helper, recent, service } = setup();
    helper.playlists.set('P', [songEntry(1), songEntry(2), songEntry(3)]);
    await service.move('P', 0, 2);
    expect(helperCalls(rpc)).toEqual([['move', 'r1', 'P', '0', '2']]);
    expect(songIds(helper.playlists.get('P'))).toEqual([2, 3, 1]);
    expect(recent.names).toEqual(['P']);
  });

  it('rejects positions the helper no longer finds', async () => {
    const { helper, recent, service } = setup();
    helper.playlists.set('P', [songEntry(1), songEntry(2)]);
    for (const edit of [() => service.remove('P', 2), () => service.move('P', 0, 5)]) {
      const error = await edit().catch((e: unknown) => e);
      expect(error).toBeInstanceOf(PlaylistHelperError);
      expect((error as PlaylistHelperError).code).toBe('bad_position');
    }
    expect(songIds(helper.playlists.get('P'))).toEqual([1, 2]);
    expect(recent.names).toEqual([]);
  });

  it('create sends create and touches recent', async () => {
    const { rpc, helper, recent, service } = setup();
    await service.create('P', [track(1), track(2)]);
    expect(helperCalls(rpc)).toEqual([['create', 'r1', 'P', 'song:1', 'song:2']]);
    expect(songIds(helper.playlists.get('P'))).toEqual([1, 2]);
    expect(recent.names).toEqual(['P']);
  });

  it('rename and delete update recent', async () => {
    const { rpc, recent, service } = setup();
    await service.create('P', [track(1)]);
    await service.rename('P', 'Q');
    expect(recent.names).toEqual(['Q']);
    await service.delete('Q');
    expect(recent.names).toEqual([]);
    expect(helperCalls(rpc).slice(1)).toEqual([
      ['rename', 'r2', 'P', 'Q'],
      ['delete', 'r3', 'Q'],
    ]);
  });

  it('failed edits leave recent alone', async () => {
    const { helper, recent, service } = setup();
    helper.playlists.set('P', [songEntry(1)]);
    helper.failure = { command: 'save', error: 'failed' };
    const error = await service.add('P', [track(2)]).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(PlaylistHelperError);
    expect((error as PlaylistHelperError).code).toBe('failed');
    expect(recent.names).toEqual([]);
  });
});

describe('PlaylistService replies', () => {
  it('ignores replies with other request ids', async () => {
    const { service, emitReply } = setup({ silent: true });
    service.start();
    const listener = vi.fn();
    service.onChange(listener);
    let settled = false;
    const detail = service.get('P').finally(() => (settled = true));
    await tick();
    emitReply({ request: 'other', ok: true, changed: ['X'] });
    await tick();
    expect(settled).toBe(false);
    expect(listener).toHaveBeenCalledExactlyOnceWith(['X']);
    emitReply({ request: 'r1', ok: true, changed: [], entries: [songEntry(1)] });
    expect(await detail).toEqual(toDetail('P', [songEntry(1)]));
    expect(listener).toHaveBeenCalledOnce();
  });

  it('ignores replies from other senders', async () => {
    const { service, emitReply } = setup({ silent: true });
    service.start();
    const listener = vi.fn();
    service.onChange(listener);
    let settled = false;
    const detail = service.get('P').finally(() => (settled = true));
    await tick();
    emitReply({ request: 'r1', ok: true, changed: ['X'], entries: [] }, 'someone.else');
    await tick();
    expect(settled).toBe(false);
    expect(listener).not.toHaveBeenCalled();
    emitReply({ request: 'r1', ok: true, changed: [], entries: [songEntry(1)] });
    expect(await detail).toEqual(toDetail('P', [songEntry(1)]));
  });

  it('calls onChange listeners once for its own edits', async () => {
    const { helper, service } = setup();
    service.start();
    const listener = vi.fn();
    service.onChange(listener);
    helper.playlists.set('P', [songEntry(1)]);
    await service.add('P', [track(2)]);
    expect(listener).toHaveBeenCalledExactlyOnceWith(['P']);
  });

  it('rejects after the timeout', async () => {
    vi.useFakeTimers();
    const { service } = setup({ silent: true });
    const detail = service.get('P');
    const rejected = expect(detail).rejects.toBeInstanceOf(PlaylistTimeoutError);
    await vi.advanceTimersByTimeAsync(10_000);
    await rejected;
  });

  it('rejects and unsubscribes when sending fails', async () => {
    const { rpc, service } = setup();
    const disconnected = new Error('WebSocket closed');
    let subscribed = -1;
    rpc.respond('Addons.ExecuteAddon', () => {
      subscribed = rpc.handlerCount('Other.playlists');
      throw disconnected;
    });
    await expect(service.get('P')).rejects.toBe(disconnected);
    expect(subscribed).toBe(1);
    expect(rpc.handlerCount('Other.playlists')).toBe(0);
  });

  it('refuses oversized requests before sending', async () => {
    const { rpc, helper, service } = setup();
    helper.playlists.set('P', [songEntry(1)]);
    const tracks = Array.from({ length: 10_000 }, (_, i) => track(i + 2));
    await expect(service.add('P', tracks)).rejects.toBeInstanceOf(PlaylistTooLargeError);
    expect(commands(rpc)).toEqual(['read']);
  });

  it('stop unsubscribes', async () => {
    const { service, emitReply } = setup();
    const stop = service.start();
    const listener = vi.fn();
    service.onChange(listener);
    stop();
    emitReply({ request: 'other', ok: true, changed: ['X'] });
    await tick();
    expect(listener).not.toHaveBeenCalled();
  });
});

describe('PlaylistService over the JSON-RPC client', () => {
  it('get resolves from a raw Other.playlists frame', async () => {
    const transport = new FakeTransport();
    const client = new JsonRpcClient();
    client.attach(transport);
    const requests: string[] = [];
    transport.autoRespond = (message) => {
      if (message.method !== 'Addons.ExecuteAddon') return undefined;
      const [, request = ''] = (message.params as { params: string[] }).params;
      requests.push(request);
      const data = { request, ok: true, changed: [], entries: [songEntry(1)] };
      const frame = {
        jsonrpc: '2.0',
        method: 'Other.playlists',
        params: { sender: 'webinterface.musiccontrol', data },
      };
      queueMicrotask(() => transport.raw(JSON.stringify(frame)));
      return 'OK';
    };
    const service = new PlaylistService(new KodiApi(client), { recent: new RecentPlaylists() });
    expect(await service.get('P')).toEqual(toDetail('P', [songEntry(1)]));
    expect(requests).toEqual([expect.stringMatching(/^[0-9a-f]{16}$/)]);
  });
});
