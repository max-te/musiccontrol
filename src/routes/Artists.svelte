<script lang="ts">
  import { untrack } from 'svelte';
  import { getServices } from '../app/context';
  import { placeholderFor } from '../lib/artwork/artwork';
  import { m } from '../lib/i18n';
  import { hrefFor } from '../lib/router/router.svelte';
  import AlphabetScrubber from '../ui/AlphabetScrubber.svelte';
  import MediaRow from '../ui/MediaRow.svelte';
  import { artistDomId, artistLetterAnchors, sortArtists } from './artists-list';
  import LibrarySectionTitle from './LibrarySectionTitle.svelte';

  const { artists, artwork, connection } = getServices();

  const sorted = $derived(artists.items ? sortArtists(artists.items) : []);
  const anchors = $derived(artistLetterAnchors(sorted));
  const anchorIds = $derived(new Set(anchors.values()));

  $effect(() => {
    if (connection.status === 'connected') untrack(() => void artists.ensureLoaded());
  });

  function jump(letter: string) {
    const id = anchors.get(letter);
    if (id) document.getElementById(artistDomId(id))?.scrollIntoView({ block: 'start' });
  }
</script>

<header>
  <LibrarySectionTitle title={m.artists_title()} />
</header>

{#if artists.error && !artists.items}
  <div class="message">
    <p>{m.artists_load_error()}</p>
    <button type="button" class="button primary" onclick={() => void artists.refresh()}>
      {m.retry()}
    </button>
  </div>
{:else if artists.loading && !artists.items}
  <p class="message">{m.loading()}</p>
{:else if artists.items && artists.items.length === 0}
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
    display: grid;
    gap: var(--space-3);
    justify-items: center;
    margin-top: 20vh;
    color: var(--color-text-muted);
    text-align: center;
  }
</style>
