import { untrack } from 'svelte';
import type { ConnectionStatus } from '../lib/connection/connection.svelte';
import type { NowPlaying } from '../lib/player/now-playing';

type Refreshable = { refresh(): Promise<void> };

/**
 * Reloads shelf lists whenever the page is shown and the connection is up. Kodi counts a song as
 * played once the next one starts, so `history` lists reload again when the track changes.
 * After a reconnect only the `reconnect` lists reload; they default to `lists`.
 * Call during component initialisation.
 */
export function keepShelvesFresh(options: {
  connection: { status: ConnectionStatus };
  player: { item: NowPlaying | null };
  lists: () => readonly Refreshable[];
  history: () => readonly Refreshable[];
  reconnect?: () => readonly Refreshable[];
}): void {
  const { connection, player } = options;
  const refreshAll = (lists: readonly Refreshable[]) => {
    for (const list of lists) void list.refresh();
  };

  let shown = false;
  $effect(() => {
    if (connection.status !== 'connected') return;
    untrack(() => refreshAll(shown ? (options.reconnect ?? options.lists)() : options.lists()));
    shown = true;
  });

  // The player store replaces `item` on every resync, so compare track ids, not objects.
  let lastTrack = untrack(() => player.item?.trackId ?? null);
  $effect(() => {
    const track = player.item?.trackId ?? null;
    if (track === lastTrack) return;
    lastTrack = track;
    if (untrack(() => connection.status) === 'connected') {
      untrack(() => refreshAll(options.history()));
    }
  });
}
