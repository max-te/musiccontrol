<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import { ChevronLeft, Ellipsis, Play, Shuffle } from '@lucide/svelte';
  import { getServices } from '../app/context';
  import { m, trackCount } from '../lib/i18n';
  import type { Track } from '../lib/library/types';
  import { PlaylistHelperError } from '../lib/playlists/errors';
  import { hrefFor } from '../lib/router/router.svelte';
  import ActionSheet from '../ui/ActionSheet.svelte';
  import type { SheetAction } from '../ui/action-sheet';
  import { formatDuration } from '../ui/format';
  import IconButton from '../ui/IconButton.svelte';
  import PlaylistTracks from '../ui/PlaylistTracks.svelte';
  import { moved } from '../ui/queue-list';
  import { toasts, withErrorToast } from '../ui/toasts.svelte';
  import { randomStartIndex } from './album-view';
  import { DetailResource } from './detail-resource.svelte';
  import { onVisible } from './on-visible';
  import { runPlaylistCommand } from './playlist-command';
  import PlaylistNameDialog from './PlaylistNameDialog.svelte';
  import { playlistRows, trackIndexAt } from './playlist-view';

  let { name }: { name: string } = $props();

  const { playlistService, playback, queueService, player, connection, router } = getServices();

  const detail = new DetailResource(() => playlistService.get(name));
  const live = $derived(connection.mode !== 'http');
  const canControl = $derived(connection.status === 'connected');
  // Assigned on a move or removal, so the list changes before the save completes.
  let entries = $derived(detail.value?.entries ?? []);
  const tracks = $derived(
    entries.flatMap((entry) => (entry.kind === 'track' ? [entry.track] : [])),
  );
  const totalDuration = $derived(tracks.reduce((sum, track) => sum + track.duration, 0));
  const rows = $derived(playlistRows(entries, m.playlist_not_in_library()));
  const playingKey = $derived(
    entries.find((entry) => entry.kind === 'track' && entry.track.id === player.item?.trackId)
      ?.key ?? null,
  );
  const gone = $derived(
    detail.error instanceof PlaylistHelperError && detail.error.code === 'not_found',
  );

  let headerMenuOpen = $state(false);
  let rowMenu = $state<number | null>(null);
  let confirmingDelete = $state(false);
  let renaming = $state(false);

  /** Set when a reload is asked for during a load, which may already be stale. */
  let reloadAgain = false;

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

  async function enqueue(where: 'next' | 'end', list: readonly Track[]) {
    const done = await withErrorToast(async () => {
      if (where === 'next') await queueService.playNext(list);
      else await queueService.addToQueue(list);
      return true;
    }, m.toast_action_failed());
    if (done) toasts.show(where === 'next' ? m.toast_queued_next() : m.toast_queued(), 'info');
  }

  /** Runs an edit; a failure reloads, so the page shows what Kodi stored. */
  async function save(edit: () => Promise<void>): Promise<boolean> {
    const saved = await runPlaylistCommand(async () => {
      await edit();
      return true;
    });
    if (!saved) void reload();
    return saved === true;
  }

  function move(from: number, to: number) {
    entries = moved(entries, from, to);
    void save(() => playlistService.move(name, from, to));
  }

  function removeAt(position: number) {
    entries = entries.filter((_, i) => i !== position);
    void save(() => playlistService.remove(name, position));
  }

  async function rename(next: string) {
    renaming = false;
    if (next === name) return;
    if (await save(() => playlistService.rename(name, next))) {
      router.replace({ name: 'playlist', playlist: next });
    }
  }

  async function deletePlaylist() {
    if (await save(() => playlistService.delete(name))) router.replace({ name: 'playlists' });
  }

  function back() {
    if (history.length > 1) history.back();
    else router.navigate({ name: 'playlists' });
  }

  // Each action captures its values: ActionSheet calls onclose (clearing rowMenu) before onselect.
  const headerActions = $derived.by((): SheetAction[] => {
    const list = tracks;
    const noTracks = !canControl || list.length === 0;
    return [
      {
        label: m.queue_play_next(),
        disabled: noTracks,
        onselect: () => void enqueue('next', list),
      },
      { label: m.queue_add(), disabled: noTracks, onselect: () => void enqueue('end', list) },
      { label: m.playlist_rename(), disabled: !canControl, onselect: () => (renaming = true) },
      {
        label: m.playlist_delete(),
        disabled: !canControl,
        onselect: () => (confirmingDelete = true),
      },
    ];
  });

  const rowActions = $derived.by((): SheetAction[] => {
    if (rowMenu === null) return [];
    const position = rowMenu;
    const entry = entries[position];
    const list = entry?.kind === 'track' ? [entry.track] : [];
    const noTrack = !canControl || list.length === 0;
    return [
      { label: m.queue_play_next(), disabled: noTrack, onselect: () => void enqueue('next', list) },
      { label: m.queue_add(), disabled: noTrack, onselect: () => void enqueue('end', list) },
      {
        label: m.queue_move_up(),
        disabled: !canControl || position === 0,
        onselect: () => move(position, position - 1),
      },
      {
        label: m.queue_move_down(),
        disabled: !canControl || position === entries.length - 1,
        onselect: () => move(position, position + 1),
      },
      { label: m.playlist_remove(), disabled: !canControl, onselect: () => removeAt(position) },
    ];
  });
</script>

<div class="topbar">
  <IconButton label={m.back()} onclick={back}><ChevronLeft /></IconButton>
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
    <p class="meta">{trackCount(entries.length)} · {formatDuration(totalDuration)}</p>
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
      onmore={(position) => (rowMenu = position)}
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
  open={rowMenu !== null}
  title={rowMenu === null ? '' : (rows[rowMenu]?.title ?? '')}
  actions={rowActions}
  onclose={() => (rowMenu = null)}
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
