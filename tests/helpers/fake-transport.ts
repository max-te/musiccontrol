import { TransportError } from '../../src/lib/kodi/rpc/errors';
import type { Transport, TransportKind } from '../../src/lib/kodi/rpc/types';

export type SentMessage = { jsonrpc: '2.0'; id: number; method: string; params?: unknown };

export class FakeTransport implements Transport {
  readonly kind: TransportKind;
  onMessage: ((data: string) => void) | null = null;
  onClose: ((error?: Error) => void) | null = null;
  readonly sent: SentMessage[] = [];
  connectResult: 'ok' | Error = 'ok';
  failSend = false;
  /** When set, connect() waits for this gate before applying connectResult. */
  gate: { promise: Promise<void>; resolve: () => void; reject: (error: Error) => void } | null =
    null;
  closed = false;
  /** Return a result to auto-reply to a request, or undefined to leave it unanswered. */
  autoRespond: ((message: SentMessage) => unknown) | null = null;

  constructor(kind: TransportKind = 'websocket') {
    this.kind = kind;
  }

  /** Make connect() pending until the returned handle resolves or rejects it. */
  holdConnect() {
    let resolve!: () => void;
    let reject!: (error: Error) => void;
    const promise = new Promise<void>((res, rej) => {
      resolve = res;
      reject = rej;
    });
    this.gate = { promise, resolve, reject };
    return this.gate;
  }

  async connect(): Promise<void> {
    if (this.gate) await this.gate.promise;
    if (this.connectResult !== 'ok') throw this.connectResult;
  }

  async send(payload: string): Promise<void> {
    if (this.failSend) throw new TransportError('fake send failure');
    const message = JSON.parse(payload) as SentMessage;
    this.sent.push(message);
    const result = this.autoRespond?.(message);
    if (result !== undefined) queueMicrotask(() => this.respond(message.id, result));
  }

  close(): void {
    this.closed = true;
  }

  lastSent(): SentMessage {
    const last = this.sent.at(-1);
    if (!last) throw new Error('nothing sent');
    return last;
  }

  respond(id: number, result: unknown): void {
    this.onMessage?.(JSON.stringify({ jsonrpc: '2.0', id, result }));
  }

  respondError(id: number, code: number, message: string): void {
    this.onMessage?.(JSON.stringify({ jsonrpc: '2.0', id, error: { code, message } }));
  }

  notify(method: string, data: unknown): void {
    this.onMessage?.(JSON.stringify({ jsonrpc: '2.0', method, params: { data, sender: 'xbmc' } }));
  }

  raw(text: string): void {
    this.onMessage?.(text);
  }

  /** Simulate an unexpected connection loss. */
  drop(error: Error = new TransportError('fake drop')): void {
    this.onClose?.(error);
  }
}
