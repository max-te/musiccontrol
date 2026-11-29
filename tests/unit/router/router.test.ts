import { afterEach, describe, expect, it } from 'vitest';
import { kodiAlbumId, kodiArtistId, kodiGenreId } from '../../../src/lib/library/ids';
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
    ['#/artists', { name: 'artists' }],
    ['#/artist/k%3A7', { name: 'artist', id: 'k:7' }],
    ['#/artist/garbage', { name: 'artists' }],
    ['#/artist/%E0%A4%A', { name: 'artists' }],
    ['#/search', { name: 'search', query: '' }],
    ['#/search?q=abba', { name: 'search', query: 'abba' }],
    ['#/search?q=sin%C3%A9ad%20o', { name: 'search', query: 'sinéad o' }],
    ['#/search?q=', { name: 'search', query: '' }],
    ['#/artists/x', { name: 'albums' }],
    ['#/genre/k%3A2', { name: 'genre', id: 'k:2' }],
    ['#/genre/nope', { name: 'search', query: '' }],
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

  it('encodes new routes', () => {
    expect(hrefFor({ name: 'artists' })).toBe('#/artists');
    expect(hrefFor({ name: 'artist', id: kodiArtistId(7) })).toBe('#/artist/k%3A7');
    expect(hrefFor({ name: 'genre', id: kodiGenreId(2) })).toBe('#/genre/k%3A2');
    expect(hrefFor({ name: 'search', query: '' })).toBe('#/search');
    const search = { name: 'search', query: 'a b&c' } as const;
    expect(hrefFor(search)).toBe('#/search?q=a%20b%26c');
    expect(parseHash(hrefFor(search))).toEqual(search);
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

  it('replace() updates hash and route without a new history entry', () => {
    router = new Router(window);
    const before = window.history.length;
    router.replace({ name: 'search', query: 'ab' });
    expect(window.location.hash).toBe('#/search?q=ab');
    expect(router.route).toEqual({ name: 'search', query: 'ab' });
    expect(window.history.length).toBe(before);
  });

  it('replace() survives history.replaceState throwing (WebKit rate limit)', () => {
    router = new Router(window);
    const original = window.history.replaceState;
    window.history.replaceState = () => {
      throw new DOMException('rate limited', 'SecurityError');
    };
    try {
      expect(() => router!.replace({ name: 'search', query: 'abc' })).not.toThrow();
      expect(router.route).toEqual({ name: 'search', query: 'abc' });
    } finally {
      window.history.replaceState = original;
    }
  });
});
