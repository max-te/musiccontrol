import { flushSync } from 'svelte';
import { describe, expect, it } from 'vitest';
import { TagInspector } from '../../../src/lib/files/tag-inspector.svelte';
import { KodiApi } from '../../../src/lib/kodi/api/api';
import { MUSICCONTROL_ADDON_ID, type TagReply } from '../../../src/lib/kodi/api/types';
import { FakeRpc } from '../../helpers/fake-rpc';

const flushAsync = () => new Promise((resolve) => setTimeout(resolve, 0));

function setup() {
  const rpc = new FakeRpc();
  const emitReply = (data: TagReply) => rpc.emit('Other.tags', data, MUSICCONTROL_ADDON_ID);
  const connection = { status: 'connected', mode: 'websocket' as string | null };
  let next = 0;
  const inspector = new TagInspector(new KodiApi(rpc), {
    connection,
    requestId: () => `e${++next}`,
  });
  return { rpc, inspector, emitReply };
}

const executeCalls = (rpc: FakeRpc) =>
  rpc.calls.filter((call) => call.method === 'Addons.ExecuteAddon');

describe('TagInspector effect isolation', () => {
  it('calls executeAddon once when an effect invokes inspect and the addon replies ok: false', async () => {
    const { rpc, inspector, emitReply } = setup();
    rpc.respond('Addons.ExecuteAddon', (params: Record<string, unknown>) => {
      const [, request = ''] = params['params'] as string[];
      queueMicrotask(() => emitReply({ request, ok: false, error: 'failed' }));
      return 'OK';
    });

    let runs = 0;
    const stop = $effect.root(() => {
      $effect(() => {
        runs += 1;
        if (inspector.available) {
          void inspector.inspect(['/music/fail.mp3']);
        }
      });
    });

    try {
      flushSync();
      await flushAsync();
      flushSync();
      await flushAsync();

      expect(runs).toBe(1);
      expect(executeCalls(rpc)).toHaveLength(1);
      expect(inspector.isInspecting('/music/fail.mp3')).toBe(false);
    } finally {
      stop();
    }
  });

  it('calls executeAddon once when an effect invokes inspect and executeAddon rejects', async () => {
    const { rpc, inspector } = setup();
    rpc.respond('Addons.ExecuteAddon', () => Promise.reject(new Error('socket closed')));

    let runs = 0;
    const stop = $effect.root(() => {
      $effect(() => {
        runs += 1;
        if (inspector.available) {
          void inspector.inspect(['/music/reject.mp3']);
        }
      });
    });

    try {
      flushSync();
      await flushAsync();
      flushSync();
      await flushAsync();

      expect(runs).toBe(1);
      expect(executeCalls(rpc)).toHaveLength(1);
      expect(inspector.isInspecting('/music/reject.mp3')).toBe(false);
    } finally {
      stop();
    }
  });
});
