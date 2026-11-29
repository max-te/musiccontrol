<script lang="ts">
  import { untrack } from 'svelte';
  import { getServices } from '../app/context';
  import { placeholderFor } from '../lib/artwork/artwork';
  import { m } from '../lib/i18n';
  import { hrefFor } from '../lib/router/router.svelte';
  import AlbumTile from '../ui/AlbumTile.svelte';
  import AlphabetScrubber from '../ui/AlphabetScrubber.svelte';
  import {
    letterAnchors,
    loadSort,
    saveSort,
    sortAlbums,
    tileDomId,
    type AlbumSort,
  } from './albums-grid';

  const { albums, artwork, connection } = getServices();

  let sort = $state<AlbumSort>(loadSort(localStorage));
  const sorted = $derived(albums.items ? sortAlbums(albums.items, sort) : []);
  const anchors = $derived(letterAnchors(sorted, sort));
  const anchorIds = $derived(new Set(anchors.values()));

  $effect(() => {
    // Only the connection status should re-trigger loading, not the list's own state.
    if (connection.status === 'connected') untrack(() => void albums.ensureLoaded());
  });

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
  <h1>{m.albums_title()}</h1>
  <div class="sort" role="group" aria-label={m.albums_sort_label()}>
    <button type="button" aria-pressed={sort === 'title'} onclick={() => setSort('title')}>
      {m.albums_sort_title()}
    </button>
    <button type="button" aria-pressed={sort === 'artist'} onclick={() => setSort('artist')}>
      {m.albums_sort_artist()}
    </button>
  </div>
</header>

{#if albums.error && !albums.items}
  <div class="message">
    <p>{m.albums_load_error()}</p>
    <button type="button" class="button primary" onclick={() => void albums.refresh()}>
      {m.retry()}
    </button>
  </div>
{:else if albums.loading && !albums.items}
  <p class="loading">{m.loading()}</p>
{:else if albums.items && albums.items.length === 0}
  <div class="message">
    <h2>{m.albums_empty_title()}</h2>
    <p>{m.albums_empty_body()}</p>
  </div>
{:else}
  <ul class="grid">
    {#each sorted as album (album.id)}
      <li id={anchorIds.has(album.id) ? tileDomId(album.id) : undefined}>
        <AlbumTile
          href={hrefFor({ name: 'album', id: album.id })}
          title={album.title}
          artist={album.displayArtist}
          coverSrc={artwork(album.artwork)}
          placeholder={placeholderFor(album.title)}
        />
      </li>
    {/each}
  </ul>
  {#if anchors.size > 1}
    <AlphabetScrubber letters={[...anchors.keys()]} onselect={jump} />
  {/if}
{/if}

<style>
  header {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
    margin-bottom: var(--space-4);
  }
  h1 {
    margin: 0;
    font-size: var(--text-xl);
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
  .grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(130px, calc(50% - var(--space-4))), 1fr));
    gap: var(--space-5) var(--space-4);
    margin: 0;
    /* clear the 48px A–Z scrubber hit strip */
    padding: 0 48px 0 0;
    list-style: none;
  }
  li {
    scroll-margin-top: calc(var(--safe-top) + var(--space-4));
  }
  .loading {
    margin-top: 20vh;
    color: var(--color-text-muted);
    text-align: center;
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
