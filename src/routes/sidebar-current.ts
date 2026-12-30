import { hrefFor, type Route } from '../lib/router/router.svelte';

/** The href, without a search query, of the sidebar link to mark as current for a route. */
export function currentHref(route: Route): string {
  switch (route.name) {
    case 'library':
    case 'shelf':
      return hrefFor({ name: 'library' });
    case 'albums':
    case 'album':
      return hrefFor({ name: 'albums' });
    case 'artists':
    case 'artist':
      return hrefFor({ name: 'artists' });
    case 'folders':
      return hrefFor({ name: 'folders', path: null });
    case 'search':
    case 'genre':
      return hrefFor({ name: 'search', query: '' });
    case 'playlists':
    case 'playlist':
    case 'settings':
      return hrefFor(route);
  }
}
