import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { JsonRpcClient } from '../../../../src/lib/kodi/rpc/client';
import { KodiRpcError, RpcTimeoutError, TransportError } from '../../../../src/lib/kodi/rpc/errors';
import { FakeTransport } from '../../../helpers/fake-transport';

describe('JsonRpcClient', () => {
  let transport: FakeTransport;
  let client: JsonRpcClient;

  beforeEach(() => {
    transport = new FakeTransport();
    client = new JsonRpcClient({ timeoutMs: 1000 });
    client.attach(transport);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('sends a JSON-RPC 2.0 request and resolves with its result', async () => {
    const promise = client.call('JSONRPC.Ping');
    await Promise.resolve();
    expect(transport.lastSent()).toEqual({ jsonrpc: '2.0', id: 1, method: 'JSONRPC.Ping' });
    transport.respond(1, 'pong');
    await expect(promise).resolves.toBe('pong');
  });

  it('includes params when given', async () => {
    void client.call('Player.PlayPause', { playerid: 0 });
    await Promise.resolve();
    expect(transport.lastSent().params).toEqual({ playerid: 0 });
  });

  it('correlates out-of-order responses by id', async () => {
    const a = client.call('A');
    const b = client.call('B');
    await Promise.resolve();
    transport.respond(2, 'second');
    transport.respond(1, 'first');
    await expect(a).resolves.toBe('first');
    await expect(b).resolves.toBe('second');
  });

  it('rejects with KodiRpcError on an error response', async () => {
    const promise = client.call('AudioLibrary.GetAlbumDetails', { albumid: 999 });
    await Promise.resolve();
    transport.respondError(1, -32602, 'Invalid params.');
    await expect(promise).rejects.toBeInstanceOf(KodiRpcError);
    await expect(promise).rejects.toMatchObject({
      code: -32602,
      method: 'AudioLibrary.GetAlbumDetails',
    });
  });

  it('rejects with RpcTimeoutError when no response arrives', async () => {
    vi.useFakeTimers();
    const promise = client.call('Slow.Method');
    const assertion = expect(promise).rejects.toBeInstanceOf(RpcTimeoutError);
    await vi.advanceTimersByTimeAsync(1000);
    await assertion;
  });

  it('ignores a late response after timeout', async () => {
    vi.useFakeTimers();
    const promise = client.call('Slow.Method');
    const assertion = expect(promise).rejects.toBeInstanceOf(RpcTimeoutError);
    await vi.advanceTimersByTimeAsync(1000);
    await assertion;
    expect(() => transport.respond(1, 'late')).not.toThrow();
  });

  it('rejects immediately with TransportError when not attached', async () => {
    const detached = new JsonRpcClient();
    await expect(detached.call('JSONRPC.Ping')).rejects.toBeInstanceOf(TransportError);
  });

  it('rejects with TransportError when sending fails', async () => {
    transport.failSend = true;
    await expect(client.call('JSONRPC.Ping')).rejects.toBeInstanceOf(TransportError);
  });

  it('rejects all pending calls on detach', async () => {
    const promise = client.call('JSONRPC.Ping');
    client.detach();
    await expect(promise).rejects.toBeInstanceOf(TransportError);
    expect(client.transportKind).toBeNull();
  });

  it('reports the attached transport kind', () => {
    expect(client.transportKind).toBe('websocket');
  });

  it('dispatches notifications to subscribers with params.data and params.sender', () => {
    const handler = vi.fn();
    client.on('Player.OnPause', handler);
    transport.notify('Player.OnPause', { player: { playerid: 0, speed: 0 } });
    expect(handler).toHaveBeenCalledWith({ player: { playerid: 0, speed: 0 } }, 'xbmc');
  });

  it('stops dispatching after unsubscribe', () => {
    const handler = vi.fn();
    const off = client.on('Player.OnPause', handler);
    off();
    transport.notify('Player.OnPause', {});
    expect(handler).not.toHaveBeenCalled();
  });

  it('keeps subscriptions across re-attach to a new transport', () => {
    const handler = vi.fn();
    client.on('Player.OnPlay', handler);
    const next = new FakeTransport();
    client.attach(next);
    next.notify('Player.OnPlay', { item: { id: 1, type: 'song' } });
    expect(handler).toHaveBeenCalledOnce();
  });

  it('isolates throwing handlers from other handlers', () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const good = vi.fn();
    client.on('Player.OnStop', () => {
      throw new Error('boom');
    });
    client.on('Player.OnStop', good);
    transport.notify('Player.OnStop', { end: true });
    expect(good).toHaveBeenCalledOnce();
    errorSpy.mockRestore();
  });

  it('ignores unparseable messages', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(() => transport.raw('not json')).not.toThrow();
    warn.mockRestore();
  });
});
