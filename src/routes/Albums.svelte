<script lang="ts">
  import { Dices } from '@lucide/svelte';
  import { untrack } from 'svelte';
  import { getServices } from '../app/context';
  import { m } from '../lib/i18n';
  import AlphabetScrubber from '../ui/AlphabetScrubber.svelte';
  import { withErrorToast } from '../ui/toasts.svelte';
  import {
    letterAnchors,
    loadSort,
    saveSort,
    sortAlbums,
    tileDomId,
    type AlbumSort,
  } from './albums-grid';
  import AlbumGrid from './AlbumGrid.svelte';
  import LibrarySectionTitle from './LibrarySectionTitle.svelte';

  const { albums, connection, queueService } = getServices();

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
  <LibrarySectionTitle title={m.albums_title()} />
  <div class="sort" role="group" aria-label={m.albums_sort_label()}>
    <button type="button" aria-pressed={sort === 'title'} onclick={() => setSort('title')}>
      {m.albums_sort_title()}
    </button>
    <button type="button" aria-pressed={sort === 'artist'} onclick={() => setSort('artist')}>
      {m.albums_sort_artist()}
    </button>
  </div>
  <button
    type="button"
    class="button"
    disabled={connection.status !== 'connected'}
    onclick={() =>
      void withErrorToast(() => queueService.startPartyMode(), m.toast_playback_failed())}
  >
    <Dices size={20} aria-hidden="true" />
    {m.party_start()}
  </button>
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
  <AlbumGrid
    albums={sorted}
    anchorIdFor={(id) => (anchorIds.has(id) ? tileDomId(id) : undefined)}
    scrubberGap
  />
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
