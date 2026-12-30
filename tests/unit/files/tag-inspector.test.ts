import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  TAG_MAX_REQUEST_BYTES,
  TagInspector,
  type TagReport,
} from '../../../src/lib/files/tag-inspector.svelte';
import { KodiApi } from '../../../src/lib/kodi/api/api';
import {
  MUSICCONTROL_ADDON_ID,
  type TagProgress,
  type TagReply,
} from '../../../src/lib/kodi/api/types';
import { JsonRpcClient } from '../../../src/lib/kodi/rpc/client';
import { FakeRpc } from '../../helpers/fake-rpc';
import { FakeTransport } from '../../helpers/fake-transport';

type SetupOptions = {
  status?: string;
  mode?: string | null;
  timeoutMs?: number;
};

function makeReport(file: string, overrides: Partial<TagReport> = {}): TagReport {
  return {
    file,
    status: 'ok',
    container: 'mp3',
    tagFormats: ['ID3v2.4'],
    tags: {
      title: null,
      artist: 'Artist',
      albumArtist: null,
      album: 'Album',
      track: '1',
      disc: null,
      year: '2024',
      genre: null,
    },
    presentKeys: ['TPE1', 'TALB'],
    issues: ['missing_title'],
    truncated: false,
    hasArtwork: false,
    ...overrides,
  };
}

function setup(options: SetupOptions = {}) {
  const rpc = new FakeRpc();
  rpc.respond('Addons.ExecuteAddon', 'OK');
  const emitReply = (data: TagReply | TagProgress, sender = MUSICCONTROL_ADDON_ID) =>
    rpc.emit('Other.tags', data, sender);
  const connection = {
    status: options.status ?? 'connected',
    mode: options.mode === undefined ? 'websocket' : options.mode,
  };
  let next = 0;
  const inspector = new TagInspector(new KodiApi(rpc), {
    connection,
    requestId: () => `t${++next}`,
    ...(options.timeoutMs === undefined ? {} : { timeoutMs: options.timeoutMs }),
  });
  return { rpc, connection, inspector, emitReply };
}

const executeCalls = (rpc: FakeRpc) =>
  rpc.calls.filter((call) => call.method === 'Addons.ExecuteAddon');

const executeParams = (rpc: FakeRpc) =>
  executeCalls(rpc).map((call) => call.params?.['params'] as string[]);

const utf8Bytes = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).length;

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

afterEach(() => {
  vi.useRealTimers();
});

describe('TagInspector', () => {
  it('streams progress batches into reactive reports before final reply', async () => {
    const { inspector, emitReply } = setup();
    const f1 = 'http://host/track1.mp3';
    const f2 = 'http://host/track2.mp3';
    const r1 = makeReport(f1);
    const r2 = makeReport(f2, { issues: ['missing_artist'] });

    const done = inspector.inspect([f1, f2]);
    await tick();

    expect(inspector.isInspecting(f1)).toBe(true);
    expect(inspector.isInspecting(f2)).toBe(true);
    expect(inspector.inspectingCount).toBe(2);

    emitReply({ request: 't1', ok: true, partial: true, offset: 0, results: [r1] });

    expect(inspector.reportFor(f1)).toEqual(r1);
    expect(inspector.isInspecting(f1)).toBe(false);
    expect(inspector.reportFor(f2)).toBeUndefined();
    expect(inspector.isInspecting(f2)).toBe(true);
    expect(inspector.inspectingCount).toBe(1);

    emitReply({ request: 't1', ok: true, results: [r1, r2] });
    await done;

    expect(inspector.reportFor(f1)).toEqual(r1);
    expect(inspector.reportFor(f2)).toEqual(r2);
    expect(inspector.isInspecting(f1)).toBe(false);
    expect(inspector.isInspecting(f2)).toBe(false);
    expect(inspector.inspectingCount).toBe(0);
  });

  it('chunks requests to stay within TAG_MAX_REQUEST_BYTES', async () => {
    const { rpc, inspector, emitReply } = setup();
    const files = Array.from(
      { length: 150 },
      (_, i) => `http://server.example/library/artist_${i}/${'x'.repeat(580)}_${i}.mp3`,
    );
    expect(utf8Bytes(files)).toBeGreaterThan(80_000);

    rpc.respond('Addons.ExecuteAddon', (params: Record<string, unknown>) => {
      const [, request = '', ...encoded] = params['params'] as string[];
      const decoded = encoded.map((item) => decodeURIComponent(item));
      queueMicrotask(() => {
        emitReply({
          request,
          ok: true,
          results: decoded.map((file) => makeReport(file)),
        });
      });
      return 'OK';
    });

    await inspector.inspect(files);

    const calls = executeCalls(rpc);
    expect(calls.length).toBeGreaterThan(1);

    const seen: string[] = [];
    for (const call of calls) {
      expect(utf8Bytes(call.params)).toBeLessThanOrEqual(TAG_MAX_REQUEST_BYTES);
      expect(call.params).toBeDefined();
      const [command, , ...encoded] = call.params!['params'] as string[];
      expect(command).toBe('inspect_tags');
      for (const item of encoded) {
        seen.push(decodeURIComponent(item));
      }
    }

    expect(seen).toEqual(files);
    for (const file of files) {
      expect(inspector.reportFor(file)?.file).toBe(file);
    }
    expect(inspector.inspectingCount).toBe(0);
  });

  it('encodes commas and percent signs once for ExecuteAddon', async () => {
    const { rpc, inspector, emitReply } = setup();
    const file = 'http://host/a,b%20c.mp3';

    const done = inspector.inspect([file]);
    await tick();

    expect(executeParams(rpc)).toEqual([['inspect_tags', 't1', 'http://host/a%2Cb%2520c.mp3']]);

    emitReply({ request: 't1', ok: true, results: [makeReport(file)] });
    await done;
  });

  it('caches completed reports unless force is true', async () => {
    const { rpc, inspector, emitReply } = setup();
    const f1 = 'http://host/cached.mp3';

    const first = inspector.inspect([f1]);
    await tick();
    emitReply({ request: 't1', ok: true, results: [makeReport(f1)] });
    await first;
    expect(executeCalls(rpc)).toHaveLength(1);

    await inspector.inspect([f1]);
    expect(executeCalls(rpc)).toHaveLength(1);

    const updated = makeReport(f1, { issues: [] });
    const forced = inspector.inspect([f1], { force: true });
    await tick();
    expect(executeCalls(rpc)).toHaveLength(2);
    emitReply({ request: 't2', ok: true, results: [updated] });
    await forced;

    expect(inspector.reportFor(f1)).toEqual(updated);
  });

  it('no-ops when not connected over websocket', async () => {
    const http = setup({ status: 'connected', mode: 'http' });
    expect(http.inspector.available).toBe(false);
    await http.inspector.inspect(['http://host/a.mp3']);
    expect(http.rpc.calls).toEqual([]);

    const offline = setup({ status: 'offline', mode: 'websocket' });
    expect(offline.inspector.available).toBe(false);
    await offline.inspector.inspect(['http://host/a.mp3']);
    expect(offline.rpc.calls).toEqual([]);

    const nullMode = setup({ status: 'connected', mode: null });
    expect(nullMode.inspector.available).toBe(false);
    await nullMode.inspector.inspect(['http://host/a.mp3']);
    expect(nullMode.rpc.calls).toEqual([]);
  });

  it('ignores replies after clear and replies for other requests or senders', async () => {
    const { rpc, inspector, emitReply } = setup();
    const f1 = 'http://host/stale.mp3';
    const report = makeReport(f1);

    const first = inspector.inspect([f1]);
    await tick();

    emitReply({ request: 't1', ok: true, results: [report] }, 'someone.else');
    emitReply({ request: 'other', ok: true, results: [report] });
    expect(inspector.reportFor(f1)).toBeUndefined();
    expect(inspector.isInspecting(f1)).toBe(true);

    inspector.clear();
    expect(inspector.reportFor(f1)).toBeUndefined();
    expect(inspector.isInspecting(f1)).toBe(false);
    expect(inspector.inspectingCount).toBe(0);

    // Start a newer request for the same file before the stale reply arrives.
    const second = inspector.inspect([f1]);
    await tick();
    expect(inspector.isInspecting(f1)).toBe(true);

    // Delayed reply from the pre-clear request must not repopulate reports or clear the new pending entry.
    emitReply({ request: 't1', ok: true, results: [report] });
    await first;

    expect(inspector.reportFor(f1)).toBeUndefined();
    expect(inspector.isInspecting(f1)).toBe(true);
    expect(inspector.inspectingCount).toBe(1);
    expect(rpc.handlerCount('Other.tags')).toBe(1);

    const freshReport = makeReport(f1, { issues: [] });
    emitReply({ request: 't2', ok: true, results: [freshReport] });
    await second;

    expect(inspector.reportFor(f1)).toEqual(freshReport);
    expect(inspector.inspectingCount).toBe(0);
    expect(rpc.handlerCount('Other.tags')).toBe(0);
  });

  it('deduplicates input paths and skips already-pending paths', async () => {
    const { rpc, inspector, emitReply } = setup();
    const f1 = 'http://host/dup1.mp3';
    const f2 = 'http://host/dup2.mp3';

    const first = inspector.inspect([f1, f1, f2]);
    await tick();
    const second = inspector.inspect([f1, f2]);
    await second;

    expect(executeParams(rpc)).toEqual([['inspect_tags', 't1', f1, f2]]);

    emitReply({ request: 't1', ok: true, results: [makeReport(f1), makeReport(f2)] });
    await first;
    expect(inspector.inspectingCount).toBe(0);
  });

  it('restarts timeout on partial progress and settles cleanly on error or rejection', async () => {
    vi.useFakeTimers();
    const { rpc, inspector, emitReply } = setup({ timeoutMs: 100 });
    const f1 = 'http://host/p1.mp3';
    const f2 = 'http://host/p2.mp3';

    const first = inspector.inspect([f1, f2]);
    await vi.advanceTimersByTimeAsync(80);
    emitReply({ request: 't1', ok: true, partial: true, offset: 0, results: [makeReport(f1)] });
    await vi.advanceTimersByTimeAsync(80);
    expect(inspector.isInspecting(f2)).toBe(true);

    emitReply({ request: 't1', ok: false, error: 'failed' });
    await expect(first).resolves.toBeUndefined();
    expect(inspector.isInspecting(f2)).toBe(false);
    expect(inspector.reportFor(f2)).toBeUndefined();

    rpc.respond('Addons.ExecuteAddon', () => Promise.reject(new Error('socket closed')));
    await expect(inspector.inspect([f2])).resolves.toBeUndefined();
    expect(inspector.isInspecting(f2)).toBe(false);
    expect(rpc.handlerCount('Other.tags')).toBe(0);
  });

  it('ignores a late executeAddon rejection after the chunk has already settled', async () => {
    const { rpc, inspector, emitReply } = setup();
    const f1 = 'http://host/race.mp3';
    let rejectFirst!: (reason?: unknown) => void;
    let callCount = 0;

    rpc.respond('Addons.ExecuteAddon', () => {
      callCount += 1;
      if (callCount === 1) {
        return new Promise((_resolve, reject) => {
          rejectFirst = reject;
        });
      }
      return 'OK';
    });

    const first = inspector.inspect([f1]);
    await tick();
    emitReply({ request: 't1', ok: false, error: 'failed' });
    await expect(first).resolves.toBeUndefined();

    const second = inspector.inspect([f1]);
    await tick();
    expect(inspector.isInspecting(f1)).toBe(true);
    expect(inspector.inspectingCount).toBe(1);

    // Late rejection from the settled first request must not clear the second request's pending entry.
    rejectFirst(new Error('late failure'));
    await tick();
    expect(inspector.isInspecting(f1)).toBe(true);
    expect(inspector.inspectingCount).toBe(1);

    const report = makeReport(f1);
    emitReply({ request: 't2', ok: true, results: [report] });
    await second;
    expect(inspector.reportFor(f1)).toEqual(report);
    expect(inspector.isInspecting(f1)).toBe(false);
    expect(inspector.inspectingCount).toBe(0);
  });

  it('clear settles an in-flight inspect immediately and unsubscribes its listener', async () => {
    vi.useFakeTimers();
    const { rpc, inspector } = setup({ timeoutMs: 10_000 });
    const f1 = 'http://host/inflight.mp3';

    const done = inspector.inspect([f1]);
    await vi.advanceTimersByTimeAsync(0);
    expect(rpc.handlerCount('Other.tags')).toBe(1);
    expect(inspector.isInspecting(f1)).toBe(true);

    inspector.clear();

    expect(rpc.handlerCount('Other.tags')).toBe(0);
    expect(inspector.isInspecting(f1)).toBe(false);
    expect(inspector.inspectingCount).toBe(0);
    await expect(done).resolves.toBeUndefined();
  });

  it('checkFolder caches folder reason in one call and encodes once', async () => {
    const { rpc, inspector } = setup();
    const folder = 'dav://100.75.177.31/Audio/weeding/0%20A.D/';
    const calls: string[][] = [];
    rpc.respond('Addons.ExecuteAddon', (params: unknown) => {
      const args = (params as { params: string[] }).params;
      calls.push(args);
      const [, request = ''] = args;
      queueMicrotask(() => {
        rpc.emit(
          'Other.tags',
          { request, ok: true, folder, reason: 'not_in_library_path' },
          MUSICCONTROL_ADDON_ID,
        );
      });
      return 'OK';
    });

    await inspector.checkFolder(folder);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.[0]).toBe('check_folder');
    expect(calls[0]?.[2]).toBe('dav://100.75.177.31/Audio/weeding/0%2520A.D/');
    expect(inspector.folderReasonFor(folder)).toBe('not_in_library_path');

    await inspector.checkFolder(folder);
    expect(calls).toHaveLength(1);

    inspector.clear();
    expect(inspector.folderReasonFor(folder)).toBeUndefined();
  });

  it('clears pending state cleanly on timeout without throwing', async () => {
    vi.useFakeTimers();
    const { rpc, inspector } = setup({ timeoutMs: 100 });
    const f1 = 'http://host/slow.mp3';

    const done = inspector.inspect([f1]);
    await vi.advanceTimersByTimeAsync(0);

    expect(inspector.isInspecting(f1)).toBe(true);
    expect(rpc.handlerCount('Other.tags')).toBe(1);

    await vi.advanceTimersByTimeAsync(100);
    await expect(done).resolves.toBeUndefined();

    expect(inspector.isInspecting(f1)).toBe(false);
    expect(inspector.inspectingCount).toBe(0);
    expect(inspector.reportFor(f1)).toBeUndefined();
    expect(rpc.handlerCount('Other.tags')).toBe(0);
  });

  it('resolves cleanly from a raw Other.tags frame over JsonRpcClient', async () => {
    const transport = new FakeTransport();
    const client = new JsonRpcClient();
    client.attach(transport);
    const f1 = 'http://host/frame%201.mp3';
    const report = makeReport(f1);
    const requests: string[] = [];

    transport.autoRespond = (message) => {
      if (message.method !== 'Addons.ExecuteAddon') return undefined;
      const [, request = ''] = (message.params as { params: string[] }).params;
      requests.push(request);
      const frame = {
        jsonrpc: '2.0',
        method: 'Other.tags',
        params: {
          sender: MUSICCONTROL_ADDON_ID,
          data: { request, ok: true, results: [report] },
        },
      };
      queueMicrotask(() => transport.raw(JSON.stringify(frame)));
      return 'OK';
    };

    const inspector = new TagInspector(new KodiApi(client), {
      connection: { status: 'connected', mode: 'websocket' },
    });
    await inspector.inspect([f1]);

    expect(requests).toEqual([expect.stringMatching(/^[0-9a-f]{16}$/)]);
    expect(inspector.reportFor(f1)).toEqual(report);
    expect(inspector.inspectingCount).toBe(0);
  });
});
