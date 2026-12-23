<script lang="ts">
  import { getServices } from '../app/context';
  import { placeholderFor } from '../lib/artwork/artwork';
  import type { AlbumId } from '../lib/library/ids';
  import type { AlbumSummary } from '../lib/library/types';
  import { hrefFor } from '../lib/router/router.svelte';
  import AlbumTile from '../ui/AlbumTile.svelte';

  let {
    albums,
    anchorIdFor = () => undefined,
    scrubberGap = false,
  }: {
    albums: readonly AlbumSummary[];
    /** DOM id for A–Z jump targets. */
    anchorIdFor?: (id: AlbumId) => string | undefined;
    /** Leave room on the right for the A–Z scrubber. */
    scrubberGap?: boolean;
  } = $props();

  const { artwork } = getServices();
</script>

<ul class={['grid', { 'scrubber-gap': scrubberGap }]}>
  {#each albums as album (album.id)}
    <li id={anchorIdFor(album.id)}>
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

<style>
  .grid {
    display: grid;
    grid-template-columns: repeat(
      auto-fill,
      minmax(min(var(--grid-tile), calc(50% - var(--space-4))), 1fr)
    );
    /* Every row is as tall as the tallest rendered tile, so rows keep their height when skipped
       tiles render. */
    grid-auto-rows: 1fr;
    gap: var(--space-5) var(--space-4);
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .grid.scrubber-gap {
    /* clear the 48px A–Z scrubber hit strip */
    padding-right: 48px;
  }
  li {
    scroll-margin-top: calc(var(--safe-top) + var(--space-4));
    content-visibility: auto;
  }
  /* Always rendered, so the rows know the tile height from the first layout. A morphing cover is
     rendered too, because a view transition ignores skipped content. */
  li:first-child,
  li:has(:global(.morphing-cover)) {
    content-visibility: visible;
  }
</style>
