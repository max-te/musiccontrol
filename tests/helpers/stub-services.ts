import { render } from '@testing-library/svelte';
import type { Component } from 'svelte';
import { vi } from 'vitest';
import type { Services } from '../../src/app/services';
import { liveShelves, type ShelfSize } from '../../src/lib/library/live-shelves';
import { HISTORY_SHELVES, type Shelf } from '../../src/lib/library/shelves';
import type { AlbumSummary } from '../../src/lib/library/types';
import { changeOf, connectionGate, makeLive } from '../../src/lib/live-resource.svelte';
import { helperGate } from '../../src/lib/playlists/availability';
import type { PlaylistEditor } from '../../src/lib/playlists/playlist-editor.svelte';
import { RecentPlaylists } from '../../src/lib/playlists/recent-playlists.svelte';
import ServicesHost from './ServicesHost.svelte';
import { StubConnection } from './stub-connection.svelte';
import { StubPlayer } from './stub-player.svelte';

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
  const player = new StubPlayer();
  const loaders = shelfLoaders();
  const gate = connectionGate(connection, window);
  const live = makeLive(gate);
  const { shelves, shelfPages } = liveShelves(
    live,
    {
      // The stub has no maintenance jobs.
      scanFinished: () => () => {},
      reconnected: (markStale) => gate.onOpen(markStale),
      trackChanged: changeOf(() => player.item?.trackId),
    },
    (shelf: Shelf, size: ShelfSize) =>
      size === 'shelf'
        ? loaders.shelf[shelf]()
        : loaders.page[shelf as (typeof HISTORY_SHELVES)[number]](),
  );
  const playlists = makeLive(helperGate(gate, connection))(() => playlistService.list(), {
    on: [
      (markStale) => gate.onOpen(markStale),
      (markStale) => playlistService.onChange(() => markStale()),
    ],
  });
  const stub = {
    connection,
    playlistService,
    /** Screens that open a playlist need a test to say how; see Playlist.test.ts. */
    openPlaylist: vi.fn((_name: string): PlaylistEditor => {
      throw new Error('openPlaylist is not stubbed');
    }),
    playlists,
    recentPlaylists: new RecentPlaylists(),
    playback: { playTracks: vi.fn(async () => {}) },
    queueService: {
      playNext: vi.fn(async () => {}),
      addToQueue: vi.fn(async () => {}),
      startPartyMode: vi.fn(async () => {}),
    },
    player,
    shelves: withLoads(shelves, loaders.shelf),
    shelfPages: withLoads(shelfPages, loaders.page),
    router: { navigate: vi.fn(), replace: vi.fn() },
    artwork: () => undefined,
  };
  return {
    ...stub,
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
  return render(ServicesHost, {
    props: {
      services,
      component: component as unknown as Component<Record<string, unknown>>,
      props,
    },
  });
}
