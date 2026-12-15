import { render } from '@testing-library/svelte';
import type { Component } from 'svelte';
import { vi } from 'vite-plus/test';
import type { Services } from '../../src/app/services';
import { CachedList } from '../../src/lib/library/cached-list.svelte';
import { RecentPlaylists } from '../../src/lib/playlists/recent-playlists.svelte';
import ServicesHost from './ServicesHost.svelte';
import { StubConnection } from './stub-connection.svelte';

/** The members the playlist screens use; everything else is left out. */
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
  const stub = {
    connection: new StubConnection(),
    playlistService,
    playlists: new CachedList(() => playlistService.list()),
    recentPlaylists: new RecentPlaylists(),
    playback: { playTracks: vi.fn(async () => {}) },
    queueService: { playNext: vi.fn(async () => {}), addToQueue: vi.fn(async () => {}) },
    player: { item: null },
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
