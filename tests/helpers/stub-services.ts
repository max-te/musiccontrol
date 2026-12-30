import { render } from '@testing-library/svelte';
import type { Component } from 'svelte';
import { SvelteMap, SvelteSet } from 'svelte/reactivity';
import { vi } from 'vitest';
import type { Services } from '../../src/app/services';
import type { FolderExclusionReason, TagReport } from '../../src/lib/files/tag-inspector.svelte';
import type { FolderListing, MusicSource } from '../../src/lib/files/types';
import type { AlbumId, ArtistId, GenreId } from '../../src/lib/library/ids';
import { liveShelves, type ShelfSize } from '../../src/lib/library/live-shelves';
import { SearchStore } from '../../src/lib/library/search-store.svelte';
import { HISTORY_SHELVES, type Shelf } from '../../src/lib/library/shelves';
import type { AlbumSummary } from '../../src/lib/library/types';
import { changeOf, connectionGate, makeLive } from '../../src/lib/live-resource.svelte';
import { VolumeControl } from '../../src/lib/playback/volume-control.svelte';
import { helperGate } from '../../src/lib/playlists/availability';
import type { PlaylistEditor } from '../../src/lib/playlists/playlist-editor.svelte';
import { RecentPlaylists } from '../../src/lib/playlists/recent-playlists.svelte';
import type { Route } from '../../src/lib/router/router.svelte';
import ServicesHost from './ServicesHost.svelte';
import { StubConnection } from './stub-connection.svelte';
import { StubLibrary, StubMirror } from './stub-library.svelte';
import { StubPlayer } from './stub-player.svelte';
import { StubQueue } from './stub-queue.svelte';

function memoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (key) => data.get(key) ?? null,
    key: (index) => [...data.keys()][index] ?? null,
    removeItem: (key) => {
      data.delete(key);
    },
    setItem: (key, value) => {
      data.set(key, String(value));
    },
  };
}

/** Loaders that resolve to no albums until a test replaces them, one per shelf and size. */
function shelfLoaders() {
  const loader = () => vi.fn(async (): Promise<AlbumSummary[]> => []);
  return {
    shelf: { played: loader(), added: loader(), top: loader(), random: loader() },
    page: { played: loader(), added: loader(), top: loader() },
  };
}

/** Gives each resource the mock that loads it, so tests can set and count its reads. */
function withLoads<K extends string, R extends object, L>(
  resources: Record<K, R>,
  loads: Record<K, L>,
): Record<K, R & { load: L }> {
  return Object.fromEntries(
    (Object.keys(resources) as K[]).map((key) => [
      key,
      Object.assign(resources[key], { load: loads[key] }),
    ]),
  ) as Record<K, R & { load: L }>;
}

/** The members the screens under test use; everything else is left out. */
export function stubServices() {
  const changeListeners = new Set<(names: readonly string[]) => void>();
  const playlistService = {
    list: vi.fn(async (): Promise<string[]> => []),
    get: vi.fn(),
    create: vi.fn(async () => {}),
    add: vi.fn(async () => 0),
    remove: vi.fn(async () => {}),
    move: vi.fn(async () => {}),
    rename: vi.fn(async () => {}),
    delete: vi.fn(async () => {}),
    onChange: vi.fn((listener: (names: readonly string[]) => void) => {
      changeListeners.add(listener);
      return () => changeListeners.delete(listener);
    }),
  };
  const connection = new StubConnection();
  const library = new StubLibrary();
  const mirror = new StubMirror();
  const player = new StubPlayer();
  const queue = new StubQueue();
  const volumeControl = new VolumeControl(memoryStorage());
  const loaders = shelfLoaders();
  const gate = connectionGate(connection, window);
  const live = makeLive(gate);
  const reconnected = (markStale: () => void) => gate.onOpen(markStale);
  const albums = live(() => library.getAlbums(), { on: [reconnected] });
  const artists = live(() => library.getArtists(), { on: [reconnected] });
  const genres = live(() => library.getGenres(), { on: [reconnected] });
  const detailOptions = { on: [reconnected], staleWhenUnwatched: true };
  const album = vi.fn((id: AlbumId) => live(() => library.getAlbum(id), detailOptions));
  const artist = vi.fn((id: ArtistId) => live(() => library.getArtist(id), detailOptions));
  const genre = vi.fn((id: GenreId) => live(() => library.getGenreAlbums(id), detailOptions));
  const files = {
    getSources: vi.fn(async (): Promise<MusicSource[]> => []),
    getDirectory: vi.fn(async (path: string): Promise<FolderListing> => ({
      path,
      dirs: [],
      files: [],
    })),
  };
  const musicSources = live(() => files.getSources(), { on: [reconnected] });
  const folder = vi.fn((path: string) => live(() => files.getDirectory(path), detailOptions));
  const tagReports = new SvelteMap<string, TagReport>();
  const tagPending = new SvelteSet<string>();
  const folderReasons = new SvelteMap<string, FolderExclusionReason | null>();
  const tagInspector = {
    get available() {
      return connection.status === 'connected' && connection.mode === 'websocket';
    },
    get inspectingCount() {
      return tagPending.size;
    },
    reportFor: (file: string) => tagReports.get(file),
    isInspecting: (file: string) => tagPending.has(file),
    folderReasonFor: (folder: string) => folderReasons.get(folder),
    checkFolder: vi.fn(async () => {}),
    inspect: vi.fn(async (_files: readonly string[], _options?: { force?: boolean }) => {}),
    clear: vi.fn(() => {
      tagReports.clear();
      tagPending.clear();
      folderReasons.clear();
    }),
  };
  const searchDelay = { ms: 0 };
  const search = new SearchStore(library, {
    isConnected: () => connection.status === 'connected',
    delayMs: () => searchDelay.ms,
  });
  const { shelves, shelfPages } = liveShelves(
    live,
    {
      // The stub has no maintenance jobs.
      scanFinished: () => () => {},
      reconnected,
      trackChanged: changeOf(() => player.item?.trackId),
    },
    (shelf: Shelf, size: ShelfSize) =>
      size === 'shelf'
        ? loaders.shelf[shelf]()
        : loaders.page[shelf as (typeof HISTORY_SHELVES)[number]](),
  );
  const playlists = makeLive(helperGate(gate, connection))(() => playlistService.list(), {
    on: [reconnected, (markStale) => playlistService.onChange(() => markStale())],
  });
  const stub = {
    connection,
    library,
    mirror,
    albums,
    artists,
    genres,
    album,
    artist,
    genre,
    files,
    musicSources,
    folder,
    tagInspector,
    search,
    playlistService,
    /** Screens that open a playlist need a test to say how; see Playlist.test.ts. */
    openPlaylist: vi.fn((_name: string): PlaylistEditor => {
      throw new Error('openPlaylist is not stubbed');
    }),
    playlists,
    recentPlaylists: new RecentPlaylists(),
    playback: {
      playItems: vi.fn(async () => {}),
      playTracks: vi.fn(async () => {}),
      togglePause: vi.fn(async () => {}),
      next: vi.fn(async () => {}),
      previous: vi.fn(async () => {}),
      seek: vi.fn(async () => {}),
      setShuffle: vi.fn(async () => {}),
      cycleRepeat: vi.fn(async () => {}),
      toggleMute: vi.fn(async () => {}),
      setVolume: vi.fn(async () => {}),
      volumeUp: vi.fn(async () => {}),
      volumeDown: vi.fn(async () => {}),
    },
    volumeControl,
    queue,
    player,
    shelves: withLoads(shelves, loaders.shelf),
    shelfPages: withLoads(shelfPages, loaders.page),
    router: { route: { name: 'library' } as Route, navigate: vi.fn(), replace: vi.fn() },
    artwork: () => undefined,
  };
  return {
    ...stub,
    tagReports,
    tagPending,
    folderReasons,
    searchDelay,
    services: stub as unknown as Services,
    /** Reports a helper broadcast to the screens' onChange listeners. */
    emitChange: (names: readonly string[]) => {
      for (const listener of changeListeners) listener(names);
    },
  };
}

export function renderWithServices<Props extends Record<string, unknown>>(
  services: Services,
  component: Component<Props>,
  props: Props,
) {
  let current = props;
  const inner = component as unknown as Component<Record<string, unknown>>;
  const result = render(ServicesHost, {
    props: { services, component: inner, innerProps: current },
  });
  return {
    ...result,
    rerender: (next: Partial<Props>) => {
      current = { ...current, ...next };
      return result.rerender({ services, component: inner, innerProps: current });
    },
  };
}
