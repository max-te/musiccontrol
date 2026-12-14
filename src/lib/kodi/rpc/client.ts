import { KodiRpcError, RpcTimeoutError, TransportError } from './errors';
import type { RpcCaller, Transport, TransportKind } from './types';

type Pending = {
  method: string;
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
};

type Handler = (data: unknown, sender?: string) => void;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

export class JsonRpcClient implements RpcCaller {
  readonly #timeoutMs: number;
  #transport: Transport | null = null;
  #nextId = 1;
  readonly #pending = new Map<number, Pending>();
  readonly #handlers = new Map<string, Set<Handler>>();

  constructor(options: { timeoutMs?: number } = {}) {
    this.#timeoutMs = options.timeoutMs ?? 8000;
  }

  get transportKind(): TransportKind | null {
    return this.#transport?.kind ?? null;
  }

  attach(transport: Transport): void {
    this.detach(new TransportError('Transport replaced'));
    this.#transport = transport;
    transport.onMessage = (data) => this.#handleMessage(data);
  }

  detach(reason: Error = new TransportError('Disconnected')): void {
    if (this.#transport) {
      this.#transport.onMessage = null;
      this.#transport = null;
    }
    for (const pending of this.#pending.values()) {
      clearTimeout(pending.timer);
      pending.reject(reason);
    }
    this.#pending.clear();
  }

  call<T = unknown>(method: string, params?: Record<string, unknown>): Promise<T> {
    const transport = this.#transport;
    if (!transport) return Promise.reject(new TransportError(`${method}: not connected`));

    const id = this.#nextId++;
    const request =
      params === undefined
        ? { jsonrpc: '2.0', id, method }
        : { jsonrpc: '2.0', id, method, params };

    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.#pending.delete(id);
        reject(new RpcTimeoutError(method, this.#timeoutMs));
      }, this.#timeoutMs);
      this.#pending.set(id, {
        method,
        resolve: resolve as (value: unknown) => void,
        reject,
        timer,
      });

      transport.send(JSON.stringify(request)).catch((cause: unknown) => {
        const pending = this.#pending.get(id);
        if (!pending) return;
        clearTimeout(pending.timer);
        this.#pending.delete(id);
        reject(
          cause instanceof TransportError
            ? cause
            : new TransportError(`${method}: send failed`, { cause }),
        );
      });
    });
  }

  on(method: string, handler: Handler): () => void {
    let set = this.#handlers.get(method);
    if (!set) {
      set = new Set();
      this.#handlers.set(method, set);
    }
    set.add(handler);
    return () => {
      set.delete(handler);
    };
  }

  #handleMessage(data: string): void {
    let message: unknown;
    try {
      message = JSON.parse(data);
    } catch {
      console.warn('Kodi: ignoring unparseable message', data);
      return;
    }
    if (!isRecord(message)) return;

    if (typeof message.id === 'number') {
      const pending = this.#pending.get(message.id);
      if (!pending) return;
      clearTimeout(pending.timer);
      this.#pending.delete(message.id);
      if (isRecord(message.error)) {
        const { code, message: text, data: errorData } = message.error;
        pending.reject(
          new KodiRpcError(
            pending.method,
            typeof code === 'number' ? code : 0,
            typeof text === 'string' ? text : 'Unknown error',
            errorData,
          ),
        );
      } else {
        pending.resolve(message.result);
      }
      return;
    }

    if (typeof message.method === 'string') {
      const params = isRecord(message.params) ? message.params : {};
      const payload = 'data' in params ? params.data : null;
      const sender = typeof params.sender === 'string' ? params.sender : undefined;
      for (const handler of this.#handlers.get(message.method) ?? []) {
        try {
          handler(payload, sender);
        } catch (error) {
          console.error(`Kodi: handler for ${message.method} failed`, error);
        }
      }
    }
  }
}
