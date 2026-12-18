import type { RpcCaller } from '../../src/lib/kodi/rpc/types';

/** A fixed value, or a function of the call params that returns one. */
type Responder = unknown;

/** In-memory RpcCaller: scripted responses per method, recorded calls, emit() for notifications. */
export class FakeRpc implements RpcCaller {
  readonly calls: Array<{ method: string; params?: Record<string, unknown> }> = [];
  readonly #responders = new Map<string, Responder>();
  readonly #handlers = new Map<string, Set<(data: unknown, sender?: string) => void>>();

  respond(method: string, responder: Responder): this {
    this.#responders.set(method, responder);
    return this;
  }

  async call<T>(method: string, params?: Record<string, unknown>): Promise<T> {
    this.calls.push(params === undefined ? { method } : { method, params });
    if (!this.#responders.has(method)) throw new Error(`FakeRpc: no responder for ${method}`);
    const responder = this.#responders.get(method);
    const result = typeof responder === 'function' ? await responder(params) : responder;
    return result as T;
  }

  on(method: string, handler: (data: unknown, sender?: string) => void): () => void {
    let set = this.#handlers.get(method);
    if (!set) {
      set = new Set();
      this.#handlers.set(method, set);
    }
    set.add(handler);
    return () => set.delete(handler);
  }

  /** Calls handlers like JsonRpcClient: `params.data`, then `params.sender`. */
  emit(method: string, data: unknown, sender = 'xbmc'): void {
    for (const handler of this.#handlers.get(method) ?? []) handler(data, sender);
  }

  /** How many handlers are subscribed to `method`. */
  handlerCount(method: string): number {
    return this.#handlers.get(method)?.size ?? 0;
  }

  methods(): string[] {
    return this.calls.map((c) => c.method);
  }

  reset(): void {
    this.calls.length = 0;
  }
}
