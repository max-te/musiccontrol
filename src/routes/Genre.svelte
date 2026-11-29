<script lang="ts">
  import { untrack } from 'svelte';
  import { ChevronLeft } from '@lucide/svelte';
  import { getServices } from '../app/context';
  import { m } from '../lib/i18n';
  import type { GenreId } from '../lib/library/ids';
  import { GenreNotFoundError } from '../lib/library/repository';
  import { hrefFor } from '../lib/router/router.svelte';
  import IconButton from '../ui/IconButton.svelte';
  import AlbumGrid from './AlbumGrid.svelte';
  import { sortAlbums } from './albums-grid';
  import { DetailResource } from './detail-resource.svelte';

  let { id }: { id: GenreId } = $props();

  const { library, connection, router } = getServices();

  const detail = new DetailResource(() => library.getGenreAlbums(id));
  const albums = $derived(detail.value ? sortAlbums(detail.value.albums, 'title') : []);

  $effect(() => {
    if (connection.status === 'connected') untrack(() => detail.clearError());
  });

  $effect(() => {
    if (connection.status === 'connected' && detail.needsLoad) void detail.load();
  });

  function back() {
    if (history.length > 1) history.back();
    else router.navigate({ name: 'search', query: '' });
  }
</script>

<div class="topbar">
  <IconButton label={m.back()} onclick={back}><ChevronLeft /></IconButton>
</div>

{#if detail.error instanceof GenreNotFoundError}
  <div class="message">
    <p>{m.genre_not_found()}</p>
    <a class="button" href={hrefFor({ name: 'search', query: '' })}>{m.genre_back_to_search()}</a>
  </div>
{:else if detail.error}
  <div class="message">
    <p>{m.genre_load_error()}</p>
    <button type="button" class="button primary" onclick={() => void detail.load()}>
      {m.retry()}
    </button>
  </div>
{:else if detail.loading && !detail.value}
  <p class="message">{m.loading()}</p>
{:else if detail.value}
  <h1>{detail.value.genre.name}</h1>
  {#if albums.length > 0}
    <AlbumGrid {albums} />
  {:else}
    <p class="message">{m.genre_empty()}</p>
  {/if}
{/if}

<style>
  .topbar {
    margin: calc(var(--space-2) * -1) 0 0 calc(var(--space-3) * -1);
  }
  h1 {
    margin: var(--space-2) 0 var(--space-4);
    font-size: var(--text-xl);
  }
  .message {
    display: grid;
    gap: var(--space-3);
    justify-items: center;
    margin-top: 20vh;
    color: var(--color-text-muted);
    text-align: center;
  }
</style>
