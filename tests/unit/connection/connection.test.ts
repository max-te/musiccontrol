import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  backoffDelay,
  Connection,
  HEARTBEAT_INTERVAL_MS,
  HEARTBEAT_TIMEOUT_MS,
  OFFLINE_AFTER_MS,
  WS_UPGRADE_INTERVAL_MS,
} from '../../../src/lib/connection/connection.svelte';
import { TransportError } from '../../../src/lib/kodi/rpc/errors';
import type { TransportKind } from '../../../src/lib/kodi/rpc/types';
import { FakeTransport } from '../../helpers/fake-transport';

const endpoints = { httpBase: '', httpRpcUrl: '/jsonrpc', wsRpcUrl: 'ws://kodi:9090/jsonrpc' };

/** Each created transport takes the next planned outcome for its kind; missing = fail. */
function setup(plan: { websocket: boolean[]; http: boolean[] }) {
  const created: FakeTransport[] = [];
  const make = (kind: TransportKind) => () => {
    const transport = new FakeTransport(kind);
    const ok = plan[kind].shift() ?? false;
    transport.connectResult = ok ? 'ok' : new TransportError('refused');
    created.push(transport);
    return transport;
  };
  const connection = new Connection({
    endpoints,
    transports: { websocket: make('websocket'), http: make('http') },
  });
  const connected = vi.fn();
  connection.onConnected(connected);
  return { connection, created, connected, plan };
}

const flush = () => vi.advanceTimersByTimeAsync(0);

describe('backoffDelay', () => {
  it('doubles from 500 ms up to 10 s', () => {
    expect([0, 1, 2, 3, 4, 5, 6].map(backoffDelay)).toEqual([
      500, 1000, 2000, 4000, 8000, 10000, 10000,
    ]);
  });
});

describe('Connection', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('starts in connecting and connects over WebSocket', async () => {
    const { connection, connected } = setup({ websocket: [true], http: [] });
    expect(connection.status).toBe('connecting');
    connection.start();
    await flush();
    expect(connection.status).toBe('connected');
    expect(connection.mode).toBe('websocket');
    expect(connection.client.transportKind).toBe('websocket');
    expect(connected).toHaveBeenCalledOnce();
    expect(connected).toHaveBeenLastCalledWith({ fresh: true });
  });

  it('falls back to HTTP and upgrades to WebSocket later', async () => {
    const { connection, connected, created } = setup({ websocket: [false, true], http: [true] });
    connection.start();
    await flush();
    expect(connection.mode).toBe('http');
    await vi.advanceTimersByTimeAsync(WS_UPGRADE_INTERVAL_MS);
    expect(connection.mode).toBe('websocket');
    expect(connected).toHaveBeenCalledTimes(2);
    expect(created.find((t) => t.kind === 'http')!.closed).toBe(true);
  });

  it('keeps retrying the upgrade while WebSocket is unavailable', async () => {
    const { connection, created } = setup({ websocket: [false, false, true], http: [true] });
    connection.start();
    await flush();
    await vi.advanceTimersByTimeAsync(WS_UPGRADE_INTERVAL_MS);
    expect(connection.mode).toBe('http');
    await vi.advanceTimersByTimeAsync(WS_UPGRADE_INTERVAL_MS);
    expect(connection.mode).toBe('websocket');
    expect(created.filter((t) => t.kind === 'websocket')).toHaveLength(3);
  });

  it('retries with backoff and goes offline after 30 s', async () => {
    const { connection, plan } = setup({ websocket: [], http: [] });
    connection.start();
    await flush();
    expect(connection.status).toBe('reconnecting');
    await vi.advanceTimersByTimeAsync(OFFLINE_AFTER_MS + 6000);
    expect(connection.status).toBe('offline');
    plan.websocket.push(true);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(connection.status).toBe('connected');
  });

  it('reconnects after an unexpected drop', async () => {
    const { connection, created, connected, plan } = setup({ websocket: [true], http: [] });
    connection.start();
    await flush();
    const pending = connection.client.call('JSONRPC.Ping');
    created[0]!.drop();
    await expect(pending).rejects.toBeInstanceOf(TransportError);
    expect(connection.status).toBe('reconnecting');
    expect(connection.mode).toBeNull();
    plan.websocket.push(true);
    await vi.advanceTimersByTimeAsync(500);
    expect(connection.status).toBe('connected');
    expect(connected).toHaveBeenCalledTimes(2);
    expect(connected).toHaveBeenLastCalledWith({ fresh: true });
  });

  it('retryNow() attempts immediately', async () => {
    const { connection, plan } = setup({ websocket: [], http: [] });
    connection.start();
    await flush();
    plan.websocket.push(true);
    connection.retryNow();
    await flush();
    expect(connection.status).toBe('connected');
  });

  it('checkAlive() notifies listeners when the ping succeeds', async () => {
    const { connection, created, connected } = setup({ websocket: [true], http: [] });
    connection.start();
    await flush();
    created[0]!.autoRespond = (message) => (message.method === 'JSONRPC.Ping' ? 'pong' : undefined);
    await connection.checkAlive();
    expect(connected).toHaveBeenCalledTimes(2);
    expect(connected).toHaveBeenLastCalledWith({ fresh: false });
  });

  it('checkAlive() reconnects when the ping times out', async () => {
    const { connection, created, connected, plan } = setup({ websocket: [true], http: [] });
    connection.start();
    await flush();
    plan.websocket.push(true);
    const checking = connection.checkAlive();
    await vi.advanceTimersByTimeAsync(2000);
    await checking;
    await flush();
    expect(created[0]!.closed).toBe(true);
    expect(connection.status).toBe('connected');
    expect(created).toHaveLength(2);
    expect(connected).toHaveBeenCalledTimes(2);
  });

  describe('in the background', () => {
    it('swaps the WebSocket for HTTP', async () => {
      const { connection, created, connected } = setup({ websocket: [true], http: [true] });
      connection.start();
      await flush();
      connection.enterBackground();
      await flush();
      expect(created[0]!.closed).toBe(true);
      expect(connection.mode).toBe('http');
      expect(connection.status).toBe('connected');
      expect(connected).toHaveBeenLastCalledWith({ fresh: true });
    });

    it('connects over HTTP only', async () => {
      const { connection, created } = setup({ websocket: [true], http: [true] });
      connection.enterBackground();
      connection.start();
      await flush();
      expect(connection.mode).toBe('http');
      expect(created.map((t) => t.kind)).toEqual(['http']);
    });

    it('does not upgrade to WebSocket', async () => {
      const { connection, created } = setup({ websocket: [true, true], http: [true] });
      connection.start();
      await flush();
      connection.enterBackground();
      await vi.advanceTimersByTimeAsync(3 * WS_UPGRADE_INTERVAL_MS);
      expect(connection.mode).toBe('http');
      expect(created.filter((t) => t.kind === 'websocket')).toHaveLength(1);
    });

    it('does not adopt a WebSocket upgrade that completes after entering it', async () => {
      const created: FakeTransport[] = [];
      let gate: ReturnType<FakeTransport['holdConnect']> | undefined;
      const connection = new Connection({
        endpoints,
        transports: {
          websocket: () => {
            const transport = new FakeTransport('websocket');
            // The first WebSocket fails, so the connection starts on HTTP and tries an upgrade.
            if (created.length === 0) transport.connectResult = new TransportError('refused');
            else gate = transport.holdConnect();
            created.push(transport);
            return transport;
          },
          http: () => {
            const transport = new FakeTransport('http');
            created.push(transport);
            return transport;
          },
        },
      });
      connection.start();
      await vi.advanceTimersByTimeAsync(WS_UPGRADE_INTERVAL_MS);
      connection.enterBackground();
      gate!.resolve();
      await flush();
      expect(connection.mode).toBe('http');
      expect(created.at(-1)!.closed).toBe(true);
    });

    it('enterForeground() upgrades to WebSocket at once', async () => {
      const { connection, created, plan } = setup({ websocket: [true], http: [true] });
      connection.start();
      await flush();
      connection.enterBackground();
      await flush();
      plan.websocket.push(true);
      await connection.enterForeground();
      expect(connection.mode).toBe('websocket');
      expect(created.find((t) => t.kind === 'http')!.closed).toBe(true);
    });

    it('enterForeground() keeps HTTP and retries the upgrade with short backoff when WebSocket fails', async () => {
      const { connection, created, plan } = setup({ websocket: [true], http: [true] });
      connection.start();
      await flush();
      connection.enterBackground();
      await flush();
      created.find((t) => t.kind === 'http')!.autoRespond = (message) =>
        message.method === 'JSONRPC.Ping' ? 'pong' : undefined;
      plan.websocket.push(false, false, true);
      await connection.enterForeground();
      expect(connection.mode).toBe('http');
      await vi.advanceTimersByTimeAsync(500);
      expect(connection.mode).toBe('http');
      await vi.advanceTimersByTimeAsync(1000);
      expect(connection.mode).toBe('websocket');
    });

    it('does not retry or go offline when HTTP drops in the background, and reconnects on enterForeground()', async () => {
      const { connection, created, plan } = setup({ websocket: [true], http: [true] });
      connection.start();
      await flush();
      connection.enterBackground();
      await flush();
      created.find((t) => t.kind === 'http')!.drop();
      const countAfterDrop = created.length;
      await vi.advanceTimersByTimeAsync(OFFLINE_AFTER_MS + 30_000);
      expect(created).toHaveLength(countAfterDrop);
      expect(connection.status).toBe('reconnecting');

      plan.websocket.push(true);
      await connection.enterForeground();
      expect(connection.mode).toBe('websocket');
      expect(connection.status).toBe('connected');
    });

    it('enterForeground() aborts an in-flight background HTTP connect and opens WebSocket', async () => {
      const created: FakeTransport[] = [];
      let httpGate: ReturnType<FakeTransport['holdConnect']> | undefined;
      const connection = new Connection({
        endpoints,
        transports: {
          websocket: () => {
            const transport = new FakeTransport('websocket');
            created.push(transport);
            return transport;
          },
          http: () => {
            const transport = new FakeTransport('http');
            httpGate = transport.holdConnect();
            created.push(transport);
            return transport;
          },
        },
      });
      connection.start();
      await flush();
      expect(connection.mode).toBe('websocket');

      connection.enterBackground();
      await flush();
      const bgHttp = created.find((t) => t.kind === 'http')!;
      expect(bgHttp.closed).toBe(false);

      await connection.enterForeground();
      expect(bgHttp.closed).toBe(true);
      expect(connection.mode).toBe('websocket');
      expect(connection.status).toBe('connected');

      // Even if the stale background connect settles afterwards, it is ignored.
      httpGate!.resolve();
      await flush();
      expect(connection.mode).toBe('websocket');
    });

    it('enterForeground() resets reconnect backoff when the first foreground attempt fails', async () => {
      const { connection, plan } = setup({ websocket: [], http: [] });
      connection.start();
      await vi.advanceTimersByTimeAsync(OFFLINE_AFTER_MS + 20_000);
      expect(connection.status).toBe('offline');

      connection.enterBackground();
      // Network is still waking at t = 0 of resume, then available 500 ms later.
      plan.websocket.push(false, true);
      plan.http.push(false);
      await connection.enterForeground();
      expect(connection.status).toBe('reconnecting');

      await vi.advanceTimersByTimeAsync(500);
      expect(connection.mode).toBe('websocket');
      expect(connection.status).toBe('connected');
    });

    it('marks HTTP as parked only across backgrounding and its foreground upgrade', async () => {
      const created: FakeTransport[] = [];
      let upgradeGate: ReturnType<FakeTransport['holdConnect']> | undefined;
      let holdNextWs = false;
      const connection = new Connection({
        endpoints,
        transports: {
          websocket: () => {
            const transport = new FakeTransport('websocket');
            if (holdNextWs) upgradeGate = transport.holdConnect();
            created.push(transport);
            return transport;
          },
          http: () => {
            const transport = new FakeTransport('http');
            created.push(transport);
            return transport;
          },
        },
      });
      connection.start();
      await flush();
      expect(connection.parked).toBe(false);

      connection.enterBackground();
      await flush();
      expect(connection.mode).toBe('http');
      expect(connection.parked).toBe(true);

      holdNextWs = true;
      const resuming = connection.enterForeground();
      await flush();
      // Connection stays parked while the foreground WebSocket connects.
      expect(connection.mode).toBe('http');
      expect(connection.parked).toBe(true);

      upgradeGate!.resolve();
      await resuming;
      expect(connection.mode).toBe('websocket');
      expect(connection.parked).toBe(false);
    });

    it('is not parked when HTTP is a genuine foreground fallback', async () => {
      const { connection } = setup({ websocket: [false], http: [true] });
      connection.start();
      await flush();
      expect(connection.mode).toBe('http');
      expect(connection.parked).toBe(false);
    });

    it('stays parked when the first foreground WebSocket attempt fails after a background drop', async () => {
      const { connection, created, plan } = setup({ websocket: [true], http: [true] });
      connection.start();
      await flush();
      connection.enterBackground();
      await flush();
      created.find((t) => t.kind === 'http')!.drop();

      // At t = 0 of resume, WebSocket fails while HTTP succeeds moments later.
      plan.websocket.push(false, true);
      plan.http.push(true);
      await connection.enterForeground();
      expect(connection.mode).toBe('http');
      expect(connection.parked).toBe(true);

      await vi.advanceTimersByTimeAsync(500);
      expect(connection.mode).toBe('websocket');
      expect(connection.parked).toBe(false);
    });

    it('stays parked across initial upgrade retries, then unparks if WebSocket stays down', async () => {
      const { connection, created, plan } = setup({ websocket: [true], http: [true] });
      connection.start();
      await flush();
      connection.enterBackground();
      await flush();
      created.find((t) => t.kind === 'http')!.autoRespond = (message) =>
        message.method === 'JSONRPC.Ping' ? 'pong' : undefined;

      plan.websocket.push(false, false, false, false);
      await connection.enterForeground();
      expect(connection.mode).toBe('http');
      expect(connection.parked).toBe(true);

      await vi.advanceTimersByTimeAsync(500);
      expect(connection.parked).toBe(true);
      await vi.advanceTimersByTimeAsync(1000);
      expect(connection.parked).toBe(true);
      await vi.advanceTimersByTimeAsync(2000);
      expect(connection.mode).toBe('http');
      expect(connection.parked).toBe(false);
    });

    it('a second enterForeground() replaces a stalled upgrade without pinging or unparking early', async () => {
      const created: FakeTransport[] = [];
      const wsGates: ReturnType<FakeTransport['holdConnect']>[] = [];
      let holdWs = false;
      const connection = new Connection({
        endpoints,
        transports: {
          websocket: () => {
            const transport = new FakeTransport('websocket');
            if (holdWs) wsGates.push(transport.holdConnect());
            created.push(transport);
            return transport;
          },
          http: () => {
            const transport = new FakeTransport('http');
            created.push(transport);
            return transport;
          },
        },
      });
      connection.start();
      await flush();
      connection.enterBackground();
      await flush();

      holdWs = true;
      const first = connection.enterForeground();
      await flush();
      const second = connection.enterForeground();
      await flush();
      expect(created[2]!.closed).toBe(true);
      // Connection skips checkAlive() and keeps parked set when a newer call took over.
      wsGates[0]!.reject(new TransportError('aborted'));
      await first;
      expect(created[1]!.sent).toEqual([]);
      expect(connection.parked).toBe(true);

      wsGates[1]!.resolve();
      await second;
      expect(connection.mode).toBe('websocket');
      expect(connection.parked).toBe(false);
    });
  });

  describe('heartbeat', () => {
    it('replaces a WebSocket that stops answering with HTTP', async () => {
      const { connection, created } = setup({ websocket: [true, false], http: [true] });
      connection.start();
      await flush();
      await vi.advanceTimersByTimeAsync(HEARTBEAT_INTERVAL_MS + HEARTBEAT_TIMEOUT_MS);
      expect(created[0]!.lastSent().method).toBe('JSONRPC.Ping');
      expect(created[0]!.closed).toBe(true);
      expect(connection.mode).toBe('http');
    });

    it('keeps a WebSocket that answers without resyncing listeners', async () => {
      const { connection, created, connected } = setup({ websocket: [true], http: [] });
      connection.start();
      await flush();
      created[0]!.autoRespond = (message) =>
        message.method === 'JSONRPC.Ping' ? 'pong' : undefined;
      await vi.advanceTimersByTimeAsync(3 * HEARTBEAT_INTERVAL_MS);
      expect(created[0]!.sent.filter((m) => m.method === 'JSONRPC.Ping')).toHaveLength(3);
      expect(created[0]!.closed).toBe(false);
      expect(connected).toHaveBeenCalledOnce();
    });

    it('waits for a slow answer up to the timeout', async () => {
      const { connection, created } = setup({ websocket: [true], http: [] });
      connection.start();
      await flush();
      await vi.advanceTimersByTimeAsync(HEARTBEAT_INTERVAL_MS + HEARTBEAT_TIMEOUT_MS - 1);
      created[0]!.respond(created[0]!.lastSent().id, 'pong');
      await flush();
      expect(created[0]!.closed).toBe(false);
      expect(connection.mode).toBe('websocket');
    });
  });

  it('stop() closes the transport and stops retrying', async () => {
    const { connection, created } = setup({ websocket: [true], http: [] });
    connection.start();
    await flush();
    connection.stop();
    expect(created[0]!.closed).toBe(true);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(created).toHaveLength(1);
  });

  describe('with a gated transport', () => {
    function gatedSetup() {
      const created: FakeTransport[] = [];
      const gates: ReturnType<FakeTransport['holdConnect']>[] = [];
      const connection = new Connection({
        endpoints,
        transports: {
          websocket: () => {
            const transport = new FakeTransport('websocket');
            gates.push(transport.holdConnect());
            created.push(transport);
            return transport;
          },
          http: () => {
            const transport = new FakeTransport('http');
            created.push(transport);
            return transport;
          },
        },
      });
      return { connection, created, gates };
    }

    it('stop() during an in-flight WebSocket connect closes it and tries nothing else', async () => {
      const { connection, created, gates } = gatedSetup();
      connection.start();
      await flush();
      expect(created).toHaveLength(1);
      connection.stop();
      expect(created[0]!.closed).toBe(true);
      gates[0]!.reject(new TransportError('aborted'));
      await vi.advanceTimersByTimeAsync(60_000);
      expect(created).toHaveLength(1);
      expect(connection.mode).toBeNull();
      expect(connection.client.transportKind).toBeNull();
    });

    it('does not adopt a connect that resolves after stop()', async () => {
      const { connection, created, gates } = gatedSetup();
      connection.start();
      await flush();
      connection.stop();
      gates[0]!.resolve();
      await flush();
      expect(created).toHaveLength(1);
      expect(connection.mode).toBeNull();
      expect(connection.client.transportKind).toBeNull();
    });

    it('start() is idempotent while connecting', async () => {
      const { connection, created, gates } = gatedSetup();
      connection.start();
      connection.start();
      await flush();
      expect(created).toHaveLength(1);
      gates[0]!.resolve();
      await flush();
      connection.start();
      await flush();
      expect(created).toHaveLength(1);
    });
  });

  it('start() does not add a connect while a retry is pending', async () => {
    const { connection, created } = setup({ websocket: [false, false], http: [false, false] });
    connection.start();
    await flush();
    expect(created).toHaveLength(2);
    connection.start();
    await flush();
    expect(created).toHaveLength(2);
  });

  it('stop() resets backoff and the offline timer so a later start() begins fresh', async () => {
    const { connection, created } = setup({ websocket: [], http: [] });
    connection.start();
    await vi.advanceTimersByTimeAsync(OFFLINE_AFTER_MS + 20_000);
    expect(connection.status).toBe('offline');
    connection.stop();
    const before = created.length;
    connection.start();
    await flush();
    expect(created.length).toBe(before + 2);
    expect(connection.status).toBe('reconnecting');
    // First retry after a fresh start uses the initial 500 ms backoff.
    await vi.advanceTimersByTimeAsync(499);
    expect(created.length).toBe(before + 2);
    await vi.advanceTimersByTimeAsync(1);
    expect(created.length).toBe(before + 4);
  });
});
