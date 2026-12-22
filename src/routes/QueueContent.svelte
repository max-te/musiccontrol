<script lang="ts">
  import { getServices } from '../app/context';
  import { placeholderFor } from '../lib/artwork/artwork';
  import { m } from '../lib/i18n';
  import QueueList from '../ui/QueueList.svelte';
  import type { QueueRow } from '../ui/queue-list';
  import { withErrorToast } from '../ui/toasts.svelte';
  import { queueView } from './queue-view';

  let { sectioned = false }: { sectioned?: boolean } = $props();

  const { player, connection, artwork, queue } = getServices();

  // The queue follows Kodi's playlist only while a view shows it.
  $effect(() => queue.activate());

  const disabled = $derived(connection.status !== 'connected' || player.item === null);
  const rows = $derived(
    queue.upcoming.map((item): QueueRow => ({
      key: item.key,
      index: item.index,
      title: item.title,
      artist: item.artist,
      coverSrc: artwork(item.artwork),
      placeholder: placeholderFor(item.album || item.title),
    })),
  );
  const view = $derived(queueView(queue.status, rows.length));

  function act(action: () => Promise<void>) {
    void withErrorToast(action, m.toast_action_failed());
  }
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
    onremove={(index) => act(() => queue.remove(index))}
    onmove={(from, to) => act(() => queue.move(from, to))}
  />
  {#if rows.length <= 1}
    <p class="message">{m.queue_no_more()}</p>
  {/if}
{/if}

<style>
  .message {
    margin: var(--space-4) 0;
    color: var(--color-text-muted);
    text-align: center;
  }
</style>
