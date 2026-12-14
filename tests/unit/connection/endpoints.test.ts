import { describe, expect, it } from 'vite-plus/test';
import { resolveEndpoints } from '../../../src/lib/connection/endpoints';

const kodiPage = { protocol: 'http:', hostname: '192.168.1.20', host: '192.168.1.20:8080' };
const devPage = { protocol: 'http:', hostname: 'localhost', host: 'localhost:5173' };

describe('resolveEndpoints', () => {
  it('uses the page origin for HTTP and port 9090 for WebSocket when served by Kodi', () => {
    expect(resolveEndpoints(kodiPage, {}, false)).toEqual({
      httpBase: '',
      httpRpcUrl: '/jsonrpc',
      wsRpcUrl: 'ws://192.168.1.20:9090/jsonrpc',
    });
  });

  it('honours a WebSocket port override', () => {
    expect(resolveEndpoints(kodiPage, { wsPort: 9999 }, false).wsRpcUrl).toBe(
      'ws://192.168.1.20:9999/jsonrpc',
    );
  });

  it('routes everything through the Vite proxy in dev without a host override', () => {
    expect(resolveEndpoints(devPage, {}, true)).toEqual({
      httpBase: '',
      httpRpcUrl: '/jsonrpc',
      wsRpcUrl: 'ws://localhost:5173/kodi-ws',
    });
  });

  it('targets an explicit host directly, in dev and prod', () => {
    const expected = {
      httpBase: 'http://kodi.local:8081',
      httpRpcUrl: 'http://kodi.local:8081/jsonrpc',
      wsRpcUrl: 'ws://kodi.local:9091/jsonrpc',
    };
    const overrides = { host: ' kodi.local ', httpPort: 8081, wsPort: 9091 };
    expect(resolveEndpoints(devPage, overrides, true)).toEqual(expected);
    expect(resolveEndpoints(kodiPage, overrides, false)).toEqual(expected);
  });

  it('defaults the HTTP port to 8080 for an explicit host', () => {
    expect(resolveEndpoints(kodiPage, { host: 'pi' }, false).httpBase).toBe('http://pi:8080');
  });
});
