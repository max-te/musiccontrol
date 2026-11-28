import type { ConnectionOverrides } from './endpoints';

export const CONNECTION_STORAGE_KEY = 'mc.connection';

function isPort(value: unknown): value is number {
  return Number.isInteger(value) && (value as number) >= 1 && (value as number) <= 65535;
}

export function loadOverrides(storage: Storage): ConnectionOverrides {
  let raw: unknown;
  try {
    raw = JSON.parse(storage.getItem(CONNECTION_STORAGE_KEY) ?? '{}');
  } catch {
    return {};
  }
  if (typeof raw !== 'object' || raw === null) return {};
  const value = raw as Record<string, unknown>;
  const overrides: ConnectionOverrides = {};
  if (typeof value.host === 'string' && value.host.trim()) overrides.host = value.host.trim();
  if (isPort(value.httpPort)) overrides.httpPort = value.httpPort;
  if (isPort(value.wsPort)) overrides.wsPort = value.wsPort;
  return overrides;
}

export function saveOverrides(storage: Storage, overrides: ConnectionOverrides): void {
  if (Object.keys(overrides).length === 0) storage.removeItem(CONNECTION_STORAGE_KEY);
  else storage.setItem(CONNECTION_STORAGE_KEY, JSON.stringify(overrides));
}
