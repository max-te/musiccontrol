import { describe, expect, it, vi } from 'vite-plus/test';
import { describeKodi, probeKodi } from '../../../src/lib/connection/probe';

const appProps = { name: 'Kodi', version: { major: 21, minor: 2, revision: '', tag: 'stable' } };

describe('describeKodi', () => {
  it('formats name and version, hiding the "stable" tag', async () => {
    const rpc = { call: vi.fn().mockResolvedValue(appProps), on: vi.fn() };
    await expect(describeKodi(rpc)).resolves.toBe('Kodi 21.2');
    expect(rpc.call).toHaveBeenCalledWith('Application.GetProperties', {
      properties: ['name', 'version'],
    });
  });

  it('shows non-stable tags', async () => {
    const rpc = {
      call: vi
        .fn()
        .mockResolvedValue({ ...appProps, version: { ...appProps.version, tag: 'beta' } }),
      on: vi.fn(),
    };
    await expect(describeKodi(rpc)).resolves.toBe('Kodi 21.2 beta');
  });
});

describe('probeKodi', () => {
  it('pings and describes Kodi over a throwaway HTTP connection', async () => {
    const fetchImpl = vi.fn(async (_url: string, init: RequestInit) => {
      const request = JSON.parse(init.body as string) as { id: number; method: string };
      const result = request.method === 'JSONRPC.Ping' ? 'pong' : appProps;
      return new Response(JSON.stringify({ jsonrpc: '2.0', id: request.id, result }));
    });
    await expect(probeKodi('http://pi:8080/jsonrpc', fetchImpl as typeof fetch)).resolves.toBe(
      'Kodi 21.2',
    );
  });

  it('rejects when Kodi is unreachable', async () => {
    const fetchImpl = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));
    await expect(probeKodi('http://pi:8080/jsonrpc', fetchImpl)).rejects.toThrow();
  });
});
