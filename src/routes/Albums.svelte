<script lang="ts">
  import { getServices } from '../app/context';
  import { m } from '../lib/i18n';
  import AlphabetScrubber from '../ui/AlphabetScrubber.svelte';
  import {
    letterAnchors,
    loadSort,
    saveSort,
    sortAlbums,
    tileDomId,
    type AlbumSort,
  } from './albums-grid';
  import AlbumGrid from './AlbumGrid.svelte';
  import ResourceState from '../ui/ResourceState.svelte';
  import LibrarySectionTitle from './LibrarySectionTitle.svelte';

  const { albums } = getServices();

  let sort = $state<AlbumSort>(loadSort(localStorage));
  const sorted = $derived(albums.value ? sortAlbums(albums.value, sort) : []);
  const anchors = $derived(letterAnchors(sorted, sort));
  const anchorIds = $derived(new Set(anchors.values()));

  $effect(() => albums.watch());

  function setSort(next: AlbumSort) {
    sort = next;
    saveSort(localStorage, next);
  }

  function jump(letter: string) {
    const id = anchors.get(letter);
    if (id) document.getElementById(tileDomId(id))?.scrollIntoView({ block: 'start' });
  }
</script>

<header>
  <LibrarySectionTitle title={m.albums_title()} />
  <div class="sort" role="group" aria-label={m.albums_sort_label()}>
    <button type="button" aria-pressed={sort === 'title'} onclick={() => setSort('title')}>
      {m.albums_sort_title()}
    </button>
    <button type="button" aria-pressed={sort === 'artist'} onclick={() => setSort('artist')}>
      {m.albums_sort_artist()}
    </button>
  </div>
</header>

<ResourceState resource={albums} errorMessage={m.albums_load_error()}>
  {#snippet children(items)}
    {#if items.length === 0}
      <div class="message">
        <h2>{m.albums_empty_title()}</h2>
        <p>{m.albums_empty_body()}</p>
      </div>
    {:else}
      <AlbumGrid
        albums={sorted}
        anchorIdFor={(id) => (anchorIds.has(id) ? tileDomId(id) : undefined)}
        scrubberGap
      />
      {#if anchors.size > 1}
        <AlphabetScrubber letters={[...anchors.keys()]} onselect={jump} />
      {/if}
    {/if}
  {/snippet}
</ResourceState>

<style>
  header {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
    margin-bottom: var(--space-4);
  }
  .sort {
    display: flex;
    padding: 2px;
    border-radius: 999px;
    background: var(--color-surface);
  }
  .sort button {
    min-height: var(--touch);
    padding: 0 var(--space-4);
    border: none;
    border-radius: 999px;
    background: transparent;
    color: var(--color-text-muted);
    cursor: pointer;
  }
  .sort button[aria-pressed='true'] {
    background: var(--color-surface-2);
    color: var(--color-text);
    font-weight: 600;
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
