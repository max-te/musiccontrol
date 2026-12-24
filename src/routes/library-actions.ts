import { m } from '../lib/i18n';
import type { AlbumId } from '../lib/library/ids';
import type { ArtistRef } from '../lib/library/types';
import type { Route } from '../lib/router/router.svelte';
import type { SheetAction } from '../ui/action-sheet';

/**
 * The "Go to album" and "Go to artist" entries. Entries that lead to the page already open are
 * left out. With several artists, `chooseArtist` asks which one.
 */
export function navigationActions({
  route,
  albumId,
  artists,
  disabled,
  navigate,
  chooseArtist,
}: {
  route: Route;
  albumId: AlbumId | undefined;
  artists: readonly ArtistRef[];
  disabled: boolean;
  navigate: (route: Route) => void;
  chooseArtist: (artists: readonly ArtistRef[]) => void;
}): SheetAction[] {
  const actions: SheetAction[] = [];
  if (albumId && !(route.name === 'album' && route.id === albumId)) {
    actions.push({
      label: m.go_to_album(),
      disabled,
      onselect: () => navigate({ name: 'album', id: albumId }),
    });
  }
  const others = artists.filter((artist) => !(route.name === 'artist' && route.id === artist.id));
  const [only] = others;
  if (only) {
    actions.push({
      label: m.go_to_artist(),
      disabled,
      onselect: () =>
        others.length === 1 ? navigate({ name: 'artist', id: only.id }) : chooseArtist(others),
    });
  }
  return actions;
}
