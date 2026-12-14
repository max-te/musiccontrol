import { describe, expect, it } from 'vite-plus/test';
import { RecentPlaylists, splitRecent } from '../../../src/lib/playlists/recent-playlists.svelte';

describe('RecentPlaylists', () => {
  it('touch moves a name to the front and caps at three', () => {
    const recent = new RecentPlaylists();
    for (const name of ['A', 'B', 'C', 'D', 'B']) recent.touch(name);
    expect(recent.names).toEqual(['B', 'D', 'C']);
  });

  it('rename keeps the position', () => {
    const recent = new RecentPlaylists();
    recent.touch('B');
    recent.touch('A');
    recent.rename('B', 'X');
    expect(recent.names).toEqual(['A', 'X']);
    recent.rename('nope', 'Y');
    expect(recent.names).toEqual(['A', 'X']);
  });

  it('rename onto a remembered name keeps that name once', () => {
    const recent = new RecentPlaylists();
    recent.touch('B');
    recent.touch('A');
    recent.rename('B', 'A');
    expect(recent.names).toEqual(['A']);
  });

  it('forget removes a name', () => {
    const recent = new RecentPlaylists();
    recent.touch('A');
    recent.touch('B');
    recent.forget('A');
    expect(recent.names).toEqual(['B']);
  });
});

describe('splitRecent', () => {
  it('drops remembered names that no longer exist', () => {
    expect(splitRecent(['A', 'C'], ['B', 'C'])).toEqual({ recent: ['C'], rest: ['A'] });
  });

  it('keeps the remembered order and the order of all', () => {
    expect(splitRecent(['A', 'B', 'C', 'D'], ['D', 'B'])).toEqual({
      recent: ['D', 'B'],
      rest: ['A', 'C'],
    });
  });

  it('repeats no name', () => {
    const all = ['A', 'B', 'C', 'D'];
    const { recent, rest } = splitRecent(all, ['C', 'A', 'Z']);
    expect([...recent, ...rest].sort()).toEqual(all);
  });
});
