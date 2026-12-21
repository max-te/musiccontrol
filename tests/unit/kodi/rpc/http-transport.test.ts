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

  describe('request timeout', () => {
    // Never resolves, but rejects when the request is aborted (like a real fetch).
    const hangingFetch = () =>
      vi.fn(
        (_url: string, init?: RequestInit) =>
          new Promise<Response>((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () => reject(init.signal!.reason));
          }),
      ) as unknown as typeof fetch;

    it('rejects connect() with a TransportError when the host never answers', async () => {
      vi.useFakeTimers();
      try {
        const transport = new HttpTransport('/jsonrpc', {
          fetchImpl: hangingFetch(),
          requestTimeoutMs: 1000,
        });
        const result = expect(transport.connect()).rejects.toBeInstanceOf(TransportError);
        await vi.advanceTimersByTimeAsync(1000);
        await result;
      } finally {
        vi.useRealTimers();
      }
    });

    it('uses a 4 s default timeout', async () => {
      vi.useFakeTimers();
      try {
        const transport = new HttpTransport('/jsonrpc', { fetchImpl: hangingFetch() });
        let settled = false;
        const result = transport.connect().catch((e: unknown) => {
          settled = true;
          return e;
        });
        await vi.advanceTimersByTimeAsync(3999);
        expect(settled).toBe(false);
        await vi.advanceTimersByTimeAsync(1);
        expect(await result).toBeInstanceOf(TransportError);
      } finally {
        vi.useRealTimers();
      }
    });

    it('signals onClose when a request times out after connecting', async () => {
      vi.useFakeTimers();
      try {
        const real = vi.fn().mockResolvedValueOnce(okResponse('{"result":"pong"}'));
        const hanging = hangingFetch();
        const fetchImpl = ((url: string, init?: RequestInit) =>
          real.getMockImplementation() && real.mock.calls.length === 0
            ? real(url, init)
            : (hanging as unknown as (u: string, i?: RequestInit) => Promise<Response>)(
                url,
                init,
              )) as typeof fetch;
        const transport = new HttpTransport('/jsonrpc', { fetchImpl, requestTimeoutMs: 1000 });
        const onClose = vi.fn();
        transport.onClose = onClose;
        await transport.connect();
        const result = expect(transport.send('{}')).rejects.toBeInstanceOf(TransportError);
        await vi.advanceTimersByTimeAsync(1000);
        await result;
        expect(onClose).toHaveBeenCalledOnce();
      } finally {
        vi.useRealTimers();
      }
    });

    it('close() aborts an in-flight connect() at once without signaling onClose', async () => {
      const transport = new HttpTransport('/jsonrpc', {
        fetchImpl: hangingFetch(),
        requestTimeoutMs: 60_000,
      });
      const onClose = vi.fn();
      transport.onClose = onClose;
      const connecting = transport.connect();
      transport.close();
      await expect(connecting).rejects.toBeInstanceOf(TransportError);
      expect(onClose).not.toHaveBeenCalled();
    });

    it('close() aborts an in-flight send() at once without signaling onClose', async () => {
      const real = vi.fn().mockResolvedValueOnce(okResponse('{"result":"pong"}'));
      const hanging = hangingFetch();
      const fetchImpl = ((url: string, init?: RequestInit) =>
        real.mock.calls.length === 0
          ? real(url, init)
          : (hanging as unknown as (u: string, i?: RequestInit) => Promise<Response>)(
              url,
              init,
            )) as typeof fetch;
      const transport = new HttpTransport('/jsonrpc', { fetchImpl, requestTimeoutMs: 60_000 });
      const onClose = vi.fn();
      transport.onClose = onClose;
      await transport.connect();
      const sending = transport.send('{}');
      transport.close();
      await expect(sending).rejects.toBeInstanceOf(TransportError);
      expect(onClose).not.toHaveBeenCalled();
    });
  });
});
