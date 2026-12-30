<script lang="ts">
  import { getServices } from '../app/context';
  import { placeholderFor } from '../lib/artwork/artwork';
  import { m } from '../lib/i18n';
  import QueueList from '../ui/QueueList.svelte';
  import type { QueueRow } from '../ui/queue-list';
  import { withErrorToast } from '../ui/toasts.svelte';
  import { positionActions } from './position-actions';
  import { queueView } from './queue-view';
  import TrackMenu, { type TrackMenuTarget } from './TrackMenu.svelte';

  let { sectioned = false }: { sectioned?: boolean } = $props();

  const { player, connection, artwork, queue } = getServices();

  // The queue follows Kodi's playlist only while a view shows it.
  $effect(() => queue.activate());

  const disabled = $derived(connection.status !== 'connected' || player.item === null);
  const rows = $derived(
    queue.upcoming.map((item): QueueRow => ({
      key: item.key,
      index: item.index,
      trackId: item.trackId,
      title: item.title,
      artist: item.artist,
      artists: item.artists,
      albumId: item.albumId,
      file: item.file,
      coverSrc: artwork(item.artwork),
      placeholder: placeholderFor(item.album || item.title),
    })),
  );
  const view = $derived(queueView(queue.status, rows.length));
  /** Key of the row whose menu is open; the queue may change while the menu is open. */
  let menuFor = $state<string | null>(null);
  let menuTrigger = $state<HTMLElement | null>(null);
  const menuPosition = $derived(
    menuFor === null ? -1 : rows.findIndex((row) => row.key === menuFor),
  );

  $effect(() => {
    if (menuFor !== null && menuPosition < 0) menuFor = null;
  });

  function act(action: () => Promise<void>) {
    void withErrorToast(action, m.toast_action_failed());
  }

  /** Runs a menu action against the row's position at selection time. */
  function withRow(key: string, action: (position: number) => void) {
    const position = rows.findIndex((row) => row.key === key);
    if (position >= 1) action(position);
  }

  function moveBy(position: number, step: -1 | 1) {
    const source = rows[position];
    const target = rows[position + step];
    if (source && target) act(() => queue.move(source.index, target.index));
  }

  const menu = $derived.by((): TrackMenuTarget | null => {
    const key = menuFor;
    const position = menuPosition;
    const row = rows[position];
    if (key === null || !row) return null;
    return {
      title: row.title,
      trigger: menuTrigger,
      queued: {
        trackId: row.trackId,
        albumId: row.albumId ?? undefined,
        artists: row.artists,
        file: row.file,
      },
      position:
        position >= 1
          ? positionActions({
              up: position > 1 ? () => withRow(key, (p) => moveBy(p, -1)) : undefined,
              down:
                position < rows.length - 1 ? () => withRow(key, (p) => moveBy(p, 1)) : undefined,
              remove: () =>
                withRow(key, (p) => {
                  const current = rows[p];
                  if (current) act(() => queue.remove(current.index));
                }),
              removeLabel: m.queue_remove(),
            })
          : [],
    };
  });
</script>

{#if view === 'error'}
  <div class="message">
    <p>{m.queue_load_error()}</p>
    <button
      type="button"
      class="button primary"
      onclick={() => void queue.reload().catch(() => {})}
    >
      {m.retry()}
    </button>
  </div>
{:else if view === 'loading'}
  <p class="message">{m.loading()}</p>
{:else}
  <QueueList
    {rows}
    {disabled}
    {sectioned}
    onjump={(index) => act(() => queue.jumpTo(index))}
    onmove={(from, to) => act(() => queue.move(from, to))}
    onmore={(row, trigger) => {
      menuTrigger = trigger;
      menuFor = row.key;
    }}
  />
  {#if rows.length <= 1}
    <p class="message">{m.queue_no_more()}</p>
  {/if}
{/if}

<TrackMenu target={menu} onclose={() => (menuFor = null)} />

<style>
  .message {
    margin: var(--space-4) 0;
    color: var(--color-text-muted);
    text-align: center;
  }
</style>
