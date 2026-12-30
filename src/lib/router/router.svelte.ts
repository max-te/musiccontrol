import {
  parseAlbumId,
  parseArtistId,
  parseGenreId,
  type AlbumId,
  type ArtistId,
  type GenreId,
} from '../library/ids';
import { isHistoryShelf, type HistoryShelf } from '../library/shelves';

export type Route =
  | { name: 'library' }
  | { name: 'shelf'; shelf: HistoryShelf }
  | { name: 'albums' }
  | { name: 'album'; id: AlbumId }
  | { name: 'artists' }
  | { name: 'artist'; id: ArtistId }
  | { name: 'folders'; path: string | null }
  | { name: 'search'; query: string }
  | { name: 'genre'; id: GenreId }
  | { name: 'playlists' }
  | { name: 'playlist'; playlist: string }
  | { name: 'settings' };

function decode(raw: string): string | null {
  try {
    return decodeURIComponent(raw);
  } catch {
    return null;
  }
}

export function parseHash(hash: string): Route {
  const raw = hash.replace(/^#/, '');
  const queryStart = raw.indexOf('?');
  const path = queryStart >= 0 ? raw.slice(0, queryStart) : raw;
  // eslint-disable-next-line svelte/prefer-svelte-reactivity -- one-shot parse, not reactive state
  const params = new URLSearchParams(queryStart >= 0 ? raw.slice(queryStart + 1) : '');
  const [name, rawId, ...rest] = path.split('/').filter(Boolean);

  if (rawId === undefined) {
    if (name === 'library') return { name: 'library' };
    if (name === 'albums') return { name: 'albums' };
    if (name === 'settings') return { name: 'settings' };
    if (name === 'artists') return { name: 'artists' };
    if (name === 'folders') return { name: 'folders', path: params.get('path') || null };
    if (name === 'playlists' || name === 'playlist') return { name: 'playlists' };
    if (name === 'search') return { name: 'search', query: params.get('q') ?? '' };
  } else if (rest.length === 0) {
    const decoded = decode(rawId) ?? '';
    if (name === 'library' && isHistoryShelf(decoded)) return { name: 'shelf', shelf: decoded };
    if (name === 'album') {
      const id = parseAlbumId(decoded);
      if (id) return { name: 'album', id };
    }
    if (name === 'artist') {
      const id = parseArtistId(decoded);
      return id ? { name: 'artist', id } : { name: 'artists' };
    }
    if (name === 'playlist') {
      return decoded ? { name: 'playlist', playlist: decoded } : { name: 'playlists' };
    }
    if (name === 'genre') {
      const id = parseGenreId(decoded);
      return id ? { name: 'genre', id } : { name: 'search', query: '' };
    }
  }
  return { name: 'library' };
}

export function hrefFor(route: Route): string {
  switch (route.name) {
    case 'library':
      return '#/library';
    case 'shelf':
      return `#/library/${route.shelf}`;
    case 'albums':
      return '#/albums';
    case 'album':
      return `#/album/${encodeURIComponent(route.id)}`;
    case 'artists':
      return '#/artists';
    case 'artist':
      return `#/artist/${encodeURIComponent(route.id)}`;
    case 'folders':
      return route.path ? `#/folders?path=${encodeURIComponent(route.path)}` : '#/folders';
    case 'search':
      return route.query ? `#/search?q=${encodeURIComponent(route.query)}` : '#/search';
    case 'genre':
      return `#/genre/${encodeURIComponent(route.id)}`;
    case 'playlists':
      return '#/playlists';
    case 'playlist':
      return `#/playlist/${encodeURIComponent(route.playlist)}`;
    case 'settings':
      return '#/settings';
  }
}

/** Fired on the window when another history entry becomes current. */
export const ENTRY_CHANGE_EVENT = 'mc:entrychange';

/** One change to another history entry. */
export type RouteChange = {
  from: Route;
  to: Route;
  /** The in-app link whose tap caused the change, if any. */
  link: HTMLAnchorElement | null;
  /** True when the browser animates the change itself, as in an iOS swipe back. */
  browserAnimated: boolean;
};

/** Shows a route change. It may animate the change, but it must call `apply` exactly once. */
export type RouteTransition = (apply: () => void, change: RouteChange) => void;

const applyAtOnce: RouteTransition = (apply) => apply();

function isPlainLeftClick(event: MouseEvent): boolean {
  return event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
}

/**
 * Hash routes, changed only through the History API. An iOS home-screen app reloads the page after
 * a fragment navigation, which also adds a second history entry. Taps on in-app links and assignments
 * to location.hash are fragment navigations. pushState is not a navigation, so the router uses it.
 */
export class Router {
  route = $state<Route>({ name: 'library' });

  readonly #window: Window;
  readonly #transition: RouteTransition;
  /** The hash of the shown route, so popstate and hashchange for one traversal count once. */
  #shownHash: string;

  readonly #onLocationChange = (event: Event) => {
    if (this.#window.location.hash === this.#shownHash) return;
    this.#show(parseHash(this.#window.location.hash), {
      link: null,
      browserAnimated: event instanceof PopStateEvent && event.hasUAVisualTransition === true,
    });
  };

  readonly #onClick = (event: MouseEvent) => {
    if (event.defaultPrevented || !isPlainLeftClick(event)) return;
    const link = event.target instanceof Element ? event.target.closest('a') : null;
    if (!link || link.hasAttribute('target') || link.hasAttribute('download')) return;
    const href = link.getAttribute('href');
    if (!href?.startsWith('#')) return;
    event.preventDefault();
    this.#navigate(parseHash(href), link);
  };

  constructor(win: Window = window, transition: RouteTransition = applyAtOnce) {
    this.#window = win;
    this.#transition = transition;
    this.#shownHash = win.location.hash;
    this.route = parseHash(win.location.hash);
    win.addEventListener('popstate', this.#onLocationChange);
    win.addEventListener('hashchange', this.#onLocationChange);
    win.document.addEventListener('click', this.#onClick);
  }

  navigate(route: Route): void {
    this.#navigate(route, null);
  }

  /** Like navigate(), without a new history entry (used while typing a search query). */
  replace(route: Route): void {
    try {
      this.#window.history.replaceState(this.#window.history.state, '', hrefFor(route));
    } catch {
      // WebKit throws SecurityError after ~100 replaceState calls in a short window; the URL just lags.
    }
    this.#shownHash = this.#window.location.hash;
    this.route = route;
  }

  destroy(): void {
    this.#window.removeEventListener('popstate', this.#onLocationChange);
    this.#window.removeEventListener('hashchange', this.#onLocationChange);
    this.#window.document.removeEventListener('click', this.#onClick);
  }

  #navigate(route: Route, link: HTMLAnchorElement | null): void {
    const href = hrefFor(route);
    if (href === this.#window.location.hash) {
      this.route = route;
      return;
    }
    this.#window.history.pushState(null, '', href);
    this.#show(route, { link, browserAnimated: false });
  }

  #show(route: Route, cause: Pick<RouteChange, 'link' | 'browserAnimated'>): void {
    this.#shownHash = this.#window.location.hash;
    // The entry change event goes inside the transition, because scroll memory reacts to it.
    // A view transition must capture the old page before the scroll position changes.
    this.#transition(
      () => {
        this.route = route;
        this.#window.dispatchEvent(new Event(ENTRY_CHANGE_EVENT));
      },
      { from: this.route, to: route, ...cause },
    );
  }
}
