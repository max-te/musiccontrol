<script lang="ts">
  import { getServices } from '../app/context';
  import { m } from '../lib/i18n';
  import type { HistoryShelf } from '../lib/library/shelves';
  import AlbumGrid from './AlbumGrid.svelte';
  import LibrarySectionTitle from './LibrarySectionTitle.svelte';
  import { keepShelvesFresh } from './shelf-refresh.svelte';

  let { shelf }: { shelf: HistoryShelf } = $props();

  const { shelfPages, connection, player } = getServices();
  const list = $derived(shelfPages[shelf]);

  const titles: Record<HistoryShelf, () => string> = {
    played: m.shelf_played,
    added: m.shelf_added,
    top: m.shelf_top,
  };

  keepShelvesFresh({
    connection,
    player,
    lists: () => [list],
    history: () => (shelf === 'added' ? [] : [list]),
  });
</script>

<header>
  <LibrarySectionTitle title={titles[shelf]()} />
</header>

{#if list.loading && !list.items}
  <p class="loading">{m.loading()}</p>
{:else if list.items && list.items.length > 0}
  <AlbumGrid albums={list.items} />
{:else if list.items}
  <p class="message">{m.shelf_empty()}</p>
{:else if list.error}
  <div class="message">
    <p>{m.albums_load_error()}</p>
    <button type="button" class="button primary" onclick={() => void list.refresh()}>
      {m.retry()}
    </button>
  </div>
{/if}

<style>
  header {
    margin-bottom: var(--space-4);
  }
  .message {
    color: var(--color-text-muted);
  }
  .loading {
    margin-top: 20vh;
    color: var(--color-text-muted);
    text-align: center;
  }
</style>
