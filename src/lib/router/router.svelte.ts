import {
  parseAlbumId,
  parseArtistId,
  parseGenreId,
  type AlbumId,
  type ArtistId,
  type GenreId,
} from '../library/ids';

export type Route =
  | { name: 'albums' }
  | { name: 'album'; id: AlbumId }
  | { name: 'artists' }
  | { name: 'artist'; id: ArtistId }
  | { name: 'search'; query: string }
  | { name: 'genre'; id: GenreId }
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
    if (name === 'settings') return { name: 'settings' };
    if (name === 'artists') return { name: 'artists' };
    if (name === 'search') return { name: 'search', query: params.get('q') ?? '' };
  } else if (rest.length === 0) {
    const decoded = decode(rawId) ?? '';
    if (name === 'album') {
      const id = parseAlbumId(decoded);
      if (id) return { name: 'album', id };
    }
    if (name === 'artist') {
      const id = parseArtistId(decoded);
      return id ? { name: 'artist', id } : { name: 'artists' };
    }
    if (name === 'genre') {
      const id = parseGenreId(decoded);
      return id ? { name: 'genre', id } : { name: 'search', query: '' };
    }
  }
  return { name: 'albums' };
}

export function hrefFor(route: Route): string {
  switch (route.name) {
    case 'albums':
      return '#/albums';
    case 'album':
      return `#/album/${encodeURIComponent(route.id)}`;
    case 'artists':
      return '#/artists';
    case 'artist':
      return `#/artist/${encodeURIComponent(route.id)}`;
    case 'search':
      return route.query ? `#/search?q=${encodeURIComponent(route.query)}` : '#/search';
    case 'genre':
      return `#/genre/${encodeURIComponent(route.id)}`;
    case 'settings':
      return '#/settings';
  }
}

export class Router {
  route = $state<Route>({ name: 'albums' });

  readonly #window: Window;
  readonly #onHashChange = () => {
    this.route = parseHash(this.#window.location.hash);
  };

  constructor(win: Window = window) {
    this.#window = win;
    this.route = parseHash(win.location.hash);
    win.addEventListener('hashchange', this.#onHashChange);
  }

  navigate(route: Route): void {
    this.#window.location.hash = hrefFor(route);
    this.route = route;
  }

  /** Like navigate(), without a new history entry (used while typing a search query). */
  replace(route: Route): void {
    try {
      this.#window.history.replaceState(this.#window.history.state, '', hrefFor(route));
    } catch {
      // WebKit throws SecurityError after ~100 replaceState calls in a short window; the URL just lags.
    }
    this.route = route;
  }

  destroy(): void {
    this.#window.removeEventListener('hashchange', this.#onHashChange);
  }
}
