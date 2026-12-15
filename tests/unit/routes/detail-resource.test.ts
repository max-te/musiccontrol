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

describe('DetailResource interim values', () => {
  function deferred<T>() {
    let resolve!: (value: T) => void;
    let reject!: (error: unknown) => void;
    const promise = new Promise<T>((res, rej) => {
      resolve = res;
      reject = rej;
    });
    return { promise, resolve, reject };
  }

  it('shows interim values while loading', async () => {
    const whole = deferred<string>();
    const resource = new DetailResource<string>((show) => {
      show('part');
      return whole.promise;
    });
    const loading = resource.load();
    expect(resource.value).toBe('part');
    expect(resource.loading).toBe(true);
    whole.resolve('whole');
    await loading;
    expect(resource.value).toBe('whole');
    expect(resource.loading).toBe(false);
  });

  it('ignores show after the load settled', async () => {
    let late: (partial: string) => void = () => {};
    const resource = new DetailResource<string>((show) => {
      late = show;
      return Promise.resolve('whole');
    });
    await resource.load();
    late('stale');
    expect(resource.value).toBe('whole');
  });

  it('keeps the error after interim values', async () => {
    const resource = new DetailResource<string>((show) => {
      show('part');
      return Promise.reject(new Error('down'));
    });
    await resource.load();
    expect(resource.error?.message).toBe('down');
    expect(resource.loading).toBe(false);
  });
});
