<script lang="ts">
  import { getServices } from '../app/context';
  import { m } from '../lib/i18n';
  import type { GenreId } from '../lib/library/ids';
  import { GenreNotFoundError } from '../lib/library/repository';
  import { hrefFor } from '../lib/router/router.svelte';
  import AlbumGrid from './AlbumGrid.svelte';
  import { sortAlbums } from './albums-grid';
  import ResourceState from '../ui/ResourceState.svelte';
  import BackButton from './BackButton.svelte';

  let { id }: { id: GenreId } = $props();

  const { genre: openGenre } = getServices();

  // The page is keyed by id, so one resource serves one id.
  // svelte-ignore state_referenced_locally
  const detail = openGenre(id);
  const albums = $derived(detail.value ? sortAlbums(detail.value.albums, 'title') : []);

  $effect(() => detail.watch());
</script>

<div class="topbar">
  <BackButton fallback={{ name: 'search', query: '' }} />
</div>

{#if !detail.value && detail.error instanceof GenreNotFoundError}
  <div class="message">
    <p>{m.genre_not_found()}</p>
    <a class="button" href={hrefFor({ name: 'search', query: '' })}>{m.genre_back_to_search()}</a>
  </div>
{:else}
  <ResourceState resource={detail} errorMessage={m.genre_load_error()}>
    {#snippet children(data)}
      <h1>{data.genre.name}</h1>
      {#if albums.length > 0}
        <AlbumGrid {albums} />
      {:else}
        <p class="message">{m.genre_empty()}</p>
      {/if}
    {/snippet}
  </ResourceState>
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
