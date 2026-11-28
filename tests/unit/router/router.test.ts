import { afterEach, describe, expect, it } from 'vitest';
import { kodiAlbumId } from '../../../src/lib/library/ids';
import { hrefFor, parseHash, Router } from '../../../src/lib/router/router.svelte';

describe('parseHash', () => {
  it.each([
    ['', { name: 'albums' }],
    ['#/', { name: 'albums' }],
    ['#/albums', { name: 'albums' }],
    ['#/settings', { name: 'settings' }],
    ['#/album/k%3A12', { name: 'album', id: 'k:12' }],
    ['#/album/k:12', { name: 'album', id: 'k:12' }],
    ['#/album/garbage', { name: 'albums' }],
    ['#/nope', { name: 'albums' }],
  ])('%s', (hash, route) => {
    expect(parseHash(hash)).toEqual(route);
  });
});

describe('hrefFor', () => {
  it('round-trips through parseHash', () => {
    const route = { name: 'album', id: kodiAlbumId(12) } as const;
    expect(hrefFor(route)).toBe('#/album/k%3A12');
    expect(parseHash(hrefFor(route))).toEqual(route);
    expect(hrefFor({ name: 'albums' })).toBe('#/albums');
    expect(hrefFor({ name: 'settings' })).toBe('#/settings');
  });
});

describe('Router', () => {
  let router: Router | undefined;
  afterEach(() => {
    router?.destroy();
    window.location.hash = '';
  });

  it('tracks hashchange events', () => {
    router = new Router(window);
    window.location.hash = '#/settings';
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    expect(router.route).toEqual({ name: 'settings' });
  });

  it('navigate() updates the hash and the route', () => {
    router = new Router(window);
    router.navigate({ name: 'album', id: kodiAlbumId(3) });
    expect(window.location.hash).toBe('#/album/k%3A3');
    expect(router.route).toEqual({ name: 'album', id: 'k:3' });
  });
});
