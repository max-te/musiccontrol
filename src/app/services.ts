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
import { KodiLiveRepository } from '../lib/library/kodi-live-repository';
import { LibraryMaintenanceStore } from '../lib/library/maintenance.svelte';
import type { LibraryRepository } from '../lib/library/repository';
import { SearchStore } from '../lib/library/search-store.svelte';
import type { AlbumSummary, ArtistSummary, GenreSummary } from '../lib/library/types';
import { CommandQueue } from '../lib/playback/command-queue';
import { PlaybackService } from '../lib/playback/playback-service';
import { DEFAULT_VOLUME_MODE } from '../lib/playback/volume-mode';
import { PlayerStore } from '../lib/player/player-store.svelte';
import { QueueService } from '../lib/queue/queue-service';
import { QueueStore } from '../lib/queue/queue-store.svelte';
import { Router } from '../lib/router/router.svelte';

export interface Services {
  connection: Connection;
  library: LibraryRepository;
  albums: CachedList<AlbumSummary>;
  artists: CachedList<ArtistSummary>;
  genres: CachedList<GenreSummary>;
  search: SearchStore;
  playback: PlaybackService;
  player: PlayerStore;
  queue: QueueStore;
  queueService: QueueService;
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
  const library = new KodiLiveRepository(api);
  const albums = new CachedList(() => library.getAlbums());
  const artists = new CachedList(() => library.getArtists());
  const genres = new CachedList(() => library.getGenres());
  const search = new SearchStore(library, {
    isConnected: () => connection.status === 'connected',
  });
  const player = new PlayerStore(api);
  const commands = new CommandQueue();
  const playback = new PlaybackService(api, {
    activePlayerId: () => player.playerId,
    volumeMode: DEFAULT_VOLUME_MODE,
    commands,
  });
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
  const maintenance = new LibraryMaintenanceStore(api);
  const router = new Router(win);

  const stops = [
    player.start(),
    maintenance.start(),
    maintenance.onJobFinished(() => {
      void albums.refreshIfLoaded();
      void artists.refreshIfLoaded();
      void genres.refreshIfLoaded();
    }),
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
    }),
  ];

  const onVisibility = () => {
    if (win.document.visibilityState === 'visible') void connection.checkAlive();
  };
  win.document.addEventListener('visibilitychange', onVisibility);

  connection.start();

  return {
    connection,
    library,
    albums,
    artists,
    genres,
    search,
    playback,
    player,
    queue,
    queueService,
    maintenance,
    router,
    endpoints,
    overrides,
    artwork: (ref) => (ref ? artworkUrl(ref, endpoints.httpBase) : undefined),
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
      connection.stop();
    },
  };
}
