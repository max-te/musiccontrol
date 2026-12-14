import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { TransportError } from '../../../../src/lib/kodi/rpc/errors';
import { WebSocketTransport } from '../../../../src/lib/kodi/rpc/websocket-transport';

class FakeWebSocket {
  static readonly OPEN = 1;
  static instances: FakeWebSocket[] = [];
  readonly url: string;
  readyState = 0;
  sent: string[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onerror: (() => void) | null = null;
  onclose: ((event: { code: number }) => void) | null = null;
  closeCalls = 0;

  constructor(url: string) {
    this.url = url;
    FakeWebSocket.instances.push(this);
  }
  send(data: string) {
    this.sent.push(data);
  }
  close() {
    this.closeCalls += 1;
  }
  // test controls
  open() {
    this.readyState = 1;
    this.onopen?.();
  }
  fail() {
    this.onerror?.();
    this.onclose?.({ code: 1006 });
  }
  serverClose(code = 1001) {
    this.readyState = 3;
    this.onclose?.({ code });
  }
}

function make(timeout = 4000) {
  FakeWebSocket.instances = [];
  const transport = new WebSocketTransport('ws://kodi:9090/jsonrpc', {
    connectTimeoutMs: timeout,
    WebSocketImpl: FakeWebSocket as unknown as typeof WebSocket,
  });
  return transport;
}

describe('WebSocketTransport', () => {
  afterEach(() => vi.useRealTimers());

  it('resolves connect() when the socket opens', async () => {
    const transport = make();
    const connecting = transport.connect();
    FakeWebSocket.instances[0]!.open();
    await expect(connecting).resolves.toBeUndefined();
    expect(FakeWebSocket.instances[0]!.url).toBe('ws://kodi:9090/jsonrpc');
  });

  it('rejects connect() when the socket errors before opening', async () => {
    const transport = make();
    const connecting = transport.connect();
    FakeWebSocket.instances[0]!.fail();
    await expect(connecting).rejects.toBeInstanceOf(TransportError);
  });

  it('rejects connect() after the timeout', async () => {
    vi.useFakeTimers();
    const transport = make(100);
    const connecting = transport.connect();
    const assertion = expect(connecting).rejects.toBeInstanceOf(TransportError);
    await vi.advanceTimersByTimeAsync(100);
    await assertion;
    expect(FakeWebSocket.instances[0]!.closeCalls).toBe(1);
  });

  it('sends payloads and forwards string messages', async () => {
    const transport = make();
    const onMessage = vi.fn();
    transport.onMessage = onMessage;
    const connecting = transport.connect();
    const socket = FakeWebSocket.instances[0]!;
    socket.open();
    await connecting;
    await transport.send('{"x":1}');
    expect(socket.sent).toEqual(['{"x":1}']);
    socket.onmessage?.({ data: '{"y":2}' });
    expect(onMessage).toHaveBeenCalledWith('{"y":2}');
  });

  it('rejects send() when not open', async () => {
    const transport = make();
    await expect(transport.send('{}')).rejects.toBeInstanceOf(TransportError);
  });

  it('calls onClose when the server closes an open socket', async () => {
    const transport = make();
    const onClose = vi.fn();
    transport.onClose = onClose;
    const connecting = transport.connect();
    FakeWebSocket.instances[0]!.open();
    await connecting;
    FakeWebSocket.instances[0]!.serverClose();
    expect(onClose).toHaveBeenCalledOnce();
    expect(onClose.mock.calls[0]![0]).toBeInstanceOf(TransportError);
  });

  it('does not call onClose on intentional close()', async () => {
    const transport = make();
    const onClose = vi.fn();
    transport.onClose = onClose;
    const connecting = transport.connect();
    const socket = FakeWebSocket.instances[0]!;
    socket.open();
    await connecting;
    transport.close();
    socket.serverClose();
    expect(onClose).not.toHaveBeenCalled();
    expect(socket.closeCalls).toBe(1);
  });

  it('close() while connecting closes the socket and rejects connect()', async () => {
    const transport = make();
    const onClose = vi.fn();
    transport.onClose = onClose;
    const connecting = transport.connect();
    const socket = FakeWebSocket.instances[0]!;
    transport.close();
    await expect(connecting).rejects.toBeInstanceOf(TransportError);
    expect(socket.closeCalls).toBe(1);
    socket.open();
    await expect(transport.send('{}')).rejects.toBeInstanceOf(TransportError);
    expect(onClose).not.toHaveBeenCalled();
  });
});
