import { describe, expect, it, vi } from 'vite-plus/test';
import { DetailResource } from '../../../src/routes/detail-resource.svelte';

describe('DetailResource', () => {
  it('needs a load until it has a value', async () => {
    const resource = new DetailResource(vi.fn().mockResolvedValue('album'));
    expect(resource.needsLoad).toBe(true);
    await resource.load();
    expect(resource.value).toBe('album');
    expect(resource.loading).toBe(false);
    expect(resource.needsLoad).toBe(false);
  });

  it('stores errors, does not retry by itself, and retries after clearError()', async () => {
    const load = vi.fn().mockRejectedValueOnce(new Error('down')).mockResolvedValueOnce('album');
    const resource = new DetailResource(load);
    await expect(resource.load()).resolves.toBeUndefined();
    expect(resource.error?.message).toBe('down');
    expect(resource.needsLoad).toBe(false);
    resource.clearError();
    expect(resource.needsLoad).toBe(true);
    await resource.load();
    expect(resource.value).toBe('album');
    expect(resource.error).toBeNull();
  });

  it('ignores a second load while one is running', async () => {
    const load = vi.fn().mockResolvedValue('album');
    const resource = new DetailResource(load);
    await Promise.all([resource.load(), resource.load()]);
    expect(load).toHaveBeenCalledOnce();
  });
});
