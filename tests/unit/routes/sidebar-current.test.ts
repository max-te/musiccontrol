import { describe, expect, it } from 'vitest';
import { kodiAlbumId, kodiArtistId, kodiGenreId } from '../../../src/lib/library/ids';
import type { Route } from '../../../src/lib/router/router.svelte';
import { currentHref } from '../../../src/routes/sidebar-current';

const cases: [Route, string][] = [
  [{ name: 'library' }, '#/library'],
  [{ name: 'shelf', shelf: 'added' }, '#/library'],
  [{ name: 'albums' }, '#/albums'],
  [{ name: 'album', id: kodiAlbumId(3) }, '#/albums'],
  [{ name: 'artists' }, '#/artists'],
  [{ name: 'artist', id: kodiArtistId(1) }, '#/artists'],
  [{ name: 'folders', path: null }, '#/folders'],
  [{ name: 'folders', path: '/music/' }, '#/folders'],
  [{ name: 'search', query: 'abba' }, '#/search'],
  [{ name: 'genre', id: kodiGenreId(2) }, '#/search'],
  [{ name: 'playlists' }, '#/playlists'],
  [{ name: 'playlist', playlist: 'Rock/Pop & Más' }, '#/playlist/Rock%2FPop%20%26%20M%C3%A1s'],
  [{ name: 'settings' }, '#/settings'],
];

describe('currentHref', () => {
  it.each(cases)('marks one sidebar link for %o', (route, href) => {
    expect(currentHref(route)).toBe(href);
  });
});
