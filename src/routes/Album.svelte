<script lang="ts">
  import { untrack } from 'svelte';
  import { ChevronLeft, Play, Shuffle } from '@lucide/svelte';
  import { getServices } from '../app/context';
  import { placeholderFor } from '../lib/artwork/artwork';
  import { m, trackCount } from '../lib/i18n';
  import type { AlbumId } from '../lib/library/ids';
  import type { AlbumDetail } from '../lib/library/types';
  import Cover from '../ui/Cover.svelte';
  import { formatDuration } from '../ui/format';
  import IconButton from '../ui/IconButton.svelte';
  import TrackRow from '../ui/TrackRow.svelte';
  import { withErrorToast } from '../ui/toasts.svelte';
  import { groupByDisc, randomStartIndex, trackArtistLabel } from './album-view';

  let { id }: { id: AlbumId } = $props();

  const { library, playback, player, artwork, connection, router } = getServices();

  let album = $state<AlbumDetail | null>(null);
  let error = $state<Error | null>(null);
  let loading = $state(false);
  const canControl = $derived(connection.status === 'connected');

  async function load() {
    loading = true;
    error = null;
    try {
      album = await library.getAlbum(id);
    } catch (cause) {
      error = cause instanceof Error ? cause : new Error(String(cause));
    } finally {
      loading = false;
    }
  }

  $effect(() => {
    // A reconnect gives a failed load another chance.
    if (connection.status === 'connected') untrack(() => (error = null));
  });

  $effect(() => {
    if (connection.status === 'connected' && !album && !loading && !error) void load();
  });

  function play(index: number, shuffled = false) {
    const tracks = album?.tracks;
    if (!tracks) return;
    void withErrorToast(
      () => playback.playTracks(tracks, index, { shuffled }),
      m.toast_playback_failed(),
    );
  }

  function back() {
    if (history.length > 1) history.back();
    else router.navigate({ name: 'albums' });
  }
</script>

<div class="topbar">
  <IconButton label={m.back()} onclick={back}><ChevronLeft /></IconButton>
</div>

{#if error}
  <div class="message">
    <p>{m.album_load_error()}</p>
    <button type="button" class="button primary" onclick={() => void load()}>{m.retry()}</button>
  </div>
{:else if loading && !album}
  <p class="loading">{m.loading()}</p>
{:else if album}
  <header>
    <Cover
      src={artwork(album.artwork)}
      placeholder={placeholderFor(album.title)}
      alt=""
      size="hero"
    />
    <h1>{album.title}</h1>
    <p class="artist">{album.displayArtist}</p>
    <p class="meta">
      {[album.year, trackCount(album.tracks.length), formatDuration(album.totalDuration)]
        .filter(Boolean)
        .join(' · ')}
    </p>
    <div class="actions">
      <button type="button" class="button primary" disabled={!canControl} onclick={() => play(0)}>
        <Play size={20} aria-hidden="true" />
        {m.album_play()}
      </button>
      <button
        type="button"
        class="button"
        disabled={!canControl}
        onclick={() => play(randomStartIndex(album?.tracks.length ?? 0), true)}
      >
        <Shuffle size={20} aria-hidden="true" />
        {m.album_shuffle()}
      </button>
    </div>
  </header>

  {#each groupByDisc(album.tracks) as group (group.disc)}
    {#if album.discCount > 1}
      <h2 class="disc">{m.album_disc({ number: group.disc })}</h2>
    {/if}
    <ol class="tracks">
      {#each group.tracks as track (track.id)}
        <li>
          <TrackRow
            number={track.trackNumber}
            title={track.title}
            artist={trackArtistLabel(track, album)}
            duration={track.duration}
            playing={player.item?.trackId === track.id}
            disabled={!canControl}
            onplay={() => play(album?.tracks.indexOf(track) ?? 0)}
          />
        </li>
      {/each}
    </ol>
  {/each}
{/if}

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
  h1 {
    margin: var(--space-4) 0 0;
    font-size: var(--text-xl);
  }
  .artist {
    margin: 0;
    color: var(--color-accent);
    font-size: var(--text-l);
  }
  .meta {
    margin: 0;
    color: var(--color-text-muted);
    font-size: var(--text-s);
  }
  .actions {
    display: flex;
    gap: var(--space-3);
    margin-top: var(--space-3);
  }
  .disc {
    margin: var(--space-5) 0 var(--space-2);
    color: var(--color-text-muted);
    font-size: var(--text-s);
    text-transform: uppercase;
    letter-spacing: 0.08em;
  }
  .tracks {
    margin: 0;
    padding: 0;
    list-style: none;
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
  }
  @media (min-width: 900px) {
    header {
      grid-template-columns: auto 1fr;
      justify-items: start;
      text-align: start;
    }
    header :global(.cover) {
      grid-row: span 5;
      width: 280px;
      margin-right: var(--space-5);
    }
  }
</style>
