import { TransportError } from './errors';
import type { Transport } from './types';

const PING = JSON.stringify({ jsonrpc: '2.0', id: 0, method: 'JSONRPC.Ping' });

export class HttpTransport implements Transport {
  readonly kind = 'http' as const;
  onMessage: ((data: string) => void) | null = null;
  onClose: ((error?: Error) => void) | null = null;

  readonly #url: string;
  readonly #fetch: typeof fetch;
  readonly #timeoutMs: number;
  readonly #inFlight = new Set<AbortController>();
  #open = false;

  constructor(url: string, options: { fetchImpl?: typeof fetch; requestTimeoutMs?: number } = {}) {
    this.#url = url;
    this.#timeoutMs = options.requestTimeoutMs ?? 4000;
    this.#fetch = options.fetchImpl ?? globalThis.fetch.bind(globalThis);
  }

  async connect(): Promise<void> {
    await this.#post(PING);
    this.#open = true;
  }

  async send(payload: string): Promise<void> {
    if (!this.#open) throw new TransportError('HTTP transport closed');
    const text = await this.#post(payload);
    this.onMessage?.(text);
  }

  close(): void {
    this.#open = false;
    for (const controller of this.#inFlight) {
      controller.abort(new Error(`HTTP transport closed: ${this.#url}`));
    }
    this.#inFlight.clear();
  }

  async #post(body: string): Promise<string> {
    const controller = new AbortController();
    this.#inFlight.add(controller);
    const timer = setTimeout(
      () => controller.abort(new Error(`HTTP request timed out after ${this.#timeoutMs} ms`)),
      this.#timeoutMs,
    );
    let response: Response;
    try {
      response = await this.#fetch(this.#url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body,
        signal: controller.signal,
      });
    } catch (cause) {
      clearTimeout(timer);
      this.#inFlight.delete(controller);
      const error = new TransportError(`HTTP request failed: ${this.#url}`, { cause });
      if (this.#open) {
        this.#open = false;
        this.onClose?.(error);
      }
      throw error;
    }
    try {
      if (!response.ok) throw new TransportError(`HTTP ${response.status} from ${this.#url}`);
      return await response.text();
    } finally {
      clearTimeout(timer);
      this.#inFlight.delete(controller);
    }
  }
}
