import { describe, expect, it, vi } from 'vitest';
import { AlbumList } from '../../../src/lib/library/album-list.svelte';
import type { LibraryRepository } from '../../../src/lib/library/repository';
import type { AlbumSummary } from '../../../src/lib/library/types';

const albums = [{ id: 'k:1', title: 'A' }] as unknown as AlbumSummary[];

function repo(getAlbums: LibraryRepository['getAlbums']): LibraryRepository {
  return { getAlbums, getAlbum: vi.fn() };
}

describe('AlbumList', () => {
  it('loads once and caches', async () => {
    const getAlbums = vi.fn().mockResolvedValue(albums);
    const list = new AlbumList(repo(getAlbums));
    await Promise.all([list.ensureLoaded(), list.ensureLoaded()]);
    await list.ensureLoaded();
    expect(getAlbums).toHaveBeenCalledOnce();
    expect(list.items).toEqual(albums);
    expect(list.loading).toBe(false);
  });

  it('stores errors instead of rejecting and retries on the next ensureLoaded', async () => {
    const getAlbums = vi
      .fn()
      .mockRejectedValueOnce(new Error('down'))
      .mockResolvedValueOnce(albums);
    const list = new AlbumList(repo(getAlbums));
    await expect(list.ensureLoaded()).resolves.toBeUndefined();
    expect(list.error?.message).toBe('down');
    expect(list.items).toBeNull();
    await list.ensureLoaded();
    expect(list.error).toBeNull();
    expect(list.items).toEqual(albums);
  });

  it('refresh() reloads even when cached', async () => {
    const getAlbums = vi.fn().mockResolvedValue(albums);
    const list = new AlbumList(repo(getAlbums));
    await list.ensureLoaded();
    await list.refresh();
    expect(getAlbums).toHaveBeenCalledTimes(2);
  });
});
