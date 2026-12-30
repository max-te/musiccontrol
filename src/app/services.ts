import type { AlbumId, ArtistId, GenreId } from '../lib/library/ids';
import { FilesService } from '../lib/files/files-service';
import { TagInspector } from '../lib/files/tag-inspector.svelte';
import type { FolderListing, MusicSource } from '../lib/files/types';
import { artworkUrl, type ArtworkRef } from '../lib/artwork/artwork';
import { Connection } from '../lib/connection/connection.svelte';
import {
  resolveEndpoints,
  type ConnectionOverrides,
  type Endpoints,
} from '../lib/connection/endpoints';
import { describeKodi } from '../lib/connection/probe';
import { loadOverrides, saveOverrides } from '../lib/connection/settings';
import { KodiApi } from '../lib/kodi/api/api';
import { HttpTransport } from '../lib/kodi/rpc/http-transport';
import { WebSocketTransport } from '../lib/kodi/rpc/websocket-transport';
import {
  changeOf,
  connectionGate,
  makeLive,
  type LiveResource,
  type RefreshTrigger,
} from '../lib/live-resource.svelte';
import { liveShelves } from '../lib/library/live-shelves';
import { KodiLiveRepository } from '../lib/library/kodi-live-repository';
import { LibraryMaintenanceStore } from '../lib/library/maintenance.svelte';
import { SEARCH_DELAY_MS, SearchStore } from '../lib/library/search-store.svelte';
import {
  loadShelf,
  SEE_ALL_LIMIT,
  SHELF_LIMIT,
  type HistoryShelf,
  type Shelf,
} from '../lib/library/shelves';
import type {
  AlbumDetail,
  AlbumSummary,
  ArtistDetail,
  ArtistSummary,
  GenreSummary,
} from '../lib/library/types';
import { FallbackRepository, settleWithin } from '../lib/mirror/fallback-repository.svelte';
import { MediaSessionBridge } from '../lib/media-session/media-session.svelte';
import { MirrorRepository } from '../lib/mirror/mirror-repository';
import { MirrorSync } from '../lib/mirror/mirror-sync.svelte';
import { IndexedDbMirrorStore } from '../lib/mirror/store';
import { CommandQueue } from '../lib/playback/command-queue';
import { PlaybackService } from '../lib/playback/playback-service';
import { VolumeControl } from '../lib/playback/volume-control.svelte';
import { DEFAULT_VOLUME_MODE } from '../lib/playback/volume-mode';
import { helperGate } from '../lib/playlists/availability';
import { PlaylistEditor } from '../lib/playlists/playlist-editor.svelte';
import { PlaylistService } from '../lib/playlists/playlist-service';
import { RecentPlaylists } from '../lib/playlists/recent-playlists.svelte';
import { PlayerStore } from '../lib/player/player-store.svelte';
import { Queue } from '../lib/queue/queue.svelte';
import { Router } from '../lib/router/router.svelte';
import { startScrollMemory } from '../lib/router/scroll-memory';
import { createCoverTransition } from '../ui/cover-transition';

type GenreAlbums = { genre: GenreSummary; albums: AlbumSummary[] };

export interface Services {
  connection: Connection;
  library: FallbackRepository;
  mirror: MirrorSync;
  albums: LiveResource<AlbumSummary[]>;
  artists: LiveResource<ArtistSummary[]>;
  genres: LiveResource<GenreSummary[]>;
  /** A detail page's data. Refreshes only while watched. */
  album: (id: AlbumId) => LiveResource<AlbumDetail>;
  artist: (id: ArtistId) => LiveResource<ArtistDetail>;
  genre: (id: GenreId) => LiveResource<GenreAlbums>;
  musicSources: LiveResource<MusicSource[]>;
  librarySources: LiveResource<MusicSource[]>;
  folder: (path: string) => LiveResource<FolderListing>;
  tagInspector: TagInspector;
  /** The Library page shelves. */
  shelves: Record<Shelf, LiveResource<AlbumSummary[]>>;
  /** The longer lists on the see-all pages. */
  shelfPages: Record<HistoryShelf, LiveResource<AlbumSummary[]>>;
  search: SearchStore;
  playback: PlaybackService;
  volumeControl: VolumeControl;
  player: PlayerStore;
  mediaSession: MediaSessionBridge;
  queue: Queue;
  playlistService: PlaylistService;
  openPlaylist: (name: string) => PlaylistEditor;
  playlists: LiveResource<string[]>;
  recentPlaylists: RecentPlaylists;
  maintenance: LibraryMaintenanceStore;
  router: Router;
  endpoints: Endpoints;
  overrides: ConnectionOverrides;
  artwork: (ref: ArtworkRef | undefined) => string | undefined;
  saveOverrides: (overrides: ConnectionOverrides) => void;
  describeKodi: () => Promise<string>;
  stop: () => void;
}

function logBackground(what: string) {
  return (error: unknown) => console.warn(`${what} failed`, error);
}

/** How long library calls wait for the stored mirror at startup (guards against iOS IndexedDB hangs). */
const MIRROR_LOAD_WAIT_MS = 1500;

/** The only place that wires Kodi-specific modules to the rest of the app. */
export function createServices(win: Window = window): Services {
  const overrides = loadOverrides(win.localStorage);
  const endpoints = resolveEndpoints(win.location, overrides, import.meta.env.DEV);

  const connection = new Connection({
    endpoints,
    transports: {
      websocket: (url) => new WebSocketTransport(url),
      http: (url) => new HttpTransport(url),
    },
  });
  const api = new KodiApi(connection.client);
  const maintenance = new LibraryMaintenanceStore(api);
  const mirror = new MirrorSync(api, {
    openStore: () => IndexedDbMirrorStore.open(win.indexedDB),
    isBusy: () => maintenance.busy,
    // Only called after load()/check() awaited IndexedDB, so `library` is initialised by then.
    onData: (data) => library.useMirror(new MirrorRepository(data)),
  });
  const library = new FallbackRepository(new KodiLiveRepository(api), {
    ready: settleWithin(mirror.load(), MIRROR_LOAD_WAIT_MS),
  });
  if ('storage' in win.navigator) {
    void win.navigator.storage.persist().catch(logBackground('Persistent storage request'));
  }
  const gate = connectionGate(connection, win);
  const live = makeLive(gate);
  const reconnected: RefreshTrigger = (markStale) => gate.onOpen(markStale);
  // With a mirror, the lists refresh when the new snapshot arrives. A mirror that can no longer be
  // saved keeps answering as of its last sync until the app is reopened (spec §8).
  const scanFinished: RefreshTrigger = (markStale) => maintenance.onJobFinished(markStale);
  const libraryChanged: RefreshTrigger = (markStale) => {
    const stops = [
      scanFinished(() => {
        if (library.source === 'live') markStale();
      }),
      library.onSnapshotChanged(markStale),
    ];
    return () => {
      for (const stop of stops) stop();
    };
  };
  const albums = live(() => library.getAlbums(), { on: [libraryChanged, reconnected] });
  const artists = live(() => library.getArtists(), { on: [libraryChanged, reconnected] });
  const genres = live(() => library.getGenres(), { on: [libraryChanged, reconnected] });
  const filesService = new FilesService(api, () => library.tracksByFile());
  const tagInspector = new TagInspector(api, { connection });
  const musicSources = live(() => filesService.getSources(), { on: [reconnected] });
  const librarySources = live(() => filesService.getLibrarySources(), {
    on: [libraryChanged, reconnected],
  });
  const detailOptions = {
    on: [libraryChanged, reconnected],
    staleWhenUnwatched: true,
  };
  const player = new PlayerStore(api);
  const trackChanged = changeOf(() => player.item?.trackId);
  // Shelves always come from Kodi, so they refresh whatever the library source is.
  const { shelves, shelfPages } = liveShelves(
    live,
    { scanFinished, reconnected, trackChanged },
    (shelf, size) => loadShelf(api, shelf, size === 'shelf' ? SHELF_LIMIT : SEE_ALL_LIMIT),
  );
  const search = new SearchStore(library, {
    isConnected: () => connection.status === 'connected',
    delayMs: () => (library.source === 'mirror' ? 0 : SEARCH_DELAY_MS),
  });
  const commands = new CommandQueue();
  const playback = new PlaybackService(api, {
    activePlayerId: () => player.playerId,
    volumeMode: DEFAULT_VOLUME_MODE,
    commands,
  });
  const volumeControl = new VolumeControl(win.localStorage);
  const queue = new Queue(api, {
    commands,
    activePlayerId: () => player.playerId,
    trackArtists: (id) => library.getTrackArtists(id),
    // Party mode, jumps, clears and idle enqueues change player state that may not be notified.
    onPlayerChanged: () => void player.resync().catch(logBackground('Player resync')),
  });
  const recentPlaylists = new RecentPlaylists();
  const playlistService = new PlaylistService(api, {
    recent: recentPlaylists,
    tracksByFile: () => library.tracksByFile(),
  });
  const playlistsChanged: RefreshTrigger = (markStale) =>
    playlistService.onChange(() => markStale());
  const playlists = makeLive(helperGate(gate, connection))(() => playlistService.list(), {
    on: [reconnected, playlistsChanged],
  });
  const router = new Router(win, createCoverTransition(win));
  const artwork = (ref: ArtworkRef | undefined) =>
    ref ? artworkUrl(ref, endpoints.httpBase) : undefined;
  const mediaSession = new MediaSessionBridge(win, {
    player,
    playback,
    artwork: (item) => artwork(item.artwork),
  });

  const stops = [
    startScrollMemory(win),
    player.start(),
    playlistService.start(),
    mediaSession.start(),
    maintenance.start(),
    maintenance.onJobFinished(() => {
      tagInspector.clear();
      void mirror.check();
    }),
    library.onSnapshotChanged(() => void search.run()),
    connection.onConnected((info) => {
      player.setPolling(connection.mode === 'http');
      maintenance.setPolling(connection.mode === 'http');
      queue.setPolling(connection.mode === 'http');
      if (win.document.visibilityState === 'hidden') return;
      void queue.reload().catch(logBackground('Queue reload'));
      void player.resync().catch(logBackground('Player resync'));
      void maintenance
        .resync({ missedNotifications: info.fresh })
        .catch(logBackground('Maintenance resync'));
      void search.run();
      void mirror.check();
    }),
  ];

  const onVisibility = () => {
    if (win.document.visibilityState === 'visible') {
      void connection.enterForeground();
    } else {
      connection.enterBackground();
    }
  };
  const onOnline = () => {
    if (win.document.visibilityState === 'visible') {
      void connection.enterForeground();
    }
  };
  win.document.addEventListener('visibilitychange', onVisibility);
  win.addEventListener('online', onOnline);

  if (win.document.visibilityState === 'hidden') connection.enterBackground();
  connection.start();

  return {
    connection,
    library,
    mirror,
    albums,
    artists,
    genres,
    album: (id) => live(() => library.getAlbum(id), detailOptions),
    artist: (id) => live(() => library.getArtist(id), detailOptions),
    genre: (id) => live(() => library.getGenreAlbums(id), detailOptions),
    musicSources,
    librarySources,
    folder: (path) => live(() => filesService.getDirectory(path), detailOptions),
    tagInspector,
    shelves,
    shelfPages,
    search,
    playback,
    player,
    mediaSession,
    volumeControl,
    queue,
    playlistService,
    openPlaylist: (name) => new PlaylistEditor(name, { service: playlistService, connection }),
    playlists,
    recentPlaylists,
    maintenance,
    router,
    endpoints,
    overrides,
    artwork,
    saveOverrides: (next) => {
      saveOverrides(win.localStorage, next);
      win.location.reload();
    },
    describeKodi: () => describeKodi(connection.client),
    stop: () => {
      win.document.removeEventListener('visibilitychange', onVisibility);
      win.removeEventListener('online', onOnline);
      for (const stop of stops) stop();
      tagInspector.clear();
      search.dispose();
      router.destroy();
      gate.stop();
      connection.stop();
    },
  };
}
