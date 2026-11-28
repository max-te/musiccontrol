import { describe, expect, it, vi } from 'vitest';
import { TransportError } from '../../../../src/lib/kodi/rpc/errors';
import { HttpTransport } from '../../../../src/lib/kodi/rpc/http-transport';

function okResponse(body: string) {
  return new Response(body, { status: 200, headers: { 'Content-Type': 'application/json' } });
}

describe('HttpTransport', () => {
  it('connects by pinging Kodi', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(okResponse('{"id":0,"jsonrpc":"2.0","result":"pong"}'));
    const transport = new HttpTransport('/jsonrpc', { fetchImpl });
    await transport.connect();
    expect(fetchImpl).toHaveBeenCalledWith('/jsonrpc', expect.objectContaining({ method: 'POST' }));
    const body = JSON.parse(fetchImpl.mock.calls[0]![1].body as string);
    expect(body.method).toBe('JSONRPC.Ping');
  });

  it('rejects connect() on network failure', async () => {
    const fetchImpl = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));
    const transport = new HttpTransport('/jsonrpc', { fetchImpl });
    await expect(transport.connect()).rejects.toBeInstanceOf(TransportError);
  });

  it('rejects connect() on non-2xx status', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(new Response('nope', { status: 401 }));
    const transport = new HttpTransport('/jsonrpc', { fetchImpl });
    await expect(transport.connect()).rejects.toBeInstanceOf(TransportError);
  });

  it('posts payloads and forwards the response text to onMessage', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(okResponse('{"result":"pong"}'))
      .mockResolvedValueOnce(okResponse('{"id":5,"jsonrpc":"2.0","result":"OK"}'));
    const transport = new HttpTransport('/jsonrpc', { fetchImpl });
    const onMessage = vi.fn();
    transport.onMessage = onMessage;
    await transport.connect();
    await transport.send('{"id":5}');
    expect(fetchImpl.mock.calls[1]![1].body).toBe('{"id":5}');
    expect(onMessage).toHaveBeenCalledWith('{"id":5,"jsonrpc":"2.0","result":"OK"}');
  });

  it('signals onClose and rejects when a request fails after connecting', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(okResponse('{"result":"pong"}'))
      .mockRejectedValueOnce(new TypeError('Failed to fetch'));
    const transport = new HttpTransport('/jsonrpc', { fetchImpl });
    const onClose = vi.fn();
    transport.onClose = onClose;
    await transport.connect();
    await expect(transport.send('{}')).rejects.toBeInstanceOf(TransportError);
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('rejects send() after close()', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(okResponse('{"result":"pong"}'));
    const transport = new HttpTransport('/jsonrpc', { fetchImpl });
    await transport.connect();
    transport.close();
    await expect(transport.send('{}')).rejects.toBeInstanceOf(TransportError);
  });
});
