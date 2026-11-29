export type ConnectionOverrides = { host?: string; httpPort?: number; wsPort?: number };
export type Endpoints = { httpBase: string; httpRpcUrl: string; wsRpcUrl: string };

export const DEFAULT_HTTP_PORT = 8080;
export const DEFAULT_WS_PORT = 9090;

type PageLocation = { protocol: string; hostname: string; host: string };

/**
 * Without a host override the app talks to the server that served it (Kodi itself in production,
 * the Vite proxy in dev). With a host override it talks to that Kodi directly.
 */
export function resolveEndpoints(
  location: PageLocation,
  overrides: ConnectionOverrides,
  dev: boolean,
): Endpoints {
  const host = overrides.host?.trim();
  if (!host && dev) {
    const wsScheme = location.protocol === 'https:' ? 'wss' : 'ws';
    return {
      httpBase: '',
      httpRpcUrl: '/jsonrpc',
      wsRpcUrl: `${wsScheme}://${location.host}/kodi-ws`,
    };
  }
  const hostname = host || location.hostname;
  const httpBase = host ? `http://${host}:${overrides.httpPort ?? DEFAULT_HTTP_PORT}` : '';
  return {
    httpBase,
    httpRpcUrl: `${httpBase}/jsonrpc`,
    wsRpcUrl: `ws://${hostname}:${overrides.wsPort ?? DEFAULT_WS_PORT}/jsonrpc`,
  };
}
