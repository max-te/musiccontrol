import { vi } from 'vitest';
import type { Track } from '../../src/lib/library/types';
import type { PlayableItem } from '../../src/lib/playback/start-tracks';
import type { QueueStatus } from '../../src/lib/queue/queue.svelte';
import type { QueueItem } from '../../src/lib/queue/types';

/** Reactive stand-in for Queue, tracking activations and command calls. */
export class StubQueue {
  items = $state.raw<QueueItem[]>([]);
  currentIndex = $state<number | null>(null);
  status = $state<QueueStatus>('idle');
  #activations = 0;

  get upcoming(): QueueItem[] {
    return this.currentIndex === null ? [] : this.items.slice(this.currentIndex);
  }

  get active(): boolean {
    return this.#activations > 0;
  }

  activate = vi.fn((): (() => void) => {
    this.#activations += 1;
    let done = false;
    return () => {
      if (done) return;
      done = true;
      this.#activations -= 1;
    };
  });

  reload = vi.fn(async (): Promise<void> => {});
  jumpTo = vi.fn(async (_index: number): Promise<void> => {});
  remove = vi.fn(async (_index: number): Promise<void> => {});
  move = vi.fn(async (_from: number, _to: number): Promise<void> => {});
  clear = vi.fn(async (): Promise<void> => {});
  clearUpcoming = vi.fn(async (): Promise<void> => {});
  playNext = vi.fn(async (_tracks: readonly Track[]): Promise<void> => {});
  playNextItems = vi.fn(async (_items: readonly PlayableItem[]): Promise<void> => {});
  append = vi.fn(async (_tracks: readonly Track[]): Promise<void> => {});
  appendItems = vi.fn(async (_items: readonly PlayableItem[]): Promise<void> => {});
  startPartyMode = vi.fn(async (): Promise<void> => {});
  stopPartyMode = vi.fn(async (): Promise<void> => {});
}
