import { sameFolderPath } from '../lib/files/paths';
import { m } from '../lib/i18n';
import type { AlbumId } from '../lib/library/ids';
import type { ArtistRef } from '../lib/library/types';
import type { Route } from '../lib/router/router.svelte';
import type { SheetAction } from '../ui/action-sheet';

/**
 * The "Go to album", "Go to artist", and "Go to folder" entries. Entries that lead to the page
 * already open are left out. With several artists, `chooseArtist` asks which one.
 */
export function navigationActions({
  route,
  albumId,
  artists,
  folderPath = null,
  disabled,
  navigate,
  chooseArtist,
}: {
  route: Route;
  albumId: AlbumId | undefined;
  artists: readonly ArtistRef[];
  folderPath?: string | null;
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
  if (
    folderPath &&
    !(route.name === 'folders' && route.path !== null && sameFolderPath(route.path, folderPath))
  ) {
    actions.push({
      label: m.go_to_folder(),
      disabled,
      onselect: () => navigate({ name: 'folders', path: folderPath }),
    });
  }
  return actions;
}
