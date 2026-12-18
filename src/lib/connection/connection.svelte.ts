import { JsonRpcClient } from '../kodi/rpc/client';
import type { Transport, TransportKind } from '../kodi/rpc/types';
import type { Endpoints } from './endpoints';

export type ConnectionStatus = 'connecting' | 'connected' | 'reconnecting' | 'offline';

export interface TransportFactory {
  websocket(url: string): Transport;
  http(url: string): Transport;
}

/** `fresh`: a newly adopted transport (connect, reconnect, upgrade), so notifications may have been missed. */
export interface ConnectedInfo {
  fresh: boolean;
}

export const OFFLINE_AFTER_MS = 30_000;
export const WS_UPGRADE_INTERVAL_MS = 30_000;
export const ALIVE_CHECK_TIMEOUT_MS = 2_000;
/**
 * Kodi 22 stops answering every WebSocket client once one client stops reading
 * (xbmc/xbmc#31347). The heartbeat detects that, so the connection falls back to HTTP.
 * Kodi 21 keeps answering and only stops sending notifications, so the heartbeat
 * does not detect it there.
 */
export const HEARTBEAT_INTERVAL_MS = 15_000;
/**
 * Equals the RPC call timeout, because Kodi answers requests one at a time
 * and a ping may wait behind a slow call.
 */
export const HEARTBEAT_TIMEOUT_MS = 8_000;

export function backoffDelay(attempt: number): number {
  return Math.min(500 * 2 ** attempt, 10_000);
}

export class Connection {
  status = $state<ConnectionStatus>('connecting');
  mode = $state<TransportKind | null>(null);
  readonly client: JsonRpcClient;

  readonly #endpoints: Endpoints;
  readonly #factory: TransportFactory;
  // Plain Set on purpose: listeners are not rendered state.
  // eslint-disable-next-line svelte/prefer-svelte-reactivity
  readonly #listeners = new Set<(info: ConnectedInfo) => void>();
  #transport: Transport | null = null;
  #attempt = 0;
  #lostAt: number | null = null;
  #retryTimer: ReturnType<typeof setTimeout> | undefined;
  #upgradeTimer: ReturnType<typeof setTimeout> | undefined;
  #heartbeatTimer: ReturnType<typeof setTimeout> | undefined;
  #candidate: Transport | null = null;
  #connecting = false;
  #stopped = false;
  #background = false;

  constructor(options: {
    endpoints: Endpoints;
    transports: TransportFactory;
    client?: JsonRpcClient;
  }) {
    this.#endpoints = options.endpoints;
    this.#factory = options.transports;
    this.client = options.client ?? new JsonRpcClient();
  }

  start(): void {
    this.#stopped = false;
    if (this.#transport || this.#connecting || this.#retryTimer !== undefined) return;
    void this.#connect();
  }

  stop(): void {
    this.#stopped = true;
    clearTimeout(this.#retryTimer);
    clearTimeout(this.#upgradeTimer);
    clearTimeout(this.#heartbeatTimer);
    this.#retryTimer = undefined;
    this.#attempt = 0;
    this.#lostAt = null;
    const candidate = this.#candidate;
    this.#candidate = null;
    candidate?.close();
    const transport = this.#transport;
    this.#transport = null;
    if (transport) {
      transport.onClose = null;
      transport.close();
    }
    this.client.detach();
    this.mode = null;
  }

  onConnected(listener: (info: ConnectedInfo) => void): () => void {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  }

  retryNow(): void {
    if (this.#stopped || this.#transport) return;
    clearTimeout(this.#retryTimer);
    this.#retryTimer = undefined;
    void this.#connect();
  }

  /** Verify a possibly stale connection (e.g. after iOS resumed the page) and resync listeners. */
  async checkAlive(): Promise<void> {
    const transport = this.#transport;
    if (!transport) {
      this.retryNow();
      return;
    }
    if (await this.#keepIfResponsive(transport, ALIVE_CHECK_TIMEOUT_MS))
      this.#notify({ fresh: false });
  }

  /**
   * Switches to HTTP while the page is hidden. A frozen page cannot read its WebSocket,
   * and Kodi 21 and 22 then stop notifying every WebSocket client (xbmc/xbmc#31347).
   */
  enterBackground(): void {
    this.#background = true;
    clearTimeout(this.#upgradeTimer);
    const transport = this.#transport;
    if (transport?.kind !== 'websocket') return;
    transport.onClose = null;
    transport.close();
    this.#lost(transport);
    this.retryNow();
  }

  /** Returns to WebSocket when possible, otherwise verifies the connection as checkAlive() does. */
  async enterForeground(): Promise<void> {
    this.#background = false;
    if (this.#transport?.kind === 'http' && (await this.#tryUpgrade())) return;
    await this.checkAlive();
  }

  /** Pings the transport and reconnects if it does not answer in time. Returns true when kept. */
  async #keepIfResponsive(transport: Transport, timeoutMs: number): Promise<boolean> {
    const alive = await this.#ping(timeoutMs);
    if (this.#transport !== transport) return false;
    if (!alive) {
      transport.onClose = null;
      transport.close();
      this.#lost(transport);
      this.retryNow();
    }
    return alive;
  }

  async #ping(timeoutMs: number): Promise<boolean> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<boolean>((resolve) => {
      timer = setTimeout(() => resolve(false), timeoutMs);
    });
    const ping = this.client.call('JSONRPC.Ping').then(
      () => true,
      () => false,
    );
    try {
      return await Promise.race([ping, timeout]);
    } finally {
      clearTimeout(timer);
    }
  }

  async #connect(): Promise<void> {
    if (this.#connecting || this.#stopped) return;
    this.#connecting = true;
    try {
      const transport = await this.#open();
      if (this.#stopped) {
        transport?.close();
        return;
      }
      if (transport) this.#adopt(transport);
      else this.#failed();
    } finally {
      this.#connecting = false;
    }
  }

  async #open(): Promise<Transport | null> {
    const candidates = [
      ...(this.#background ? [] : [() => this.#factory.websocket(this.#endpoints.wsRpcUrl)]),
      () => this.#factory.http(this.#endpoints.httpRpcUrl),
    ];
    for (const create of candidates) {
      if (this.#stopped) return null;
      const transport = create();
      this.#candidate = transport;
      try {
        await transport.connect();
        if (this.#candidate !== transport) {
          transport.close();
          return null;
        }
        this.#candidate = null;
        if (this.#background && transport.kind === 'websocket') {
          transport.close();
          continue;
        }
        return transport;
      } catch {
        transport.close();
        if (this.#candidate === transport) this.#candidate = null;
      }
    }
    return null;
  }

  #adopt(transport: Transport): void {
    this.#transport = transport;
    this.client.attach(transport);
    transport.onClose = () => this.#lost(transport);
    this.#attempt = 0;
    this.#lostAt = null;
    this.mode = transport.kind;
    this.status = 'connected';
    if (transport.kind === 'http') this.#scheduleUpgrade();
    else this.#scheduleHeartbeat();
    this.#notify({ fresh: true });
  }

  #lost(transport: Transport): void {
    if (this.#transport !== transport) return;
    this.#transport = null;
    this.client.detach();
    this.mode = null;
    clearTimeout(this.#upgradeTimer);
    clearTimeout(this.#heartbeatTimer);
    this.#lostAt = Date.now();
    this.#attempt = 0;
    this.#failed();
  }

  #failed(): void {
    this.#lostAt ??= Date.now();
    this.status = Date.now() - this.#lostAt >= OFFLINE_AFTER_MS ? 'offline' : 'reconnecting';
    const delay = backoffDelay(this.#attempt);
    this.#attempt += 1;
    clearTimeout(this.#retryTimer);
    this.#retryTimer = setTimeout(() => {
      this.#retryTimer = undefined;
      void this.#connect();
    }, delay);
  }

  #scheduleUpgrade(): void {
    clearTimeout(this.#upgradeTimer);
    if (this.#background) return;
    this.#upgradeTimer = setTimeout(() => void this.#tryUpgrade(), WS_UPGRADE_INTERVAL_MS);
  }

  /** Returns true when the WebSocket replaced the HTTP transport. */
  async #tryUpgrade(): Promise<boolean> {
    const current = this.#transport;
    if (!current || current.kind !== 'http' || this.#stopped) return false;
    clearTimeout(this.#upgradeTimer);
    const socket = this.#factory.websocket(this.#endpoints.wsRpcUrl);
    try {
      await socket.connect();
    } catch {
      socket.close();
      this.#scheduleUpgrade();
      return false;
    }
    if (this.#transport !== current || this.#stopped || this.#background) {
      socket.close();
      return false;
    }
    current.onClose = null;
    current.close();
    this.#adopt(socket);
    return true;
  }

  #scheduleHeartbeat(): void {
    clearTimeout(this.#heartbeatTimer);
    this.#heartbeatTimer = setTimeout(() => void this.#beat(), HEARTBEAT_INTERVAL_MS);
  }

  async #beat(): Promise<void> {
    const transport = this.#transport;
    if (transport?.kind !== 'websocket') return;
    if (await this.#keepIfResponsive(transport, HEARTBEAT_TIMEOUT_MS)) this.#scheduleHeartbeat();
  }

  #notify(info: ConnectedInfo): void {
    for (const listener of this.#listeners) {
      try {
        listener(info);
      } catch (error) {
        console.error('Connection listener failed', error);
      }
    }
  }
}
