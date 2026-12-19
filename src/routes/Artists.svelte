<script lang="ts">
  import { getServices } from '../app/context';
  import { placeholderFor } from '../lib/artwork/artwork';
  import { m } from '../lib/i18n';
  import { hrefFor } from '../lib/router/router.svelte';
  import AlphabetScrubber from '../ui/AlphabetScrubber.svelte';
  import MediaRow from '../ui/MediaRow.svelte';
  import { artistDomId, artistLetterAnchors, sortArtists } from './artists-list';
  import ResourceState from '../ui/ResourceState.svelte';
  import LibrarySectionTitle from './LibrarySectionTitle.svelte';

  const { artists, artwork } = getServices();

  const sorted = $derived(artists.value ? sortArtists(artists.value) : []);
  const anchors = $derived(artistLetterAnchors(sorted));
  const anchorIds = $derived(new Set(anchors.values()));

  $effect(() => artists.watch());

  function jump(letter: string) {
    const id = anchors.get(letter);
    if (id) document.getElementById(artistDomId(id))?.scrollIntoView({ block: 'start' });
  }
</script>

<header>
  <LibrarySectionTitle title={m.artists_title()} />
</header>

<ResourceState resource={artists} errorMessage={m.artists_load_error()}>
  {#snippet children(items)}
    {#if items.length === 0}
      <p class="message">{m.artists_empty()}</p>
    {:else}
      <ul class="list">
        {#each sorted as artist (artist.id)}
          <li id={anchorIds.has(artist.id) ? artistDomId(artist.id) : undefined}>
            <MediaRow
              href={hrefFor({ name: 'artist', id: artist.id })}
              title={artist.name}
              coverSrc={artwork(artist.artwork)}
              placeholder={placeholderFor(artist.name)}
              round
            />
          </li>
        {/each}
      </ul>
      {#if anchors.size > 1}
        <AlphabetScrubber letters={[...anchors.keys()]} onselect={jump} />
      {/if}
    {/if}
  {/snippet}
</ResourceState>

<style>
  header {
    margin-bottom: var(--space-4);
  }
  .list {
    margin: 0;
    /* clear the 48px A–Z scrubber hit strip */
    padding: 0 48px 0 0;
    list-style: none;
  }
  li {
    scroll-margin-top: calc(var(--safe-top) + var(--space-4));
    content-visibility: auto;
    contain-intrinsic-size: auto none auto 64px;
  }
  /* content-visibility clips outside paint, so draw the focus ring inside the row */
  li :global(:focus-visible) {
    outline-offset: -2px;
  }
  .message {
    margin-top: 20vh;
    color: var(--color-text-muted);
    text-align: center;
  }
</style>
