<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import Ellipsis from '@lucide/svelte/icons/ellipsis';
  import Play from '@lucide/svelte/icons/play';
  import Shuffle from '@lucide/svelte/icons/shuffle';
  import { getServices } from '../app/context';
  import { m, trackCount } from '../lib/i18n';
  import { PlaylistHelperError } from '../lib/playlists/errors';
  import { detailOf, withKnown } from '../lib/playlists/mappers';
  import type { PlaylistDetail, PlaylistEntry } from '../lib/playlists/types';
  import { hrefFor } from '../lib/router/router.svelte';
  import ActionSheet from '../ui/ActionSheet.svelte';
  import type { SheetAction } from '../ui/action-sheet';
  import { formatDuration } from '../ui/format';
  import IconButton from '../ui/IconButton.svelte';
  import PlaylistTracks from '../ui/PlaylistTracks.svelte';
  import { moved } from '../ui/queue-list';
  import { withErrorToast } from '../ui/toasts.svelte';
  import { randomStartIndex } from './album-view';
  import BackButton from './BackButton.svelte';
  import { DetailResource } from './detail-resource.svelte';
  import { enqueueTracks } from './enqueue';
  import { onVisible } from './on-visible';
  import { runPlaylistCommand } from './playlist-command';
  import PlaylistNameDialog from './PlaylistNameDialog.svelte';
  import { playlistRows, trackIndexAt } from './playlist-view';

  let { name }: { name: string } = $props();

  const { playlistService, playback, queueService, player, connection, router } = getServices();

  const detail = new DetailResource(readSettled);
  const live = $derived(connection.mode !== 'http');
  // Assigned on a move or removal, so the list changes before the save completes.
  let entries = $derived(detail.value?.entries ?? []);
  const complete = $derived(entries.every((entry) => entry.kind !== 'pending'));
  // Play, queueing and the menus wait for the read, because they need the whole list.
  const canControl = $derived(connection.status === 'connected' && complete);
  const tracks = $derived(
    entries.flatMap((entry) => (entry.kind === 'track' ? [entry.track] : [])),
  );
  const totalDuration = $derived(tracks.reduce((sum, track) => sum + track.duration, 0));
  const rows = $derived(
    playlistRows(entries, m.playlist_not_in_library(), m.playlist_loading_entry()),
  );
  const playingKey = $derived(
    entries.find((entry) => entry.kind === 'track' && entry.track.id === player.item?.trackId)
      ?.key ?? null,
  );
  const gone = $derived(
    detail.error instanceof PlaylistHelperError && detail.error.code === 'not_found',
  );

  let headerMenuOpen = $state(false);
  /** Key of the row whose menu is open; a reload may move the row. */
  let menuFor = $state<string | null>(null);
  const menuPosition = $derived(menuFor === null ? -1 : positionOf(menuFor));
  let confirmingDelete = $state(false);
  let renaming = $state(false);

  /** Bumped by each optimistic edit, so a read started before it is dropped. */
  let editEpoch = 0;
  /** Saves not finished yet; a read ending meanwhile may lack them. */
  let pendingSaves = 0;
  let idle = Promise.resolve();
  let markIdle = () => {};
  /** Set when a reload is asked for after the current read started. */
  let reloadAgain = false;

  /**
   * Reads once no save is pending, and again if an edit came during the read. Progress is shown
   * only while no edit has come, with songs from the shown list filled in at once.
   */
  async function readSettled(show: (partial: PlaylistDetail) => void): Promise<PlaylistDetail> {
    for (;;) {
      await idle;
      // This read covers every reload asked for until now.
      reloadAgain = false;
      const epoch = editEpoch;
      const shown = entries;
      const unedited = () => epoch === editEpoch && pendingSaves === 0;
      const read = await playlistService.get(name, (snapshot) => {
        if (unedited()) show(detailOf(name, withKnown(snapshot.entries, shown)));
      });
      if (unedited()) return read;
    }
  }

  async function reload() {
    if (connection.status !== 'connected' || !live) return;
    if (detail.loading) {
      reloadAgain = true;
      return;
    }
    await detail.load();
    if (reloadAgain) {
      reloadAgain = false;
      await reload();
    }
  }

  $effect(() => {
    // On mount and on every reconnect.
    if (connection.status === 'connected' && live) untrack(() => void reload());
  });

  onMount(() => {
    const stops = [
      onVisible(window, () => void reload()),
      playlistService.onChange((names) => {
        if (names.includes(name)) void reload();
      }),
    ];
    return () => stops.forEach((stop) => stop());
  });

  function play(index: number, shuffled = false) {
    const list = tracks;
    if (list.length === 0) return;
    void withErrorToast(
      () => playback.playTracks(list, index, { shuffled }),
      m.toast_playback_failed(),
    );
  }

  function playAt(position: number) {
    const index = trackIndexAt(entries, position);
    if (index !== null) play(index);
  }

  /** Runs an edit; a failure reloads, so the page shows what Kodi stored. */
  async function save(edit: () => Promise<void>): Promise<boolean> {
    if (pendingSaves++ === 0) idle = new Promise((resolve) => (markIdle = resolve));
    try {
      const saved = await runPlaylistCommand(async () => {
        await edit();
        return true;
      });
      if (!saved) void reload();
      return saved === true;
    } finally {
      if (--pendingSaves === 0) markIdle();
    }
  }

  /** Shows the edit at once and saves it in the background. */
  function editOptimistically(next: PlaylistEntry[], edit: () => Promise<void>) {
    editEpoch++;
    entries = next;
    void save(edit);
  }

  function move(from: number, to: number) {
    editOptimistically(moved(entries, from, to), () => playlistService.move(name, from, to));
  }

  function removeAt(position: number) {
    editOptimistically(
      entries.filter((_, i) => i !== position),
      () => playlistService.remove(name, position),
    );
  }

  function positionOf(key: string): number {
    return entries.findIndex((entry) => entry.key === key);
  }

  $effect(() => {
    if (menuFor !== null && menuPosition < 0) menuFor = null;
  });

  /** Runs a menu action at the row's position when chosen (the sheet closes first). */
  function withRow(key: string, action: (position: number) => void) {
    const position = positionOf(key);
    if (position >= 0) action(position);
  }

  async function rename(next: string) {
    renaming = false;
    if (next === name) return;
    if (await save(() => playlistService.rename(name, next))) {
      router.replace({ name: 'playlist', playlist: next });
    }
  }

  /**
   * Goes back to the list entry instead of replacing this one. A replace would leave two list
   * entries in a row, so the list's back arrow would land on the same page and do nothing.
   */
  async function deletePlaylist() {
    if (!(await save(() => playlistService.delete(name)))) return;
    if (history.length > 1) history.back();
    else router.replace({ name: 'playlists' });
  }

  // Each action captures its values: ActionSheet calls onclose (clearing menuFor) before onselect.
  const headerActions = $derived.by((): SheetAction[] => {
    const list = tracks;
    const noTracks = !canControl || list.length === 0;
    return [
      {
        label: m.queue_play_next(),
        disabled: noTracks,
        onselect: () => void enqueueTracks(queueService, 'next', list),
      },
      {
        label: m.queue_add(),
        disabled: noTracks,
        onselect: () => void enqueueTracks(queueService, 'end', list),
      },
      { label: m.playlist_rename(), disabled: !canControl, onselect: () => (renaming = true) },
      {
        label: m.playlist_delete(),
        disabled: !canControl,
        onselect: () => (confirmingDelete = true),
      },
    ];
  });

  const rowActions = $derived.by((): SheetAction[] => {
    const key = menuFor;
    const position = menuPosition;
    if (key === null || position < 0) return [];
    const entry = entries[position];
    const list = entry?.kind === 'track' ? [entry.track] : [];
    const noTrack = !canControl || list.length === 0;
    return [
      {
        label: m.queue_play_next(),
        disabled: noTrack,
        onselect: () => void enqueueTracks(queueService, 'next', list),
      },
      {
        label: m.queue_add(),
        disabled: noTrack,
        onselect: () => void enqueueTracks(queueService, 'end', list),
      },
      {
        label: m.queue_move_up(),
        disabled: !canControl || position === 0,
        onselect: () =>
          withRow(key, (p) => {
            if (p > 0) move(p, p - 1);
          }),
      },
      {
        label: m.queue_move_down(),
        disabled: !canControl || position === entries.length - 1,
        onselect: () =>
          withRow(key, (p) => {
            if (p < entries.length - 1) move(p, p + 1);
          }),
      },
      {
        label: m.playlist_remove(),
        disabled: !canControl,
        onselect: () => withRow(key, removeAt),
      },
    ];
  });
</script>

<div class="topbar">
  <BackButton fallback={{ name: 'playlists' }} />
</div>

{#if !live}
  <p class="message">{m.playlists_need_websocket()}</p>
{:else if gone}
  <div class="message">
    <p>{m.playlist_gone()}</p>
    <a class="button primary" href={hrefFor({ name: 'playlists' })}>{m.nav_playlists()}</a>
  </div>
{:else if detail.error}
  <div class="message">
    <p>{m.playlist_load_error()}</p>
    <button type="button" class="button primary" onclick={() => void reload()}>
      {m.retry()}
    </button>
  </div>
{:else if detail.loading && !detail.value}
  <p class="message">{m.loading()}</p>
{:else if detail.value}
  <header>
    <h1>{name}</h1>
    <p class="meta">
      {trackCount(entries.length)}{' · '}{#if complete}
        {formatDuration(totalDuration)}
      {:else}
        {m.loading()}
      {/if}
    </p>
    <div class="actions">
      <button
        type="button"
        class="button primary"
        disabled={!canControl || tracks.length === 0}
        onclick={() => play(0)}
      >
        <Play size={20} aria-hidden="true" />
        {m.album_play()}
      </button>
      <button
        type="button"
        class="button"
        disabled={!canControl || tracks.length === 0}
        onclick={() => play(randomStartIndex(tracks.length), true)}
      >
        <Shuffle size={20} aria-hidden="true" />
        {m.album_shuffle()}
      </button>
      <IconButton
        label={m.more_actions()}
        disabled={!canControl}
        onclick={() => (headerMenuOpen = true)}
      >
        <Ellipsis />
      </IconButton>
    </div>
  </header>

  {#if entries.length === 0}
    <div class="message">
      <p class="empty">{m.playlist_empty()}</p>
      <p>{m.playlist_empty_hint()}</p>
    </div>
  {:else}
    <PlaylistTracks
      {rows}
      disabled={!canControl}
      {playingKey}
      onplay={playAt}
      onmore={(position) => (menuFor = entries[position]?.key ?? null)}
      onmove={move}
    />
  {/if}
{/if}

<ActionSheet
  open={headerMenuOpen}
  title={name}
  actions={headerActions}
  onclose={() => (headerMenuOpen = false)}
/>
<ActionSheet
  open={menuPosition >= 0}
  title={rows[menuPosition]?.title ?? ''}
  actions={rowActions}
  onclose={() => (menuFor = null)}
/>
<ActionSheet
  open={confirmingDelete}
  title={m.playlist_delete_confirm({ name })}
  actions={[{ label: m.playlist_delete(), onselect: () => void deletePlaylist() }]}
  onclose={() => (confirmingDelete = false)}
/>
<PlaylistNameDialog
  open={renaming}
  mode="rename"
  current={name}
  onsubmit={(next) => void rename(next)}
  oncancel={() => (renaming = false)}
/>

<style>
  .topbar {
    margin: calc(var(--space-2) * -1) 0 0 calc(var(--space-3) * -1);
  }
  header {
    display: grid;
    gap: var(--space-2);
    margin-bottom: var(--space-5);
  }
  h1 {
    margin: var(--space-2) 0 0;
    font-size: var(--text-xl);
    overflow-wrap: anywhere;
  }
  .meta {
    margin: 0;
    color: var(--color-text-muted);
    font-size: var(--text-s);
  }
  .actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-3);
    margin-top: var(--space-3);
  }
  /* Narrower than the global button so Play, Shuffle and ⋯ share one row on a 375 px phone. */
  .actions .button {
    padding-inline: var(--space-4);
  }
  .message {
    display: grid;
    gap: var(--space-3);
    justify-items: center;
    margin-top: 20vh;
    color: var(--color-text-muted);
    text-align: center;
  }
  .message p {
    margin: 0;
  }
  header + .message {
    margin-top: var(--space-6);
  }
  .empty {
    color: var(--color-text);
    font-weight: 600;
  }
</style>
