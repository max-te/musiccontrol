import { untrack } from 'svelte';
import { SvelteMap, SvelteSet } from 'svelte/reactivity';
import { batchByByteBudget, encodeArgument, randomRequestId } from '../kodi/addon-helper';
import type { KodiApi } from '../kodi/api/api';
import {
  MUSICCONTROL_ADDON_ID,
  type FolderCheckReply,
  type FolderExclusionReason,
  type TagProgress,
  type TagReply,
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
    return this.#sendRequest(params, epoch, request, {
      onClearPending: () => this.#folderPending.delete(folder),
      onReply: (reply) => {
        if ('partial' in reply) return false;
        if (reply.ok && 'reason' in reply) {
          this.#folderReasons.set(folder, reply.reason);
        }
        return true;
      },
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
    const budget = TAG_MAX_REQUEST_BYTES - REQUEST_OVERHEAD_BYTES;
    for (const batch of batchByByteBudget(toInspect, (file) => file, budget)) {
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
    return this.#sendRequest(params, epoch, request, {
      onClearPending: () => {
        for (const file of files) this.#pending.delete(file);
      },
      onReply: (reply, restartTimer) => {
        if ('partial' in reply) {
          restartTimer();
          for (const report of reply.results) {
            this.#reports.set(report.file, report);
            this.#pending.delete(report.file);
          }
          return false;
        }
        if (reply.ok && 'results' in reply) {
          for (const report of reply.results) {
            this.#reports.set(report.file, report);
          }
        }
        return true;
      },
    });
  }

  #sendRequest(
    params: readonly string[],
    epoch: number,
    request: string,
    handlers: {
      onReply: (
        reply: TagReply | TagProgress | FolderCheckReply,
        restartTimer: () => void,
      ) => boolean;
      onClearPending: () => void;
    },
  ): Promise<void> {
    return new Promise<void>((resolve) => {
      let settled = false;
      let timer: ReturnType<typeof setTimeout> | undefined;
      let unsubscribe: () => void = () => {};
      const cancel = () => finish(false);
      const finish = (clearPending: boolean) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        unsubscribe();
        this.#active.delete(cancel);
        if (clearPending && epoch === this.#epoch) handlers.onClearPending();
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
        if (handlers.onReply(reply, restartTimer)) finish(true);
      });
      if (settled) return;
      this.#active.add(cancel);
      restartTimer();
      this.#api.executeAddon(MUSICCONTROL_ADDON_ID, [...params]).catch(() => finish(true));
    });
  }
}
