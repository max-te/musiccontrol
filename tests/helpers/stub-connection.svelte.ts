import type { ConnectedInfo, ConnectionStatus } from '../../src/lib/connection/connection.svelte';
import type { TransportKind } from '../../src/lib/kodi/rpc/types';

/** Reactive stand-in for the connection, so a screen sees it drop. */
export class StubConnection {
  status = $state<ConnectionStatus>('connected');
  mode = $state<TransportKind | null>('websocket');
  parked = $state(false);
  // Plain Set on purpose: listeners are not rendered state.
  // eslint-disable-next-line svelte/prefer-svelte-reactivity
  readonly #listeners = new Set<(info: ConnectedInfo) => void>();

  onConnected(listener: (info: ConnectedInfo) => void): () => void {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  }

  /** Connects and tells the listeners, like a real (re)connect. */
  connect(): void {
    this.status = 'connected';
    for (const listener of this.#listeners) listener({ fresh: false });
  }

  /** Drops the connection. */
  drop(): void {
    this.status = 'reconnecting';
  }
}
