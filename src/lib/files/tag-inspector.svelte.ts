import { untrack } from 'svelte';
import { SvelteMap, SvelteSet } from 'svelte/reactivity';
import type { KodiApi } from '../kodi/api/api';
import {
  MUSICCONTROL_ADDON_ID,
  type FolderExclusionReason,
  type TagReport,
} from '../kodi/api/types';

export type {
  FolderExclusionReason,
  TagContainer,
  TagFields,
  TagIssue,
  TagReport,
} from '../kodi/api/types';

export const TAG_REQUEST_TIMEOUT_MS = 10_000;
/** Kodi closes the WebSocket on requests above roughly 64 KB. */
export const TAG_MAX_REQUEST_BYTES = 60_000;
/** Room reserved for the JSON-RPC envelope, command name, and request id. */
const REQUEST_OVERHEAD_BYTES = 200;

type ConnectionState = {
  readonly status: string;
  readonly mode: string | null;
};

type Options = {
  connection: ConnectionState;
  timeoutMs?: number;
  requestId?: () => string;
};

/** Requests server-side tag inspection over the addon's WebSocket push channel. */
export class TagInspector {
  readonly #api: KodiApi;
  readonly #connection: ConnectionState;
  readonly #timeoutMs: number;
  readonly #requestId: () => string;
  readonly #reports = new SvelteMap<string, TagReport>();
  readonly #pending = new SvelteSet<string>();
  readonly #folderReasons = new SvelteMap<string, FolderExclusionReason | null>();
  readonly #folderPending = new SvelteSet<string>();
  // Plain Set on purpose: active cancellers are not rendered state.
  // eslint-disable-next-line svelte/prefer-svelte-reactivity
  readonly #active = new Set<() => void>();
  #epoch = 0;

  constructor(api: KodiApi, options: Options) {
    this.#api = api;
    this.#connection = options.connection;
    this.#timeoutMs = options.timeoutMs ?? TAG_REQUEST_TIMEOUT_MS;
    this.#requestId = options.requestId ?? randomRequestId;
  }

  get available(): boolean {
    return this.#connection.status === 'connected' && this.#connection.mode === 'websocket';
  }

  get inspectingCount(): number {
    return this.#pending.size;
  }

  reportFor(file: string): TagReport | undefined {
    return this.#reports.get(file);
  }

  isInspecting(file: string): boolean {
    return this.#pending.has(file);
  }

  folderReasonFor(folder: string): FolderExclusionReason | null | undefined {
    return this.#folderReasons.get(folder);
  }

  /** Checks folder-level exclusion / scan-table status in one call with zero audio I/O. */
  checkFolder(folder: string, options?: { force?: boolean }): Promise<void> {
    if (!this.available || !folder) return Promise.resolve();
    const force = options?.force ?? false;
    const shouldCheck = untrack(() => {
      if (!force && this.#folderReasons.has(folder)) return false;
      if (this.#folderPending.has(folder)) return false;
      this.#folderPending.add(folder);
      return true;
    });
    if (!shouldCheck) return Promise.resolve();

    const epoch = this.#epoch;
    const request = this.#requestId();
    const params = ['check_folder', request, encodeArgument(folder)];
    return new Promise<void>((resolve) => {
      let settled = false;
      const timer = setTimeout(() => finish(true), this.#timeoutMs);
      let unsubscribe: () => void = () => {};
      const cancel = () => finish(false);
      const finish = (clearPending: boolean) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        unsubscribe();
        this.#active.delete(cancel);
        if (clearPending && epoch === this.#epoch) {
          this.#folderPending.delete(folder);
        }
        resolve();
      };
      unsubscribe = this.#api.on('Other.tags', (reply, sender) => {
        if (settled || sender !== MUSICCONTROL_ADDON_ID || reply.request !== request) return;
        if (epoch !== this.#epoch) {
          finish(false);
          return;
        }
        if ('partial' in reply) return;
        if (reply.ok && 'reason' in reply) {
          this.#folderReasons.set(folder, reply.reason);
        }
        finish(true);
      });
      if (settled) return;
      this.#active.add(cancel);
      this.#api.executeAddon(MUSICCONTROL_ADDON_ID, params).catch(() => finish(true));
    });
  }

  /** Inspects uncached, non-pending files in chunked addon requests; never rejects. */
  async inspect(files: readonly string[], options?: { force?: boolean }): Promise<void> {
    if (!this.available) return;
    const force = options?.force ?? false;
    const toInspect = untrack(() => {
      const pending: string[] = [];
      // Local deduplication set; never read by reactive UI.
      // eslint-disable-next-line svelte/prefer-svelte-reactivity
      const seen = new Set<string>();
      for (const file of files) {
        if (seen.has(file)) continue;
        seen.add(file);
        if (!force && this.#reports.has(file)) continue;
        if (this.#pending.has(file)) continue;
        pending.push(file);
      }
      for (const file of pending) this.#pending.add(file);
      return pending;
    });
    if (toInspect.length === 0) return;

    const epoch = this.#epoch;
    for (const batch of chunkFiles(toInspect)) {
      if (epoch !== this.#epoch) return;
      await this.#inspectChunk(batch, epoch);
    }
  }

  /** Drops cached reports and pending markers, cancelling in-flight requests. */
  clear(): void {
    this.#epoch += 1;
    this.#reports.clear();
    this.#pending.clear();
    this.#folderReasons.clear();
    this.#folderPending.clear();
    const cancels = [...this.#active];
    this.#active.clear();
    for (const cancel of cancels) cancel();
  }

  #inspectChunk(files: readonly string[], epoch: number): Promise<void> {
    const request = this.#requestId();
    const params = ['inspect_tags', request, ...files.map(encodeArgument)];
    return new Promise<void>((resolve) => {
      let settled = false;
      let timer: ReturnType<typeof setTimeout> | undefined;
      let unsubscribe: () => void = () => {};
      const cancel = () => finish(false);
      const finish = (clearFilePending: boolean) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        unsubscribe();
        this.#active.delete(cancel);
        if (clearFilePending && epoch === this.#epoch) {
          for (const file of files) this.#pending.delete(file);
        }
        resolve();
      };
      const restartTimer = () => {
        clearTimeout(timer);
        timer = setTimeout(() => finish(true), this.#timeoutMs);
      };
      // Subscribe before sending so a fast reply is not missed.
      unsubscribe = this.#api.on('Other.tags', (reply, sender) => {
        if (settled || sender !== MUSICCONTROL_ADDON_ID || reply.request !== request) return;
        if (epoch !== this.#epoch) {
          finish(false);
          return;
        }
        if ('partial' in reply) {
          restartTimer();
          for (const report of reply.results) {
            this.#reports.set(report.file, report);
            this.#pending.delete(report.file);
          }
          return;
        }
        if (reply.ok && 'results' in reply) {
          for (const report of reply.results) {
            this.#reports.set(report.file, report);
          }
        }
        finish(true);
      });
      if (settled) return;
      this.#active.add(cancel);
      restartTimer();
      this.#api.executeAddon(MUSICCONTROL_ADDON_ID, params).catch(() => finish(true));
    });
  }
}

function chunkFiles(files: readonly string[]): string[][] {
  const budget = TAG_MAX_REQUEST_BYTES - REQUEST_OVERHEAD_BYTES;
  const batches: string[][] = [];
  let batch: string[] = [];
  let bytes = 0;
  for (const file of files) {
    // Count the comma separating this argument from the previous one.
    const size = byteLength(JSON.stringify(encodeArgument(file))) + 1;
    if (batch.length > 0 && bytes + size > budget) {
      batches.push(batch);
      batch = [];
      bytes = 0;
    }
    batch.push(file);
    bytes += size;
  }
  if (batch.length > 0) batches.push(batch);
  return batches;
}

const encoder = new TextEncoder();

function byteLength(text: string): number {
  return encoder.encode(text).length;
}

/** Percent-encodes a helper argument, because Kodi splits ExecuteAddon arguments at commas. */
function encodeArgument(argument: string): string {
  return encodeURIComponent(argument).replaceAll('%3A', ':').replaceAll('%2F', '/');
}

/** 16 hex characters; `crypto.randomUUID` needs a secure context, which the LAN origin is not. */
function randomRequestId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}
