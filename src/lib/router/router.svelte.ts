import { parseAlbumId, type AlbumId } from '../library/ids';

export type Route = { name: 'albums' } | { name: 'album'; id: AlbumId } | { name: 'settings' };

export function parseHash(hash: string): Route {
  const parts = hash.replace(/^#/, '').split('/').filter(Boolean);
  if (parts[0] === 'settings' && parts.length === 1) return { name: 'settings' };
  if (parts[0] === 'album' && parts.length === 2) {
    let raw: string;
    try {
      raw = decodeURIComponent(parts[1]!);
    } catch {
      return { name: 'albums' };
    }
    const id = parseAlbumId(raw);
    if (id) return { name: 'album', id };
  }
  return { name: 'albums' };
}

export function hrefFor(route: Route): string {
  switch (route.name) {
    case 'albums':
      return '#/albums';
    case 'album':
      return `#/album/${encodeURIComponent(route.id)}`;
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

  destroy(): void {
    this.#window.removeEventListener('hashchange', this.#onHashChange);
  }
}
