import { describe, expect, it, vi } from 'vite-plus/test';
import { CachedList } from '../../../src/lib/library/cached-list.svelte';

const items = [{ id: 'k:1' }];

describe('CachedList', () => {
  it('loads once and caches', async () => {
    const load = vi.fn().mockResolvedValue(items);
    const list = new CachedList(load);
    await Promise.all([list.ensureLoaded(), list.ensureLoaded()]);
    await list.ensureLoaded();
    expect(load).toHaveBeenCalledOnce();
    expect(list.items).toEqual(items);
    expect(list.loading).toBe(false);
  });

  it('stores errors instead of rejecting and retries on the next ensureLoaded', async () => {
    const load = vi.fn().mockRejectedValueOnce(new Error('down')).mockResolvedValueOnce(items);
    const list = new CachedList(load);
    await expect(list.ensureLoaded()).resolves.toBeUndefined();
    expect(list.error?.message).toBe('down');
    expect(list.items).toBeNull();
    await list.ensureLoaded();
    expect(list.error).toBeNull();
    expect(list.items).toEqual(items);
  });

  it('refresh() reloads even when cached', async () => {
    const load = vi.fn().mockResolvedValue(items);
    const list = new CachedList(load);
    await list.ensureLoaded();
    await list.refresh();
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('refreshIfLoaded() skips lists nobody has opened yet', async () => {
    const load = vi.fn().mockResolvedValue(items);
    const list = new CachedList(load);
    await list.refreshIfLoaded();
    expect(load).not.toHaveBeenCalled();
    await list.ensureLoaded();
    await list.refreshIfLoaded();
    expect(load).toHaveBeenCalledTimes(2);
  });
});
