import { TransportError } from './errors';
import type { Transport } from './types';

const PING = JSON.stringify({ jsonrpc: '2.0', id: 0, method: 'JSONRPC.Ping' });

export class HttpTransport implements Transport {
  readonly kind = 'http' as const;
  onMessage: ((data: string) => void) | null = null;
  onClose: ((error?: Error) => void) | null = null;

  readonly #url: string;
  readonly #fetch: typeof fetch;
  #open = false;

  constructor(url: string, options: { fetchImpl?: typeof fetch } = {}) {
    this.#url = url;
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
  }

  async #post(body: string): Promise<string> {
    let response: Response;
    try {
      response = await this.#fetch(this.#url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body,
      });
    } catch (cause) {
      const error = new TransportError(`HTTP request failed: ${this.#url}`, { cause });
      if (this.#open) {
        this.#open = false;
        this.onClose?.(error);
      }
      throw error;
    }
    if (!response.ok) throw new TransportError(`HTTP ${response.status} from ${this.#url}`);
    return response.text();
  }
}
