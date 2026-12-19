import type { AlbumId, ArtistId, GenreId } from '../lib/library/ids';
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
import { CachedList } from '../lib/library/cached-list.svelte';
import {
  connectionGate,
  makeLive,
  type LiveResource,
  type RefreshTrigger,
} from '../lib/live-resource.svelte';
import { KodiLiveRepository } from '../lib/library/kodi-live-repository';
import { LibraryMaintenanceStore } from '../lib/library/maintenance.svelte';
import { SEARCH_DELAY_MS, SearchStore } from '../lib/library/search-store.svelte';
import {
  HISTORY_SHELVES,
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
import { PlaylistEditor } from '../lib/playlists/playlist-editor.svelte';
import { PlaylistService } from '../lib/playlists/playlist-service';
import { RecentPlaylists } from '../lib/playlists/recent-playlists.svelte';
import { PlayerStore } from '../lib/player/player-store.svelte';
import { QueueService } from '../lib/queue/queue-service';
import { QueueStore } from '../lib/queue/queue-store.svelte';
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
  /** The Library page shelves. */
  shelves: Record<Shelf, CachedList<AlbumSummary>>;
  /** The longer lists on the see-all pages. */
  shelfPages: Record<HistoryShelf, CachedList<AlbumSummary>>;
  search: SearchStore;
  playback: PlaybackService;
  volumeControl: VolumeControl;
  player: PlayerStore;
  mediaSession: MediaSessionBridge;
  queue: QueueStore;
  queueService: QueueService;
  playlistService: PlaylistService;
  openPlaylist: (name: string) => PlaylistEditor;
  playlists: CachedList<string>;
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
  const libraryChanged: RefreshTrigger = (markStale) => {
    const stops = [
      maintenance.onJobFinished(() => {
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
  const detailOptions = {
    on: [libraryChanged, reconnected],
    staleWhenUnwatched: true,
  };
  const shelfList = (shelf: Shelf, limit: number) =>
    new CachedList(() => loadShelf(api, shelf, limit));
  const shelves = {
    played: shelfList('played', SHELF_LIMIT),
    added: shelfList('added', SHELF_LIMIT),
    top: shelfList('top', SHELF_LIMIT),
    random: shelfList('random', SHELF_LIMIT),
  };
  const shelfPages = Object.fromEntries(
    HISTORY_SHELVES.map((shelf) => [shelf, shelfList(shelf, SEE_ALL_LIMIT)]),
  ) as Record<HistoryShelf, CachedList<AlbumSummary>>;
  const search = new SearchStore(library, {
    isConnected: () => connection.status === 'connected',
    delayMs: () => (library.source === 'mirror' ? 0 : SEARCH_DELAY_MS),
  });
  const player = new PlayerStore(api);
  const commands = new CommandQueue();
  const playback = new PlaybackService(api, {
    activePlayerId: () => player.playerId,
    volumeMode: DEFAULT_VOLUME_MODE,
    commands,
  });
  const volumeControl = new VolumeControl(win.localStorage);
  const queue = new QueueStore(api);
  const queueService = new QueueService(api, {
    commands,
    activePlayerId: () => player.playerId,
    onChanged: () => {
      queue.scheduleReload();
      // Party mode on/off and jumps change player state that may not be notified.
      void player.resync().catch(logBackground('Player resync'));
    },
  });
  const recentPlaylists = new RecentPlaylists();
  const playlistService = new PlaylistService(api, {
    recent: recentPlaylists,
    tracksByFile: () => library.tracksByFile(),
  });
  const playlists = new CachedList(() => playlistService.list());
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
    playlistService.onChange(() => void playlists.refreshIfLoaded()),
    mediaSession.start(),
    maintenance.start(),
    maintenance.onJobFinished(() => {
      void mirror.check();
      // Shelves always come from Kodi, so they refresh whatever the library source is.
      for (const list of [...Object.values(shelves), ...Object.values(shelfPages)]) {
        void list.refreshIfLoaded();
      }
    }),
    library.onSnapshotChanged(() => void search.run()),
    connection.onConnected((info) => {
      player.setPolling(connection.mode === 'http');
      maintenance.setPolling(connection.mode === 'http');
      queue.setPolling(connection.mode === 'http');
      void queue.reload().catch(logBackground('Queue reload'));
      void player.resync().catch(logBackground('Player resync'));
      void maintenance
        .resync({ missedNotifications: info.fresh })
        .catch(logBackground('Maintenance resync'));
      void search.run();
      void mirror.check();
      void playlists.refreshIfLoaded();
    }),
  ];

  const onVisibility = () => {
    if (win.document.visibilityState === 'visible') {
      void connection.enterForeground();
      void playlists.refreshIfLoaded();
    } else {
      connection.enterBackground();
    }
  };
  win.document.addEventListener('visibilitychange', onVisibility);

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
    shelves,
    shelfPages,
    search,
    playback,
    player,
    mediaSession,
    volumeControl,
    queue,
    queueService,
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
      for (const stop of stops) stop();
      search.dispose();
      router.destroy();
      gate.stop();
      connection.stop();
    },
  };
}
