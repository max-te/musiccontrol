import type { Locator } from '@playwright/test';
import {
  ActionSheet,
  ActionSheetMenu,
  BackButton,
  Button,
  Link,
  PageMain,
  SearchField,
  Section,
} from './atoms';
import {
  AlbumGrid,
  AlbumShelf,
  ReorderableTrackList,
  TRACK_MENU_ACTIONS,
  TrackRowItem,
} from './lists';
import { NamedChildren } from './utility';

export const LibraryPage = PageMain({
  title: 'Mediathek',
  content: NamedChildren({
    sections: NamedChildren({
      albums: Link({ name: 'Alben', exact: true }),
      artists: Link({ name: 'Interpreten', exact: true }),
      playlists: Link({ name: 'Playlisten', exact: true }),
      folders: Link({ name: 'Ordner', exact: true }),
    }),
    recentlyAdded: AlbumShelf({
      title: 'Neu hinzugefügt',
      content: NamedChildren({
        seeAllLink: Link({ name: 'Alle anzeigen' }),
      }),
    }),
    randomAlbums: AlbumShelf({
      title: 'Zufällige Alben',
      content: NamedChildren({
        partyModeButton: Button({ name: 'Zufallsmix' }),
      }),
    }),
  }),
});

export const AlbumsPage = PageMain({
  title: 'Alben',
  content: NamedChildren({
    backButton: BackButton,
    grid: AlbumGrid(),
  }),
});

export function ShelfPage(title: string) {
  return PageMain({
    title,
    content: NamedChildren({
      backButton: BackButton,
      grid: AlbumGrid(),
    }),
  });
}

export function AlbumPage(title: string) {
  return PageMain({
    title,
    content: (locator: Locator) => ({
      ...NamedChildren({
        backButton: BackButton,
      })(locator),
      headerMenu: ActionSheetMenu({ sheetTitle: title, actions: TRACK_MENU_ACTIONS })(
        locator.locator('header'),
      ),
      artistButton: (name: string) => Button({ name })(locator),
      discHeading: (number: number) => locator.getByRole('heading', { name: `CD ${number}` }),
      track: (trackTitle: string) => TrackRowItem({ title: trackTitle })(locator),
    }),
  });
}

export const ArtistsPage = PageMain({
  title: 'Interpreten',
  content: (locator: Locator) => ({
    ...NamedChildren({
      backButton: BackButton,
    })(locator),
    artist: (name: string | RegExp) => Link({ name })(locator),
  }),
});

export function ArtistPage(name: string | RegExp) {
  return PageMain({
    title: name,
    content: NamedChildren({
      backButton: BackButton,
      albumsSection: Section({
        title: 'Alben',
        content: NamedChildren({
          grid: AlbumGrid(),
        }),
      }),
      appearsOnSection: Section({
        title: 'Erscheint auf',
        content: (locator: Locator) => ({
          track: (title: string) => TrackRowItem({ title })(locator),
        }),
      }),
    }),
  });
}

export function GenrePage(name: string) {
  return PageMain({
    title: name,
    content: NamedChildren({
      backButton: BackButton,
      grid: AlbumGrid(),
    }),
  });
}

export const SearchPage = PageMain({
  title: 'Suche',
  content: (locator: Locator) => ({
    ...NamedChildren({
      searchBox: SearchField(),
      artistsSection: Section({
        title: 'Interpreten',
        content: (section: Locator) => ({
          artist: (name: string | RegExp) => Link({ name })(section),
        }),
      }),
      albumsSection: Section({
        title: 'Alben',
        content: (section: Locator) => ({
          album: (name: string | RegExp) => Link({ name })(section),
        }),
      }),
      songsSection: Section({
        title: 'Titel',
        content: (section: Locator) => ({
          song: (title: string) => TrackRowItem({ title })(section),
        }),
      }),
    })(locator),
    genresHeading: locator.getByRole('heading', { name: 'Genres' }),
    genre: (name: string) => Link({ name, exact: true })(locator),
  }),
});

export const PlaylistsPage = PageMain({
  title: 'Playlisten',
  content: (locator: Locator) => ({
    ...NamedChildren({
      backButton: BackButton,
      newPlaylistButton: Button({ name: 'Neue Playlist' }),
    })(locator),
    emptyMessage: locator.getByText('Noch keine Playlists'),
    playlist: (name: string | RegExp) => Link({ name, exact: typeof name === 'string' })(locator),
  }),
});

export const PLAYLIST_HEADER_ACTIONS = [
  'Als Nächstes spielen',
  'Zur Warteschlange hinzufügen',
  'Umbenennen',
  'Löschen',
] as const;

export const PLAYLIST_ROW_ACTIONS = [
  'Als Nächstes spielen',
  'Zur Warteschlange hinzufügen',
  'Nach oben',
  'Nach unten',
  'Aus Playlist entfernen',
] as const;

export function PlaylistPage(name: string) {
  return PageMain({
    title: name,
    content: (locator: Locator) => ({
      ...NamedChildren({
        backButton: BackButton,
        playButton: Button({ name: 'Abspielen' }),
        tracks: ReorderableTrackList({ rowActions: PLAYLIST_ROW_ACTIONS }),
        deleteConfirm: ActionSheet({
          title: `„${name}“ löschen?`,
          content: NamedChildren({
            confirmButton: Button({ name: 'Löschen' }),
          }),
        }),
      })(locator),
      headerMenu: ActionSheetMenu({ sheetTitle: name, actions: PLAYLIST_HEADER_ACTIONS })(
        locator.locator('header'),
      ),
    }),
  });
}

export function FoldersPage(title: string) {
  return PageMain({
    title,
    content: (locator: Locator) => ({
      ...NamedChildren({
        backButton: BackButton,
        playButton: Button({ name: 'Abspielen' }),
        shuffleButton: Button({ name: 'Zufällig' }),
      })(locator),
      entry: (name: string | RegExp) => Link({ name })(locator),
      file: (name: string | RegExp) => Button({ name })(locator),
      fileMenu: (filename: string) =>
        ActionSheetMenu({
          sheetTitle: filename,
          actions: TRACK_MENU_ACTIONS,
        })(locator.getByRole('listitem').filter({ hasText: filename })),
    }),
  });
}

export const SettingsPage = PageMain({
  title: 'Einstellungen',
  content: (locator: Locator) => ({
    ...NamedChildren({
      scanButton: Button({ name: 'Bibliothek aktualisieren' }),
      reloadMirrorButton: Button({ name: 'Von Kodi neu laden' }),
    })(locator),
    liveStatus: locator.getByText('WebSocket (live)'),
    scanningStatus: locator.getByText('Wird aktualisiert …'),
    mirrorReadyStatus: locator.getByText(/\d+ Titel · Stand/),
  }),
});
