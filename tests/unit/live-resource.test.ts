import { flushSync } from 'svelte';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ConnectedInfo, ConnectionStatus } from '../../src/lib/connection/connection.svelte';
import {
  changeOf,
  connectionGate,
  LiveResource,
  makeLive,
  type Gate,
  type LiveOptions,
  type RefreshTrigger,
} from '../../src/lib/live-resource.svelte';
import { ReactiveValue } from '../helpers/reactive-value.svelte';
import { watchInEffect } from '../helpers/watch-in-effect.svelte';

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

class FakeGate implements Gate {
  open = true;
  readonly listeners = new Set<() => void>();
  onOpen(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
  openUp(): void {
    this.open = true;
    for (const listener of this.listeners) listener();
  }
}

class FakeTrigger {
  readonly callbacks = new Set<() => void>();
  readonly on: RefreshTrigger = (markStale) => {
    this.callbacks.add(markStale);
    return () => {
      this.callbacks.delete(markStale);
    };
  };
  fire(): void {
    for (const callback of this.callbacks) callback();
  }
}

function setup(options?: LiveOptions, load = vi.fn().mockResolvedValue('v')) {
  const gate = new FakeGate();
  const resource = new LiveResource<string>(load, gate, options);
  return { gate, resource, load };
}

describe('LiveResource', () => {
  it('reads on the first watch', async () => {
    const { resource, load } = setup();
    resource.watch();
    await flush();
    expect(load).toHaveBeenCalledOnce();
    expect(resource.value).toBe('v');
    expect(resource.loading).toBe(false);
  });

  it('does not read while unwatched', async () => {
    const trigger = new FakeTrigger();
    const { resource, load } = setup({ on: [trigger.on] });
    trigger.fire();
    await flush();
    expect(load).not.toHaveBeenCalled();
    expect(resource.value).toBeNull();
  });

  it('reads at once when a trigger fires while watched', async () => {
    const trigger = new FakeTrigger();
    const { resource, load } = setup({ on: [trigger.on] });
    resource.watch();
    await flush();
    trigger.fire();
    await flush();
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('reads on the next watch after a trigger while unwatched', async () => {
    const trigger = new FakeTrigger();
    const { resource, load } = setup({ on: [trigger.on] });
    resource.watch()();
    await flush();
    trigger.fire();
    await flush();
    expect(load).toHaveBeenCalledOnce();
    resource.watch();
    await flush();
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('does not re-read on watch when fresh', async () => {
    const { resource, load } = setup();
    resource.watch()();
    await flush();
    resource.watch();
    await flush();
    expect(load).toHaveBeenCalledOnce();
  });

  it('waits for the gate and reads what is stale and watched when it opens', async () => {
    const trigger = new FakeTrigger();
    const { resource, gate, load } = setup({ on: [trigger.on] });
    gate.open = false;
    resource.watch();
    trigger.fire();
    await flush();
    expect(load).not.toHaveBeenCalled();
    gate.openUp();
    await flush();
    expect(load).toHaveBeenCalledOnce();
  });

  it('does not read on open when fresh or unwatched', async () => {
    const { resource, gate, load } = setup();
    const stop = resource.watch();
    await flush();
    gate.openUp();
    await flush();
    expect(load).toHaveBeenCalledOnce();
    stop();
    gate.openUp();
    await flush();
    expect(load).toHaveBeenCalledOnce();
  });

  it('reads once more after a trigger during a read', async () => {
    const trigger = new FakeTrigger();
    const first = deferred<string>();
    const load = vi.fn().mockReturnValueOnce(first.promise).mockResolvedValue('second');
    const { resource } = setup({ on: [trigger.on] }, load);
    resource.watch();
    trigger.fire();
    expect(load).toHaveBeenCalledOnce();
    first.resolve('first');
    await flush();
    expect(load).toHaveBeenCalledTimes(2);
    expect(resource.value).toBe('second');
  });

  it('reads only one extra time for several triggers in a burst', async () => {
    const trigger = new FakeTrigger();
    const first = deferred<string>();
    const load = vi.fn().mockReturnValueOnce(first.promise).mockResolvedValue('x');
    const { resource } = setup({ on: [trigger.on] }, load);
    resource.watch();
    trigger.fire();
    trigger.fire();
    trigger.fire();
    first.resolve('first');
    await flush();
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('skips the extra read when the gate closed meanwhile, and reads on open', async () => {
    const trigger = new FakeTrigger();
    const first = deferred<string>();
    const load = vi.fn().mockReturnValueOnce(first.promise).mockResolvedValue('x');
    const { resource, gate } = setup({ on: [trigger.on] }, load);
    resource.watch();
    trigger.fire();
    gate.open = false;
    first.resolve('first');
    await flush();
    expect(load).toHaveBeenCalledOnce();
    gate.openUp();
    await flush();
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('keeps the value and sets the error when a read fails', async () => {
    const load = vi.fn().mockResolvedValueOnce('old').mockRejectedValueOnce('down');
    const { resource } = setup(undefined, load);
    resource.watch();
    await flush();
    resource.retry();
    await flush();
    expect(resource.value).toBe('old');
    expect(resource.error).toBeInstanceOf(Error);
    expect(resource.error?.message).toBe('down');
    expect(resource.loading).toBe(false);
  });

  it('keeps an Error as it is', async () => {
    const failure = new Error('boom');
    const { resource } = setup(undefined, vi.fn().mockRejectedValue(failure));
    resource.watch();
    await flush();
    expect(resource.error).toBe(failure);
  });

  it('retries a failed read on the next gate open and clears the error', async () => {
    const load = vi.fn().mockRejectedValueOnce(new Error('down')).mockResolvedValueOnce('ok');
    const { resource, gate } = setup(undefined, load);
    resource.watch();
    await flush();
    expect(load).toHaveBeenCalledOnce();
    gate.openUp();
    await flush();
    expect(load).toHaveBeenCalledTimes(2);
    expect(resource.value).toBe('ok');
    expect(resource.error).toBeNull();
  });

  it('reports loading while a read runs', async () => {
    const read = deferred<string>();
    const { resource } = setup(undefined, vi.fn().mockReturnValue(read.promise));
    resource.watch();
    expect(resource.loading).toBe(true);
    read.resolve('v');
    await flush();
    expect(resource.loading).toBe(false);
  });

  it('retry() reads now when watched and the gate is open', async () => {
    const { resource, load } = setup();
    resource.watch();
    await flush();
    resource.retry();
    await flush();
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('retry() waits for the gate, and does nothing while unwatched', async () => {
    const { resource, gate, load } = setup();
    resource.retry();
    await flush();
    expect(load).not.toHaveBeenCalled();
    gate.open = false;
    resource.watch();
    resource.retry();
    await flush();
    expect(load).not.toHaveBeenCalled();
    gate.openUp();
    await flush();
    expect(load).toHaveBeenCalledOnce();
  });

  it('counts watchers', async () => {
    const trigger = new FakeTrigger();
    const { resource, load } = setup({ on: [trigger.on] });
    const stopA = resource.watch();
    const stopB = resource.watch();
    await flush();
    expect(load).toHaveBeenCalledOnce();
    stopA();
    stopA();
    trigger.fire();
    await flush();
    expect(load).toHaveBeenCalledTimes(2);
    stopB();
    trigger.fire();
    await flush();
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('holds no gate subscription while unwatched', () => {
    const { resource, gate } = setup();
    expect(gate.listeners.size).toBe(0);
    const stop = resource.watch();
    expect(gate.listeners.size).toBe(1);
    stop();
    expect(gate.listeners.size).toBe(0);
  });

  it('keeps its trigger subscription while unwatched by default', () => {
    const trigger = new FakeTrigger();
    const { resource } = setup({ on: [trigger.on] });
    expect(trigger.callbacks.size).toBe(1);
    resource.watch()();
    expect(trigger.callbacks.size).toBe(1);
  });

  it('with staleWhenUnwatched reads on every watch and holds no triggers while unwatched', async () => {
    const trigger = new FakeTrigger();
    const { resource, load } = setup({ on: [trigger.on], staleWhenUnwatched: true });
    expect(trigger.callbacks.size).toBe(0);
    const stop = resource.watch();
    expect(trigger.callbacks.size).toBe(1);
    await flush();
    stop();
    expect(trigger.callbacks.size).toBe(0);
    resource.watch();
    await flush();
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('with staleWhenUnwatched keeps one read while a second watcher joins', async () => {
    const { resource, load } = setup({ staleWhenUnwatched: true });
    resource.watch();
    resource.watch();
    await flush();
    expect(load).toHaveBeenCalledOnce();
  });

  it('with staleWhenUnwatched reacts to triggers while watched', async () => {
    const trigger = new FakeTrigger();
    const { resource, load } = setup({ on: [trigger.on], staleWhenUnwatched: true });
    resource.watch();
    await flush();
    trigger.fire();
    await flush();
    expect(load).toHaveBeenCalledTimes(2);
  });
});

describe('LiveResource watched from an effect', () => {
  it('does not restart the effect when the gate opens or closes', async () => {
    const connected = new ReactiveValue();
    const gate: Gate = {
      get open() {
        return connected.value === 1;
      },
      onOpen: () => () => {},
    };
    const load = vi.fn(() => Promise.resolve('x'));
    const { effect, stop } = watchInEffect(new LiveResource(load, gate));
    flushSync();
    await Promise.resolve();
    connected.value = 0;
    flushSync();
    connected.value = 1;
    flushSync();
    expect(effect.runs).toBe(1);
    expect(load).toHaveBeenCalledOnce();
    stop();
  });
});

describe('makeLive', () => {
  it('binds the gate', async () => {
    const gate = new FakeGate();
    const live = makeLive(gate);
    const load = vi.fn().mockResolvedValue(1);
    const resource = live(load);
    resource.watch();
    await flush();
    expect(resource.value).toBe(1);
  });
});

describe('connectionGate', () => {
  let visibility: DocumentVisibilityState = 'visible';
  Object.defineProperty(document, 'visibilityState', {
    configurable: true,
    get: () => visibility,
  });

  class FakeConnection {
    status: ConnectionStatus = 'connected';
    readonly listeners = new Set<(info: ConnectedInfo) => void>();
    onConnected(listener: (info: ConnectedInfo) => void) {
      this.listeners.add(listener);
      return () => {
        this.listeners.delete(listener);
      };
    }
    connect(): void {
      this.status = 'connected';
      for (const listener of this.listeners) listener({ fresh: true });
    }
  }

  function show(state: DocumentVisibilityState): void {
    visibility = state;
    document.dispatchEvent(new Event('visibilitychange'));
  }

  const stops: (() => void)[] = [];
  function make(status: ConnectionStatus = 'connected') {
    const connection = new FakeConnection();
    connection.status = status;
    const gate = connectionGate(connection, window);
    stops.push(() => gate.stop());
    const opened = vi.fn();
    gate.onOpen(opened);
    return { connection, gate, opened };
  }

  afterEach(() => {
    stops.splice(0).forEach((stop) => stop());
    visibility = 'visible';
  });

  it('is open only when connected and visible', () => {
    const { connection, gate } = make();
    expect(gate.open).toBe(true);
    visibility = 'hidden';
    expect(gate.open).toBe(false);
    visibility = 'visible';
    connection.status = 'reconnecting';
    expect(gate.open).toBe(false);
  });

  it('notifies on connect while visible', () => {
    const { connection, opened } = make('connecting');
    connection.connect();
    expect(opened).toHaveBeenCalledOnce();
  });

  it('does not notify on connect while hidden', () => {
    const { connection, opened } = make('connecting');
    visibility = 'hidden';
    connection.connect();
    expect(opened).not.toHaveBeenCalled();
  });

  it('notifies when the page becomes visible while connected', () => {
    const { opened } = make();
    show('hidden');
    expect(opened).not.toHaveBeenCalled();
    show('visible');
    expect(opened).toHaveBeenCalledOnce();
  });

  it('does not notify when the page becomes visible while not connected', () => {
    const { opened } = make('offline');
    show('hidden');
    show('visible');
    expect(opened).not.toHaveBeenCalled();
  });

  it('keeps notifying after a listener throws', () => {
    const { connection, gate, opened } = make('connecting');
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const unsubscribe = gate.onOpen(() => {
      throw new Error('bad');
    });
    connection.connect();
    expect(opened).toHaveBeenCalledOnce();
    unsubscribe();
    error.mockRestore();
  });

  it('stops listening after stop()', () => {
    const { connection, gate, opened } = make('connecting');
    gate.stop();
    connection.connect();
    show('hidden');
    show('visible');
    expect(opened).not.toHaveBeenCalled();
    expect(connection.listeners.size).toBe(0);
  });
});

describe('changeOf', () => {
  it('fires when the value changes, not on the first run', () => {
    const source = new ReactiveValue();
    const markStale = vi.fn();
    const stop = changeOf(() => source.value)(markStale);
    flushSync();
    expect(markStale).not.toHaveBeenCalled();
    source.value = 2;
    flushSync();
    expect(markStale).toHaveBeenCalledOnce();
    source.value = 2;
    flushSync();
    expect(markStale).toHaveBeenCalledOnce();
    stop();
  });

  it('fires for a change made before the first run', () => {
    const source = new ReactiveValue();
    const markStale = vi.fn();
    const stop = changeOf(() => source.value)(markStale);
    source.value = 2;
    flushSync();
    expect(markStale).toHaveBeenCalledOnce();
    stop();
  });

  it('stops firing after unsubscribe', () => {
    const source = new ReactiveValue();
    const markStale = vi.fn();
    const stop = changeOf(() => source.value)(markStale);
    flushSync();
    stop();
    source.value = 2;
    flushSync();
    expect(markStale).not.toHaveBeenCalled();
  });
});
