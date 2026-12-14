<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import { getServices } from '../app/context';
  import { placeholderFor } from '../lib/artwork/artwork';
  import { m } from '../lib/i18n';
  import type { Track } from '../lib/library/types';
  import { playInAlbum } from '../lib/playback/play-in-album';
  import { hrefFor } from '../lib/router/router.svelte';
  import GenreTile from '../ui/GenreTile.svelte';
  import MediaRow from '../ui/MediaRow.svelte';
  import { withErrorToast } from '../ui/toasts.svelte';
  import TrackMenu, { type TrackMenuTarget } from './TrackMenu.svelte';
  import { moreCount, searchView } from './search-view';

  let { query }: { query: string } = $props();

  const { search, genres, library, playback, player, artwork, connection, router, mirror } =
    getServices();

  const canControl = $derived(connection.status === 'connected');
  const view = $derived(searchView(search));
  const results = $derived(search.results);

  let input: HTMLInputElement | undefined = $state();
  let menu = $state<TrackMenuTarget | null>(null);

  onMount(() => {
    // A shared or restored #/search?q=… link: search right away. Coming back from a result keeps
    // the store's query and results, so nothing is sent again.
    const initial = untrack(() => query);
    if (initial !== search.query) search.setQuery(initial, { immediate: true });
  });

  $effect(() => {
    if (connection.status === 'connected') untrack(() => void genres.ensureLoaded());
  });

  function oninput(event: Event & { currentTarget: HTMLInputElement }) {
    const value = event.currentTarget.value;
    search.setQuery(value);
    router.replace({ name: 'search', query: value });
  }

  function onsubmit(event: SubmitEvent) {
    event.preventDefault();
    // The iOS "Search" key: search now and drop the keyboard so it stops covering the results.
    search.setQuery(search.query, { immediate: true });
    input?.blur();
  }

  function playTrack(track: Track) {
    void withErrorToast(() => playInAlbum(library, playback, track), m.toast_playback_failed());
  }
</script>

<h1>{m.search_title()}</h1>

<form role="search" {onsubmit}>
  <input
    bind:this={input}
    type="search"
    value={search.query}
    {oninput}
    placeholder={m.search_placeholder()}
    aria-label={m.search_placeholder()}
    enterkeyhint="search"
    autocomplete="off"
    autocapitalize="off"
    spellcheck="false"
  />
  {#if library.source === 'live' && mirror.status === 'syncing'}
    <p class="hint">{m.search_preparing()}</p>
  {/if}
</form>

{#snippet more(group: { items: unknown[]; total: number })}
  {#if moreCount(group) > 0}
    <p class="more">{m.search_more({ count: moreCount(group) })}</p>
  {/if}
{/snippet}

{#if view.kind === 'genres'}
  <h2>{m.search_genres()}</h2>
  {#if genres.error && !genres.items}
    <div class="message">
      <p>{m.genres_load_error()}</p>
      <button type="button" class="button primary" onclick={() => void genres.refresh()}>
        {m.retry()}
      </button>
    </div>
  {:else if genres.items}
    <ul class="genres">
      {#each genres.items as genre (genre.id)}
        <li>
          <GenreTile
            href={hrefFor({ name: 'genre', id: genre.id })}
            name={genre.name}
            hue={placeholderFor(genre.name).hue}
          />
        </li>
      {/each}
    </ul>
  {:else}
    <p class="message">{m.loading()}</p>
  {/if}
{:else if view.kind === 'error'}
  <div class="message">
    <p>{m.search_error()}</p>
    <button type="button" class="button primary" onclick={() => void search.run()}>
      {m.retry()}
    </button>
  </div>
{:else if view.kind === 'empty'}
  <p class="message">{m.search_empty({ query: view.query })}</p>
{:else if view.kind === 'results' && results}
  {#if results.artists.items.length > 0}
    <section>
      <h2>{m.search_artists()}</h2>
      <ul class="rows">
        {#each results.artists.items as artist (artist.id)}
          <li>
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
      {@render more(results.artists)}
    </section>
  {/if}
  {#if results.albums.items.length > 0}
    <section>
      <h2>{m.search_albums()}</h2>
      <ul class="rows">
        {#each results.albums.items as album (album.id)}
          <li>
            <MediaRow
              href={hrefFor({ name: 'album', id: album.id })}
              title={album.title}
              subtitle={album.displayArtist}
              coverSrc={artwork(album.artwork)}
              placeholder={placeholderFor(album.title)}
            />
          </li>
        {/each}
      </ul>
      {@render more(results.albums)}
    </section>
  {/if}
  {#if results.tracks.items.length > 0}
    <section>
      <h2>{m.search_songs()}</h2>
      <ul class="rows">
        {#each results.tracks.items as track (track.id)}
          <li>
            <MediaRow
              title={track.title}
              subtitle={track.displayArtist}
              coverSrc={artwork(track.artwork)}
              placeholder={placeholderFor(track.albumTitle || track.title)}
              playing={player.item?.trackId === track.id}
              disabled={!canControl}
              onclick={() => playTrack(track)}
              onmore={() => (menu = { title: track.title, tracks: [track] })}
            />
          </li>
        {/each}
      </ul>
      {@render more(results.tracks)}
    </section>
  {/if}
{:else if view.kind === 'loading'}
  <p class="message">{m.loading()}</p>
{/if}

<TrackMenu target={menu} onclose={() => (menu = null)} />

<style>
  .hint {
    margin: var(--space-2) 0 0;
    color: var(--color-text-muted);
    font-size: var(--text-s);
  }
  h1 {
    margin: 0 0 var(--space-4);
    font-size: var(--text-xl);
  }
  form {
    margin-bottom: var(--space-5);
  }
  input {
    width: 100%;
    min-height: var(--touch);
    padding: 0 var(--space-4);
    border: 1px solid var(--color-border);
    border-radius: 999px;
    background: var(--color-surface);
    color: var(--color-text);
    /* ≥ 16px: iOS zooms into smaller inputs on focus */
    font-size: max(16px, var(--text-m));
  }
  h2 {
    margin: 0 0 var(--space-3);
    font-size: var(--text-l);
  }
  section + section {
    margin-top: var(--space-5);
  }
  .rows {
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .genres {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(150px, calc(50% - var(--space-3))), 1fr));
    gap: var(--space-3);
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .more {
    margin: var(--space-2) var(--space-2) 0;
    color: var(--color-text-muted);
    font-size: var(--text-s);
  }
  .message {
    display: grid;
    gap: var(--space-3);
    justify-items: center;
    margin-top: 15vh;
    color: var(--color-text-muted);
    text-align: center;
  }
</style>
