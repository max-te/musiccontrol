import { afterEach, describe, expect, it } from 'vitest';
import { kodiAlbumId, kodiArtistId, kodiGenreId } from '../../../src/lib/library/ids';
import {
  ENTRY_CHANGE_EVENT,
  hrefFor,
  parseHash,
  Router,
  type RouteChange,
} from '../../../src/lib/router/router.svelte';

describe('parseHash', () => {
  it.each([
    ['', { name: 'library' }],
    ['#/', { name: 'library' }],
    ['#/library', { name: 'library' }],
    ['#/albums', { name: 'albums' }],
    ['#/settings', { name: 'settings' }],
    ['#/album/k%3A12', { name: 'album', id: 'k:12' }],
    ['#/album/k:12', { name: 'album', id: 'k:12' }],
    ['#/album/garbage', { name: 'library' }],
    ['#/artists', { name: 'artists' }],
    ['#/artist/k%3A7', { name: 'artist', id: 'k:7' }],
    ['#/artist/garbage', { name: 'artists' }],
    ['#/artist/%E0%A4%A', { name: 'artists' }],
    ['#/search', { name: 'search', query: '' }],
    ['#/search?q=abba', { name: 'search', query: 'abba' }],
    ['#/search?q=sin%C3%A9ad%20o', { name: 'search', query: 'sinéad o' }],
    ['#/search?q=', { name: 'search', query: '' }],
    ['#/artists/x', { name: 'library' }],
    ['#/genre/k%3A2', { name: 'genre', id: 'k:2' }],
    ['#/genre/nope', { name: 'search', query: '' }],
    ['#/nope', { name: 'library' }],
    ['#/library/played', { name: 'shelf', shelf: 'played' }],
    ['#/library/added', { name: 'shelf', shelf: 'added' }],
    ['#/library/top', { name: 'shelf', shelf: 'top' }],
    ['#/library/random', { name: 'library' }],
    ['#/library/foo', { name: 'library' }],
    ['#/library/', { name: 'library' }],
    ['#/folders', { name: 'folders', path: null }],
    ['#/folders?path=', { name: 'folders', path: null }],
    [
      '#/folders?path=%2Fmusic%2FJazz%20%26%20Blues%2F',
      { name: 'folders', path: '/music/Jazz & Blues/' },
    ],
  ])('%s', (hash, route) => {
    expect(parseHash(hash)).toEqual(route);
  });
});

describe('folders routes', () => {
  it('encodes the root route without a query string', () => {
    expect(hrefFor({ name: 'folders', path: null })).toBe('#/folders');
    expect(parseHash('#/folders')).toEqual({ name: 'folders', path: null });
  });

  it.each(['/music/Jazz & Blues/01', 'smb://nas/share/A #1 % ?/', 'C:\\Music\\Rock\\'])(
    'round-trips folder path: %s',
    (path) => {
      const route = { name: 'folders', path } as const;
      expect(parseHash(hrefFor(route))).toEqual(route);
    },
  );
});

describe('hrefFor', () => {
  it('round-trips through parseHash', () => {
    const route = { name: 'album', id: kodiAlbumId(12) } as const;
    expect(hrefFor(route)).toBe('#/album/k%3A12');
    expect(parseHash(hrefFor(route))).toEqual(route);
    expect(hrefFor({ name: 'albums' })).toBe('#/albums');
    expect(hrefFor({ name: 'settings' })).toBe('#/settings');
  });

  it('encodes the library route', () => {
    expect(hrefFor({ name: 'library' })).toBe('#/library');
    expect(parseHash(hrefFor({ name: 'library' }))).toEqual({ name: 'library' });
  });

  it.each(['played', 'added', 'top'] as const)('round-trips the %s see-all page', (shelf) => {
    const route = { name: 'shelf', shelf } as const;
    expect(hrefFor(route)).toBe(`#/library/${shelf}`);
    expect(parseHash(hrefFor(route))).toEqual(route);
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

describe('playlist routes', () => {
  it('builds hrefs', () => {
    expect(hrefFor({ name: 'playlists' })).toBe('#/playlists');
    expect(hrefFor({ name: 'playlist', playlist: 'Mix 1' })).toBe('#/playlist/Mix%201');
  });

  it.each(['Sonntagsfrühstück', 'Omas Hits & Co #1 100% ?', "Rock'n'Roll"])(
    'round-trips playlist names: %s',
    (playlist) => {
      const route = { name: 'playlist', playlist } as const;
      expect(parseHash(hrefFor(route))).toEqual(route);
    },
  );

  it('parses the list route', () => {
    expect(parseHash('#/playlists')).toEqual({ name: 'playlists' });
  });

  it('maps a playlist route without a name to the list', () => {
    expect(parseHash('#/playlist/')).toEqual({ name: 'playlists' });
    expect(parseHash('#/playlist')).toEqual({ name: 'playlists' });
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

  it('navigate() pushes a history entry instead of a fragment navigation', () => {
    router = new Router(window);
    const before = window.history.length;
    let hashChanges = 0;
    const countHashChange = () => hashChanges++;
    window.addEventListener('hashchange', countHashChange);
    try {
      router.navigate({ name: 'artists' });
      expect(window.history.length).toBe(before + 1);
      router.navigate({ name: 'artists' });
      expect(window.history.length).toBe(before + 1);
    } finally {
      window.removeEventListener('hashchange', countHashChange);
    }
    expect(hashChanges).toBe(0);
  });

  it('announces each new history entry once', () => {
    router = new Router(window);
    let entryChanges = 0;
    const countEntryChange = () => entryChanges++;
    window.addEventListener(ENTRY_CHANGE_EVENT, countEntryChange);
    try {
      router.navigate({ name: 'settings' });
      router.navigate({ name: 'settings' });
      router.replace({ name: 'search', query: 'a' });
      expect(entryChanges).toBe(1);

      // Going back: the browser fires popstate and then hashchange for the same traversal.
      window.history.replaceState(null, '', '#/albums');
      window.dispatchEvent(new PopStateEvent('popstate'));
      window.dispatchEvent(new HashChangeEvent('hashchange'));
      expect(router.route).toEqual({ name: 'albums' });
      expect(entryChanges).toBe(2);
    } finally {
      window.removeEventListener(ENTRY_CHANGE_EVENT, countEntryChange);
    }
  });

  describe('tapping a link', () => {
    /** Returns whether the router took over the click. jsdom then never follows the link. */
    function tap(link: HTMLElement, init: MouseEventInit = {}): boolean {
      let claimed = false;
      const recordAndCancel = (event: Event) => {
        claimed = event.defaultPrevented;
        event.preventDefault();
      };
      window.addEventListener('click', recordAndCancel, { once: true });
      link.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ...init }));
      return claimed;
    }

    function addLink(attributes: Record<string, string>): HTMLAnchorElement {
      const link = document.createElement('a');
      for (const [name, value] of Object.entries(attributes)) link.setAttribute(name, value);
      link.append(document.createElement('span'));
      document.body.append(link);
      return link;
    }

    afterEach(() => document.body.replaceChildren());

    it('routes an in-app link through the History API', () => {
      router = new Router(window);
      const link = addLink({ href: '#/artist/k%3A7' });
      const before = window.history.length;
      expect(tap(link.firstElementChild as HTMLElement)).toBe(true);
      expect(router.route).toEqual({ name: 'artist', id: 'k:7' });
      expect(window.location.hash).toBe('#/artist/k%3A7');
      expect(window.history.length).toBe(before + 1);
    });

    it('leaves other links and modified clicks to the browser', () => {
      router = new Router(window);
      expect(tap(addLink({ href: 'https://kodi.tv/' }))).toBe(false);
      expect(tap(addLink({ href: '#/settings', target: '_blank' }))).toBe(false);
      expect(tap(addLink({ href: '#/settings' }), { metaKey: true })).toBe(false);
      expect(router.route).toEqual({ name: 'library' });
    });
  });

  describe('with a transition', () => {
    type Call = { change: RouteChange; apply: () => void };

    function recordingRouter(): Call[] {
      const calls: Call[] = [];
      router = new Router(window, (apply, change) => calls.push({ apply, change }));
      return calls;
    }

    afterEach(() => document.body.replaceChildren());

    it('changes the route and announces the entry only when the transition applies it', () => {
      const calls = recordingRouter();
      let entryChanges = 0;
      const countEntryChange = () => entryChanges++;
      window.addEventListener(ENTRY_CHANGE_EVENT, countEntryChange);
      try {
        router!.navigate({ name: 'settings' });
        expect(window.location.hash).toBe('#/settings');
        expect(router!.route).toEqual({ name: 'library' });
        expect(entryChanges).toBe(0);

        calls[0]!.apply();
        expect(router!.route).toEqual({ name: 'settings' });
        expect(entryChanges).toBe(1);
      } finally {
        window.removeEventListener(ENTRY_CHANGE_EVENT, countEntryChange);
      }
    });

    it('passes the tapped link', () => {
      const calls = recordingRouter();
      const link = document.createElement('a');
      link.setAttribute('href', '#/album/k%3A3');
      document.body.append(link);
      link.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
      expect(calls[0]!.change).toEqual({
        from: { name: 'library' },
        to: { name: 'album', id: 'k:3' },
        link,
        browserAnimated: false,
      });
    });

    it('reports a traversal that the browser animates itself', () => {
      const calls = recordingRouter();
      window.history.replaceState(null, '', '#/albums');
      const popstate = new PopStateEvent('popstate');
      Object.defineProperty(popstate, 'hasUAVisualTransition', { value: true });
      window.dispatchEvent(popstate);
      expect(calls[0]!.change).toMatchObject({ link: null, browserAnimated: true });
    });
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
    const original = window.history.replaceState.bind(window.history);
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
