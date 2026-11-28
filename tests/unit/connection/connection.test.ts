import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  backoffDelay,
  Connection,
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

  it('stop() closes the transport and stops retrying', async () => {
    const { connection, created } = setup({ websocket: [true], http: [] });
    connection.start();
    await flush();
    connection.stop();
    expect(created[0]!.closed).toBe(true);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(created).toHaveLength(1);
  });
});
