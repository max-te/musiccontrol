import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HeldValue } from '../../../src/ui/held-value.svelte';

describe('HeldValue', () => {
  let source = 'a';
  const held = () => new HeldValue<number>(() => source, 1500);

  beforeEach(() => {
    vi.useFakeTimers();
    source = 'a';
  });
  afterEach(() => vi.useRealTimers());

  it('is null before any hold', () => {
    expect(held().value).toBeNull();
  });

  it('holds while the source is unchanged', () => {
    const hold = held();
    hold.hold(42);
    expect(hold.value).toBe(42);
  });

  it('is null once the source changes', () => {
    const hold = held();
    hold.hold(42);
    source = 'b';
    expect(hold.value).toBeNull();
  });

  it('is null after the time even if the source is unchanged', () => {
    const hold = held();
    hold.hold(42);
    vi.advanceTimersByTime(1499);
    expect(hold.value).toBe(42);
    vi.advanceTimersByTime(1);
    expect(hold.value).toBeNull();
  });

  it('restarts the timer on a second hold', () => {
    const hold = held();
    hold.hold(1);
    vi.advanceTimersByTime(1000);
    hold.hold(2);
    vi.advanceTimersByTime(1000);
    expect(hold.value).toBe(2);
    vi.advanceTimersByTime(500);
    expect(hold.value).toBeNull();
  });

  it('clears the hold on release', () => {
    const hold = held();
    hold.hold(42);
    hold.release();
    expect(hold.value).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });
});
