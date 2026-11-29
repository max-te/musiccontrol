import type { ConnectionOverrides } from '../lib/connection/endpoints';

export type OverridesForm = { host: string; httpPort: string; wsPort: string };

export function formFromOverrides(overrides: ConnectionOverrides): OverridesForm {
  return {
    host: overrides.host ?? '',
    httpPort: overrides.httpPort?.toString() ?? '',
    wsPort: overrides.wsPort?.toString() ?? '',
  };
}

function parsePort(raw: string): number | null | 'invalid' {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (!/^\d+$/.test(trimmed)) return 'invalid';
  const port = Number(trimmed);
  return port >= 1 && port <= 65535 ? port : 'invalid';
}

export function overridesFromForm(
  form: OverridesForm,
): { ok: true; value: ConnectionOverrides } | { ok: false; field: 'httpPort' | 'wsPort' } {
  const value: ConnectionOverrides = {};
  const host = form.host.trim();
  if (host) value.host = host;
  const httpPort = parsePort(form.httpPort);
  if (httpPort === 'invalid') return { ok: false, field: 'httpPort' };
  if (httpPort !== null) value.httpPort = httpPort;
  const wsPort = parsePort(form.wsPort);
  if (wsPort === 'invalid') return { ok: false, field: 'wsPort' };
  if (wsPort !== null) value.wsPort = wsPort;
  return { ok: true, value };
}
