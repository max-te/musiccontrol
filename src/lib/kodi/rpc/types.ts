export type TransportKind = 'websocket' | 'http';

/**
 * A message pipe to Kodi. Responses AND notifications arrive through onMessage.
 * close() is an intentional shutdown and must not invoke onClose;
 * onClose signals an unexpected loss of the connection.
 */
export interface Transport {
  readonly kind: TransportKind;
  connect(): Promise<void>;
  send(payload: string): Promise<void>; // rejects with TransportError on failure
  close(): void;
  onMessage: ((data: string) => void) | null;
  onClose: ((error?: Error) => void) | null; // unexpected loss only
}

export interface RpcCaller {
  call<T = unknown>(method: string, params?: Record<string, unknown>): Promise<T>;
  on(method: string, handler: (data: unknown, sender?: string) => void): () => void;
}
