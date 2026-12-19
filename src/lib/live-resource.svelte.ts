import { untrack } from 'svelte';
import type { Connection } from './connection/connection.svelte';

/** Subscribes a callback that marks a resource stale; returns the unsubscribe. */
export type RefreshTrigger = (markStale: () => void) => () => void;

/** Open while the connection is up and the page visible. */
export interface Gate {
  readonly open: boolean;
  /** Called each time the gate opens (a visible connect, or the page shown while connected). */
  onOpen(listener: () => void): () => void;
}

export interface LiveOptions {
  /** Events that mark the resource stale. */
  on?: RefreshTrigger[];
  /** Subscribe to triggers only while watched, and read again on every watch. */
  staleWhenUnwatched?: boolean;
}

/**
 * Library data that decides itself when to read: when watched and stale, while the gate is open.
 * Routes only watch it and show `value`, `error` and `loading`. Never rejects.
 */
export class LiveResource<T> {
  value = $state.raw<T | null>(null);
  error = $state<Error | null>(null);
  loading = $state(false);

  readonly #load: () => Promise<T>;
  readonly #gate: Gate;
  readonly #triggers: RefreshTrigger[];
  readonly #perWatch: boolean;
  #stale = true;
  #watchers = 0;
  #running = false;
  /** Set when a trigger arrives during a read. */
  #again = false;
  #stopGate: (() => void) | null = null;
  #stopTriggers: (() => void)[] = [];

  constructor(load: () => Promise<T>, gate: Gate, options: LiveOptions = {}) {
    this.#load = load;
    this.#gate = gate;
    this.#triggers = options.on ?? [];
    this.#perWatch = options.staleWhenUnwatched ?? false;
    if (!this.#perWatch) this.#subscribeTriggers();
  }

  /** Counts a watcher and returns its stop function. The calling effect tracks no state here. */
  watch(): () => void {
    return untrack(() => this.#watch());
  }

  #watch(): () => void {
    this.#watchers += 1;
    if (this.#watchers === 1) {
      if (this.#perWatch) this.#subscribeTriggers();
      this.#stopGate = this.#gate.onOpen(() => this.#readIfDue());
    }
    this.#readIfDue();
    let stopped = false;
    return () => {
      if (stopped) return;
      stopped = true;
      this.#watchers -= 1;
      if (this.#watchers > 0) return;
      this.#stopGate?.();
      this.#stopGate = null;
      if (this.#perWatch) {
        for (const stop of this.#stopTriggers.splice(0)) stop();
        this.#stale = true;
      }
    };
  }

  /** Reads again now if watched and the gate is open; otherwise at the next opportunity. */
  retry(): void {
    this.#markStale();
  }

  #subscribeTriggers(): void {
    for (const trigger of this.#triggers) {
      this.#stopTriggers.push(trigger(() => this.#markStale()));
    }
  }

  #markStale(): void {
    this.#stale = true;
    if (this.#running) this.#again = true;
    else this.#readIfDue();
  }

  #readIfDue(): void {
    if (this.#running || !this.#stale || this.#watchers === 0 || !this.#gate.open) return;
    void this.#read();
  }

  async #read(): Promise<void> {
    this.#running = true;
    this.#again = false;
    this.#stale = false;
    this.loading = true;
    try {
      this.value = await this.#load();
      this.error = null;
    } catch (error) {
      this.error = error instanceof Error ? error : new Error(String(error));
      this.#stale = true;
    } finally {
      this.loading = false;
      this.#running = false;
    }
    if (this.#again) this.#readIfDue();
  }
}

/** A trigger that fires when `read()` returns a different value. */
export function changeOf(read: () => unknown): RefreshTrigger {
  return (markStale) =>
    $effect.root(() => {
      let last = untrack(read);
      $effect(() => {
        const next = read();
        if (next === last) return;
        last = next;
        untrack(markStale);
      });
    });
}

/** Binds a gate once, so services.ts declares resources as live(load, options). */
export function makeLive(
  gate: Gate,
): <T>(load: () => Promise<T>, options?: LiveOptions) => LiveResource<T> {
  return (load, options) => new LiveResource(load, gate, options);
}

/** Gate for the app: connection status 'connected' and document.visibilityState 'visible'. */
export function connectionGate(
  connection: Pick<Connection, 'status' | 'onConnected'>,
  win: Window,
): Gate & { stop(): void } {
  // Plain Set on purpose: listeners are not rendered state.
  // eslint-disable-next-line svelte/prefer-svelte-reactivity
  const listeners = new Set<() => void>();
  const visible = () => win.document.visibilityState === 'visible';
  const notify = () => {
    for (const listener of listeners) {
      try {
        listener();
      } catch (error) {
        console.error('Gate listener failed', error);
      }
    }
  };
  const stopConnected = connection.onConnected(() => {
    if (visible()) notify();
  });
  const onVisibility = () => {
    if (visible() && connection.status === 'connected') notify();
  };
  win.document.addEventListener('visibilitychange', onVisibility);
  return {
    get open() {
      return connection.status === 'connected' && visible();
    },
    onOpen(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    stop() {
      stopConnected();
      win.document.removeEventListener('visibilitychange', onVisibility);
      listeners.clear();
    },
  };
}
