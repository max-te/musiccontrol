<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import Ellipsis from '@lucide/svelte/icons/ellipsis';
  import Play from '@lucide/svelte/icons/play';
  import Shuffle from '@lucide/svelte/icons/shuffle';
  import { getServices } from '../app/context';
  import { m, trackCount } from '../lib/i18n';
  import { canEditPlaylists } from '../lib/playlists/availability';
  import type { EditFailure } from '../lib/playlists/errors';
  import { hrefFor } from '../lib/router/router.svelte';
  import ActionSheet from '../ui/ActionSheet.svelte';
  import type { SheetAction } from '../ui/action-sheet';
  import { formatDuration } from '../ui/format';
  import IconButton from '../ui/IconButton.svelte';
  import PlaylistTracks from '../ui/PlaylistTracks.svelte';
  import { toasts, withErrorToast } from '../ui/toasts.svelte';
  import { randomStartIndex } from './album-view';
  import BackButton from './BackButton.svelte';
  import { enqueueTracks } from './enqueue';
  import { onVisible } from './on-visible';
  import PlaylistNameDialog from './PlaylistNameDialog.svelte';
  import { editFailureMessage, playlistRows, trackIndexAt } from './playlist-view';

  let { name }: { name: string } = $props();

  const { openPlaylist, playback, queue, player, connection, router } = getServices();

  // The page is keyed by name, so one editor serves one name.
  // svelte-ignore state_referenced_locally
  const editor = openPlaylist(name);
  // Play, queueing and the menus wait for the read, because they need the whole list.
  const canControl = $derived(canEditPlaylists(connection) && editor.complete);
  const rows = $derived(
    playlistRows(editor.entries, m.playlist_not_in_library(), m.playlist_loading_entry()),
  );
  const playingKey = $derived(
    editor.entries.find(
      (entry) => entry.kind === 'track' && entry.track.id === player.item?.trackId,
    )?.key ?? null,
  );

  let headerMenuOpen = $state(false);
  let headerMenuTrigger = $state<HTMLElement | null>(null);
  /** Key of the row whose menu is open; a reload may move the row. */
  let menuFor = $state<string | null>(null);
  let menuTrigger = $state<HTMLElement | null>(null);
  const menuPosition = $derived(menuFor === null ? -1 : positionOf(menuFor));
  let confirmingDelete = $state(false);
  let renaming = $state(false);

  $effect(() => {
    // On mount and on every reconnect.
    if (canEditPlaylists(connection)) untrack(() => void editor.reload());
  });

  onMount(() => {
    const stops = [editor.start(), onVisible(window, () => void editor.reload())];
    return () => stops.forEach((stop) => stop());
  });

  function play(index: number, shuffled = false) {
    const list = editor.tracks;
    if (list.length === 0) return;
    void withErrorToast(
      () => playback.playTracks(list, index, { shuffled }),
      m.toast_playback_failed(),
    );
  }

  function playAt(position: number) {
    const index = trackIndexAt(editor.entries, position);
    if (index !== null) play(index);
  }

  function toastFailure(failure: EditFailure) {
    toasts.show(editFailureMessage(failure));
  }

  async function move(from: number, to: number) {
    const failure = await editor.move(from, to);
    if (failure) toastFailure(failure);
  }

  async function removeAt(position: number) {
    const failure = await editor.remove(position);
    if (failure) toastFailure(failure);
  }

  function positionOf(key: string): number {
    return editor.entries.findIndex((entry) => entry.key === key);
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
    const failure = await editor.rename(next);
    if (failure) toastFailure(failure);
    else router.replace({ name: 'playlist', playlist: next });
  }

  /**
   * Goes back to the list entry instead of replacing this one. A replace would leave two list
   * entries in a row, so the list's back arrow would land on the same page and do nothing.
   */
  async function deletePlaylist() {
    const failure = await editor.delete();
    if (failure) return toastFailure(failure);
    if (history.length > 1) history.back();
    else router.replace({ name: 'playlists' });
  }

  const headerActions = $derived.by((): SheetAction[] => {
    const noTracks = !canControl || editor.tracks.length === 0;
    return [
      {
        label: m.queue_play_next(),
        disabled: noTracks,
        onselect: () => void enqueueTracks(queue, 'next', editor.tracks),
      },
      {
        label: m.queue_add(),
        disabled: noTracks,
        onselect: () => void enqueueTracks(queue, 'end', editor.tracks),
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
    const entry = editor.entries[position];
    const list = entry?.kind === 'track' ? [entry.track] : [];
    const noTrack = !canControl || list.length === 0;
    return [
      {
        label: m.queue_play_next(),
        disabled: noTrack,
        onselect: () => void enqueueTracks(queue, 'next', list),
      },
      {
        label: m.queue_add(),
        disabled: noTrack,
        onselect: () => void enqueueTracks(queue, 'end', list),
      },
      {
        label: m.go_to_album(),
        disabled: noTrack,
        onselect: () => router.navigate({ name: 'album', id: list[0]!.albumId }),
      },
      {
        label: m.queue_move_up(),
        disabled: !canControl || position === 0,
        onselect: () =>
          withRow(key, (p) => {
            if (p > 0) void move(p, p - 1);
          }),
      },
      {
        label: m.queue_move_down(),
        disabled: !canControl || position === editor.entries.length - 1,
        onselect: () =>
          withRow(key, (p) => {
            if (p < editor.entries.length - 1) void move(p, p + 1);
          }),
      },
      {
        label: m.playlist_remove(),
        disabled: !canControl,
        onselect: () => withRow(key, (p) => void removeAt(p)),
      },
    ];
  });
</script>

<div class="topbar">
  <BackButton fallback={{ name: 'playlists' }} />
</div>

{#if editor.status === 'unsupported'}
  <p class="message">{m.playlists_need_websocket()}</p>
{:else if editor.status === 'gone'}
  <div class="message">
    <p>{m.playlist_gone()}</p>
    <a class="button primary" href={hrefFor({ name: 'playlists' })}>{m.nav_playlists()}</a>
  </div>
{:else if editor.status === 'failed'}
  <div class="message">
    <p>{m.playlist_load_error()}</p>
    <button type="button" class="button primary" onclick={() => void editor.reload()}>
      {m.retry()}
    </button>
  </div>
{:else if editor.status === 'loading'}
  <p class="message">{m.loading()}</p>
{:else}
  <header>
    <h1>{name}</h1>
    <p class="meta">
      {trackCount(editor.entries.length)}{' · '}{#if editor.complete}
        {formatDuration(editor.totalDuration)}
      {:else}
        {m.loading()}
      {/if}
    </p>
    <div class="actions">
      <button
        type="button"
        class="button primary"
        disabled={!canControl || editor.tracks.length === 0}
        onclick={() => play(0)}
      >
        <Play size={20} aria-hidden="true" />
        {m.album_play()}
      </button>
      <button
        type="button"
        class="button"
        disabled={!canControl || editor.tracks.length === 0}
        onclick={() => play(randomStartIndex(editor.tracks.length), true)}
      >
        <Shuffle size={20} aria-hidden="true" />
        {m.album_shuffle()}
      </button>
      <IconButton
        label={m.more_actions()}
        disabled={!canControl}
        onclick={(event) => {
          headerMenuTrigger = event.currentTarget;
          headerMenuOpen = true;
        }}
      >
        <Ellipsis />
      </IconButton>
    </div>
  </header>

  {#if editor.entries.length === 0}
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
      onmore={(position, trigger) => {
        menuTrigger = trigger;
        menuFor = editor.entries[position]?.key ?? null;
      }}
      onmove={(from, to) => void move(from, to)}
    />
  {/if}
{/if}

<ActionSheet
  open={headerMenuOpen}
  title={name}
  actions={headerActions}
  onclose={() => (headerMenuOpen = false)}
  trigger={headerMenuTrigger}
/>
<ActionSheet
  open={menuPosition >= 0}
  title={rows[menuPosition]?.title ?? ''}
  actions={rowActions}
  onclose={() => (menuFor = null)}
  trigger={menuTrigger}
/>
<ActionSheet
  open={confirmingDelete}
  title={m.playlist_delete_confirm({ name })}
  actions={[{ label: m.playlist_delete(), onselect: () => void deletePlaylist() }]}
  onclose={() => (confirmingDelete = false)}
  trigger={headerMenuTrigger}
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
