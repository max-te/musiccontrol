import { TransportError } from './errors';
import type { Transport } from './types';

const OPEN = 1;

export class WebSocketTransport implements Transport {
  readonly kind = 'websocket' as const;
  onMessage: ((data: string) => void) | null = null;
  onClose: ((error?: Error) => void) | null = null;

  readonly #url: string;
  readonly #connectTimeoutMs: number;
  readonly #WebSocketImpl: typeof WebSocket;
  #socket: WebSocket | null = null;
  #abortConnect: (() => void) | null = null;

  constructor(
    url: string,
    options: { connectTimeoutMs?: number; WebSocketImpl?: typeof WebSocket } = {},
  ) {
    this.#url = url;
    this.#connectTimeoutMs = options.connectTimeoutMs ?? 4000;
    this.#WebSocketImpl = options.WebSocketImpl ?? WebSocket;
  }

  connect(): Promise<void> {
    return new Promise((resolve, reject) => {
      const socket = new this.#WebSocketImpl(this.#url);
      let opened = false;
      const detach = () => {
        clearTimeout(timer);
        socket.onopen = null;
        socket.onmessage = null;
        socket.onerror = null;
        socket.onclose = null;
      };
      const timer = setTimeout(() => {
        this.#abortConnect = null;
        detach();
        socket.close();
        reject(new TransportError(`WebSocket connect timeout: ${this.#url}`));
      }, this.#connectTimeoutMs);

      this.#abortConnect = () => {
        this.#abortConnect = null;
        detach();
        socket.close();
        reject(new TransportError(`WebSocket connect aborted: ${this.#url}`));
      };

      socket.onopen = () => {
        opened = true;
        clearTimeout(timer);
        this.#abortConnect = null;
        this.#socket = socket;
        resolve();
      };
      socket.onmessage = (event: MessageEvent) => {
        if (typeof event.data === 'string') this.onMessage?.(event.data);
      };
      socket.onerror = () => {
        if (!opened) {
          clearTimeout(timer);
          this.#abortConnect = null;
          reject(new TransportError(`WebSocket connect failed: ${this.#url}`));
        }
      };
      socket.onclose = (event: CloseEvent) => {
        clearTimeout(timer);
        if (!opened) {
          this.#abortConnect = null;
          reject(new TransportError(`WebSocket closed before open: ${this.#url}`));
          return;
        }
        this.#socket = null;
        this.onClose?.(new TransportError(`WebSocket closed (${event.code})`));
      };
    });
  }

  async send(payload: string): Promise<void> {
    const socket = this.#socket;
    if (!socket || socket.readyState !== OPEN) throw new TransportError('WebSocket not open');
    socket.send(payload);
  }

  close(): void {
    const abortConnect = this.#abortConnect;
    if (abortConnect) {
      abortConnect();
      return;
    }
    const socket = this.#socket;
    this.#socket = null;
    if (socket) {
      socket.onclose = null;
      socket.onmessage = null;
      socket.close();
    }
  }
}
