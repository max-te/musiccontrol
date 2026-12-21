import type { Connection } from '../connection/connection.svelte';
import type { Gate } from '../live-resource.svelte';

type ConnectionState = Pick<Connection, 'status' | 'mode'> & {
  readonly parked?: boolean;
};

/** Playlists need the helper's replies, which reach the app only over WebSocket. */
export function playlistsUnsupported(connection: ConnectionState): boolean {
  return connection.mode === 'http' && !connection.parked;
}

export function canEditPlaylists(connection: ConnectionState): boolean {
  return connection.status === 'connected' && connection.mode === 'websocket';
}

/** The app gate, narrowed to WebSocket: the helper's replies reach the app only that way. */
export function helperGate(gate: Gate, connection: ConnectionState): Gate {
  return {
    get open() {
      return gate.open && canEditPlaylists(connection);
    },
    onOpen: (listener) => gate.onOpen(listener),
  };
}
