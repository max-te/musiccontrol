import type { Locator, Page } from '@playwright/test';
import {
  AlbumPage,
  AlbumsPage,
  ArtistPage,
  ArtistsPage,
  FoldersPage,
  GenrePage,
  LibraryPage,
  PlaylistPage,
  PlaylistsPage,
  SearchPage,
  SettingsPage,
  ShelfPage,
} from './pages';
import {
  ConnectionBanner,
  CreatePlaylistDialog,
  MiniPlayer,
  NowPlayingSheet,
  PlayerBar,
  PlaylistPicker,
  QueuePanel,
  RenamePlaylistDialog,
  Sidebar,
  TabBar,
  Toasts,
} from './shell';
import { NamedChildren, type TestElementOf } from './utility';

export function App() {
  return (parent: Locator) => ({
    ...NamedChildren({
      tabBar: TabBar(),
      miniPlayer: MiniPlayer(),
      sidebar: Sidebar(),
      playerBar: PlayerBar(),
      queuePanel: QueuePanel(),
      nowPlaying: NowPlayingSheet(),
      playlistPicker: PlaylistPicker,
      createPlaylistDialog: CreatePlaylistDialog,
      renamePlaylistDialog: RenamePlaylistDialog,
      toasts: Toasts(),
      connectionBanner: ConnectionBanner(),
      library: LibraryPage,
      albums: AlbumsPage,
      artists: ArtistsPage,
      search: SearchPage,
      playlists: PlaylistsPage,
      settings: SettingsPage,
    })(parent),
    album: (title: string) => AlbumPage(title)(parent),
    artist: (name: string | RegExp) => ArtistPage(name)(parent),
    genre: (name: string) => GenrePage(name)(parent),
    shelf: (title: string) => ShelfPage(title)(parent),
    folders: (title = 'Ordner') => FoldersPage(title)(parent),
    playlist: (name: string) => PlaylistPage(name)(parent),
  });
}

export type AppModel = TestElementOf<typeof App>;

export function createApp(page: Page): AppModel {
  return App()(page.getByRole('document'));
}
