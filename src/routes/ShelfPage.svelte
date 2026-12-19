<script lang="ts">
  import { getServices } from '../app/context';
  import { m } from '../lib/i18n';
  import type { HistoryShelf } from '../lib/library/shelves';
  import AlbumGrid from './AlbumGrid.svelte';
  import LibrarySectionTitle from './LibrarySectionTitle.svelte';
  import ResourceState from '../ui/ResourceState.svelte';

  let { shelf }: { shelf: HistoryShelf } = $props();

  const { shelfPages } = getServices();
  const list = $derived(shelfPages[shelf]);

  const titles: Record<HistoryShelf, () => string> = {
    played: m.shelf_played,
    added: m.shelf_added,
    top: m.shelf_top,
  };

  $effect(() => list.watch());
</script>

<header>
  <LibrarySectionTitle title={titles[shelf]()} />
</header>

<ResourceState resource={list} errorMessage={m.albums_load_error()}>
  {#snippet children(albums)}
    {#if albums.length > 0}
      <AlbumGrid {albums} />
    {:else}
      <p class="message">{m.shelf_empty()}</p>
    {/if}
  {/snippet}
</ResourceState>

<style>
  header {
    margin-bottom: var(--space-4);
  }
  .message {
    color: var(--color-text-muted);
  }
</style>
