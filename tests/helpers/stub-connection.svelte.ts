import type { ConnectionStatus } from '../../src/lib/connection/connection.svelte';
import type { TransportKind } from '../../src/lib/kodi/rpc/types';

/** Reactive stand-in for the connection, so a screen sees it drop. */
export class StubConnection {
  status = $state<ConnectionStatus>('connected');
  mode = $state<TransportKind | null>('websocket');
}
