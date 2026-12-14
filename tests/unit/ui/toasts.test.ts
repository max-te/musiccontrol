import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { toasts, withErrorToast } from '../../../src/ui/toasts.svelte';

describe('toasts', () => {
  afterEach(() => {
    for (const toast of toasts.items) toasts.dismiss(toast.id);
    vi.useRealTimers();
  });

  it('auto-dismisses after 4 s', () => {
    vi.useFakeTimers();
    toasts.show('Hallo');
    expect(toasts.items.map((t) => t.message)).toEqual(['Hallo']);
    vi.advanceTimersByTime(4000);
    expect(toasts.items).toEqual([]);
  });

  it('withErrorToast returns the result on success', async () => {
    await expect(withErrorToast(async () => 42, 'kaputt')).resolves.toBe(42);
    expect(toasts.items).toEqual([]);
  });

  it('withErrorToast shows the message and swallows the error on failure', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    await expect(
      withErrorToast(async () => {
        throw new Error('boom');
      }, 'Wiedergabe fehlgeschlagen'),
    ).resolves.toBeUndefined();
    expect(toasts.items.map((t) => t.message)).toEqual(['Wiedergabe fehlgeschlagen']);
    error.mockRestore();
  });
});
