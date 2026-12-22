<script lang="ts">
  import type { Snippet } from 'svelte';
  import { getServices } from '../app/context';
  import { placeholderFor } from '../lib/artwork/artwork';
  import { m } from '../lib/i18n';
  import type { AlbumSummary } from '../lib/library/types';
  import { hrefFor } from '../lib/router/router.svelte';
  import { rememberedRowScroll, rememberRowScroll } from '../lib/router/scroll-memory';
  import AlbumTile from '../ui/AlbumTile.svelte';

  let {
    title,
    list,
    seeAllHref,
    keepHeader = false,
    rememberScrollAs,
    actions,
  }: {
    title: string;
    list: { value: AlbumSummary[] | null; error: Error | null };
    seeAllHref?: string;
    /** Keep the header when loading fails, because its actions do not need the list. */
    keepHeader?: boolean;
    /** Names the row so Back returns to where it was scrolled. */
    rememberScrollAs?: string;
    actions?: Snippet;
  } = $props();

  const { artwork } = getServices();
  const headingId = $props.id();
  let row = $state<HTMLUListElement>();

  $effect(() => {
    if (row && rememberScrollAs) row.scrollLeft = rememberedRowScroll(rememberScrollAs);
  });

  function onRowScroll() {
    if (row && rememberScrollAs) rememberRowScroll(rememberScrollAs, row.scrollLeft);
  }

  const loading = $derived(list.value === null && list.error === null);
  const failed = $derived(list.value === null && list.error !== null);
  const visible = $derived(
    loading || (list.value !== null && list.value.length > 0) || (failed && keepHeader),
  );
</script>

{#if visible}
  <section aria-labelledby={headingId}>
    <div class="header">
      <h2 id={headingId}>{title}</h2>
      {#if actions}
        <div class="actions">{@render actions()}</div>
      {/if}
      {#if seeAllHref}
        <!-- The label keeps the visible text first, so voice control finds the link by what it shows. -->
        <a class="see-all" href={seeAllHref} aria-label={m.shelf_see_all_label({ shelf: title })}>
          {m.shelf_see_all()}
        </a>
      {/if}
    </div>
    {#if loading}
      <div class="row" aria-hidden="true">
        {#each { length: 4 } as _, index (index)}
          <div class="slot" data-placeholder>
            <div class="placeholder"></div>
            <span class="line title" data-placeholder-line>&nbsp;</span>
            <span class="line artist" data-placeholder-line>&nbsp;</span>
          </div>
        {/each}
      </div>
    {:else if list.value}
      <ul class="row" bind:this={row} onscroll={onRowScroll}>
        {#each list.value as album (album.id)}
          <li class="slot">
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
    {/if}
  </section>
{/if}

<style>
  section {
    margin-top: var(--space-5);
  }
  .header {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    margin-bottom: var(--space-3);
  }
  h2 {
    flex: 1;
    min-width: 0;
    margin: 0;
    font-size: var(--text-l);
  }
  .actions {
    display: flex;
    align-items: center;
    gap: var(--space-2);
  }
  .see-all {
    display: inline-flex;
    align-items: center;
    justify-content: flex-end;
    min-width: var(--touch);
    min-height: var(--touch);
    color: var(--color-text-muted);
    font-size: var(--text-s);
    text-decoration: none;
  }
  .row {
    display: flex;
    gap: var(--space-3);
    margin: 0 calc(var(--page-gutter) * -1);
    padding: 0 var(--page-gutter);
    overflow-x: auto;
    list-style: none;
    scroll-padding-inline: var(--page-gutter);
    scroll-snap-type: x proximity;
    scrollbar-width: none;
  }
  .row::-webkit-scrollbar {
    display: none;
  }
  /* A mouse cannot swipe the row. */
  @media (hover: hover) and (pointer: fine) {
    .row {
      padding-bottom: var(--space-2);
      scrollbar-width: thin;
      scrollbar-color: rgb(255 255 255 / 0.25) transparent;
    }
    .row::-webkit-scrollbar {
      display: block;
      height: 8px;
    }
    .row::-webkit-scrollbar-thumb {
      border-radius: 4px;
      background: rgb(255 255 255 / 0.25);
    }
  }
  .slot {
    flex: none;
    width: var(--shelf-tile);
    scroll-snap-align: start;
  }
  /* Same box as AlbumTile, so the row keeps its height when the albums arrive */
  [data-placeholder] {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .placeholder {
    aspect-ratio: 1;
    border-radius: var(--radius-m);
    background: var(--color-surface-2);
  }
  .line {
    width: 70%;
    border-radius: var(--radius-s);
    background: var(--color-surface);
  }
  .line.title {
    margin-top: var(--space-1);
    font-weight: 600;
  }
  .line.artist {
    width: 50%;
    font-size: var(--text-s);
  }
</style>
