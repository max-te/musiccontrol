import type { Connection } from '../connection/connection.svelte';

type ConnectionState = Pick<Connection, 'status' | 'mode'>;

/** Playlists need the helper's replies, which reach the app only over WebSocket. */
export function playlistsUnsupported(connection: ConnectionState): boolean {
  return connection.mode === 'http';
}

export function canEditPlaylists(connection: ConnectionState): boolean {
  return connection.status === 'connected' && connection.mode === 'websocket';
}
