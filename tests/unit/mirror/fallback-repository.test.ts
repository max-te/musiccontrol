import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import type { LibraryRepository } from '../../../src/lib/library/repository';
import {
  FallbackRepository,
  settleWithin,
} from '../../../src/lib/mirror/fallback-repository.svelte';

const METHODS = [
  'getAlbums',
  'getAlbum',
  'getArtists',
  'getArtist',
  'getGenres',
  'getGenreAlbums',
  'search',
] as const;

function stubRepository(name: string): LibraryRepository {
  return Object.fromEntries(
    METHODS.map((method) => [method, vi.fn(async () => `${name}.${method}`)]),
  ) as unknown as LibraryRepository;
}

afterEach(() => vi.useRealTimers());

/** Calls a repository method by name, bound to the repository. */
function ask(repo: LibraryRepository, method: (typeof METHODS)[number]): Promise<unknown> {
  return (repo[method] as (arg: string) => Promise<unknown>).call(repo, 'x');
}

describe('FallbackRepository', () => {
  it('answers live until a mirror is available', async () => {
    const repo = new FallbackRepository(stubRepository('live'));
    expect(repo.source).toBe('live');
    for (const method of METHODS) {
      expect(await ask(repo, method)).toBe(`live.${method}`);
    }
  });

  it('answers from the mirror once one is set', async () => {
    const repo = new FallbackRepository(stubRepository('live'));
    repo.useMirror(stubRepository('mirror'));
    expect(repo.source).toBe('mirror');
    for (const method of METHODS) {
      expect(await ask(repo, method)).toBe(`mirror.${method}`);
    }
  });

  it('passes arguments through', async () => {
    const mirror = stubRepository('mirror');
    const repo = new FallbackRepository(stubRepository('live'));
    repo.useMirror(mirror);
    await repo.search('abba');
    expect(mirror.search).toHaveBeenCalledWith('abba');
  });

  it('notifies listeners on every mirror change, even if one throws', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const repo = new FallbackRepository(stubRepository('live'));
    const broken = vi.fn(() => {
      throw new Error('boom');
    });
    const listener = vi.fn();
    repo.onSnapshotChanged(broken);
    const off = repo.onSnapshotChanged(listener);
    repo.useMirror(stubRepository('a'));
    repo.useMirror(stubRepository('b'));
    expect(listener).toHaveBeenCalledTimes(2);
    off();
    repo.useMirror(stubRepository('c'));
    expect(listener).toHaveBeenCalledTimes(2);
    error.mockRestore();
  });

  it('waits for the stored mirror before answering', async () => {
    let release!: () => void;
    const live = stubRepository('live');
    const repo = new FallbackRepository(live, { ready: new Promise<void>((r) => (release = r)) });
    const answer = repo.getAlbums();
    await Promise.resolve();
    expect(live.getAlbums).not.toHaveBeenCalled();
    repo.useMirror(stubRepository('mirror'));
    release();
    expect(await answer).toBe('mirror.getAlbums');
  });
});

describe('settleWithin', () => {
  it('resolves when the promise settles, even by rejecting', async () => {
    await expect(settleWithin(Promise.reject(new Error('x')), 1000)).resolves.toBeUndefined();
  });

  it('resolves after the timeout if the promise hangs', async () => {
    vi.useFakeTimers();
    let done = false;
    void settleWithin(new Promise(() => {}), 1500).then(() => (done = true));
    await vi.advanceTimersByTimeAsync(1499);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(done).toBe(true);
  });
});
