<script lang="ts">
  import { untrack } from 'svelte';
  import { ChevronLeft, Ellipsis, Play, Shuffle } from '@lucide/svelte';
  import { getServices } from '../app/context';
  import { placeholderFor } from '../lib/artwork/artwork';
  import { m } from '../lib/i18n';
  import { appearsOn } from '../lib/library/artist-detail';
  import type { ArtistId } from '../lib/library/ids';
  import { ArtistNotFoundError } from '../lib/library/repository';
  import type { Track } from '../lib/library/types';
  import { playInAlbum } from '../lib/playback/play-in-album';
  import { hrefFor } from '../lib/router/router.svelte';
  import Cover from '../ui/Cover.svelte';
  import IconButton from '../ui/IconButton.svelte';
  import MediaRow from '../ui/MediaRow.svelte';
  import { withErrorToast } from '../ui/toasts.svelte';
  import AlbumGrid from './AlbumGrid.svelte';
  import { randomStartIndex } from './album-view';
  import { sortAlbums } from './albums-grid';
  import { DetailResource } from './detail-resource.svelte';
  import TrackMenu, { type TrackMenuTarget } from './TrackMenu.svelte';

  let { id }: { id: ArtistId } = $props();

  const { library, playback, player, artwork, connection, router } = getServices();

  const detail = new DetailResource(() => library.getArtist(id));
  const ownAlbums = $derived(detail.value ? sortAlbums(detail.value.albums, 'artist') : []);
  const others = $derived(detail.value ? appearsOn(detail.value) : []);
  const canControl = $derived(connection.status === 'connected');
  let menu = $state<TrackMenuTarget | null>(null);

  $effect(() => {
    if (connection.status === 'connected') untrack(() => detail.clearError());
  });

  $effect(() => {
    if (connection.status === 'connected' && detail.needsLoad) void detail.load();
  });

  function playAll(shuffled: boolean) {
    const tracks = detail.value?.tracks;
    if (!tracks?.length) return;
    const start = shuffled ? randomStartIndex(tracks.length) : 0;
    void withErrorToast(
      () => playback.playTracks(tracks, start, { shuffled }),
      m.toast_playback_failed(),
    );
  }

  function playTrack(track: Track) {
    void withErrorToast(() => playInAlbum(library, playback, track), m.toast_playback_failed());
  }

  function back() {
    if (history.length > 1) history.back();
    else router.navigate({ name: 'artists' });
  }
</script>

<div class="topbar">
  <IconButton label={m.back()} onclick={back}><ChevronLeft /></IconButton>
</div>

{#if detail.error instanceof ArtistNotFoundError}
  <div class="message">
    <p>{m.artist_not_found()}</p>
    <a class="button" href={hrefFor({ name: 'artists' })}>{m.artist_back_to_list()}</a>
  </div>
{:else if detail.error}
  <div class="message">
    <p>{m.artist_load_error()}</p>
    <button type="button" class="button primary" onclick={() => void detail.load()}>
      {m.retry()}
    </button>
  </div>
{:else if detail.loading && !detail.value}
  <p class="message">{m.loading()}</p>
{:else if detail.value}
  {@const artist = detail.value.artist}
  <header>
    <div class="portrait">
      <Cover
        src={artwork(artist.artwork)}
        placeholder={placeholderFor(artist.name)}
        alt=""
        size="hero"
      />
    </div>
    <h1>{artist.name}</h1>
    {#if detail.value.tracks.length > 0}
      <div class="actions">
        <button
          type="button"
          class="button primary"
          disabled={!canControl}
          onclick={() => playAll(false)}
        >
          <Play size={20} aria-hidden="true" />
          {m.album_play()}
        </button>
        <button type="button" class="button" disabled={!canControl} onclick={() => playAll(true)}>
          <Shuffle size={20} aria-hidden="true" />
          {m.album_shuffle()}
        </button>
        <IconButton
          label={m.more_actions()}
          disabled={!canControl}
          onclick={() =>
            detail.value && (menu = { title: artist.name, tracks: detail.value.tracks })}
        >
          <Ellipsis />
        </IconButton>
      </div>
    {/if}
  </header>

  {#if ownAlbums.length > 0}
    <section>
      <h2>{m.artist_albums()}</h2>
      <AlbumGrid albums={ownAlbums} />
    </section>
  {/if}

  {#if others.length > 0}
    <section>
      <h2>{m.artist_appears_on()}</h2>
      <ul class="rows">
        {#each others as track (track.id)}
          <li>
            <MediaRow
              title={track.title}
              subtitle={track.albumTitle}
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
    </section>
  {/if}

  {#if ownAlbums.length === 0 && others.length === 0}
    <p class="message">{m.artist_no_songs()}</p>
  {/if}
{/if}

<TrackMenu target={menu} onclose={() => (menu = null)} />

<style>
  .topbar {
    margin: calc(var(--space-2) * -1) 0 0 calc(var(--space-3) * -1);
  }
  header {
    display: grid;
    justify-items: center;
    gap: var(--space-2);
    margin-bottom: var(--space-5);
    text-align: center;
  }
  .portrait :global(.cover) {
    width: min(50vw, 24dvh, 240px);
    border-radius: 50%;
  }
  h1 {
    margin: var(--space-4) 0 0;
    font-size: var(--text-xl);
  }
  .actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-3);
    margin-top: var(--space-3);
  }
  /* Narrower than the global button so Play, Shuffle and ⋯ share one row on a 375 px phone. */
  .actions .button {
    padding-inline: var(--space-4);
  }
  section {
    margin-top: var(--space-5);
  }
  h2 {
    margin: 0 0 var(--space-3);
    font-size: var(--text-l);
  }
  .rows {
    margin: 0;
    padding: 0;
    list-style: none;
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
