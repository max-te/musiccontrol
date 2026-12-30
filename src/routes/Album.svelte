<script lang="ts">
  import Ellipsis from '@lucide/svelte/icons/ellipsis';
  import Play from '@lucide/svelte/icons/play';
  import Shuffle from '@lucide/svelte/icons/shuffle';
  import { getServices } from '../app/context';
  import { placeholderFor } from '../lib/artwork/artwork';
  import { m, trackCount } from '../lib/i18n';
  import type { AlbumId } from '../lib/library/ids';
  import ArtistLink from '../ui/ArtistLink.svelte';
  import ArtworkBackdrop from '../ui/ArtworkBackdrop.svelte';
  import Cover from '../ui/Cover.svelte';
  import { ALBUM_COVER_ID } from '../ui/cover-transition';
  import { formatDuration } from '../ui/format';
  import IconButton from '../ui/IconButton.svelte';
  import ResourceState from '../ui/ResourceState.svelte';
  import TrackRow from '../ui/TrackRow.svelte';
  import { withErrorToast } from '../ui/toasts.svelte';
  import { groupByDisc, randomStartIndex, trackArtistLabel } from './album-view';
  import BackButton from './BackButton.svelte';
  import TrackMenu, { type TrackMenuTarget } from './TrackMenu.svelte';

  let { id }: { id: AlbumId } = $props();

  const { playback, player, artwork, connection, router, album: openAlbum } = getServices();

  // The page is keyed by id, so one resource serves one id.
  // svelte-ignore state_referenced_locally
  const detail = openAlbum(id);
  const canControl = $derived(connection.status === 'connected');
  let menu = $state<TrackMenuTarget | null>(null);

  $effect(() => detail.watch());

  function play(index: number, shuffled = false) {
    const tracks = detail.value?.tracks;
    if (!tracks) return;
    void withErrorToast(
      () => playback.playTracks(tracks, index, { shuffled }),
      m.toast_playback_failed(),
    );
  }
</script>

<div class="topbar">
  <BackButton fallback={{ name: 'albums' }} />
</div>

<ResourceState resource={detail} errorMessage={m.album_load_error()}>
  {#snippet children(album)}
    <header>
      <ArtworkBackdrop src={artwork(album.artwork)} hue={placeholderFor(album.title).hue} />
      <Cover
        id={ALBUM_COVER_ID}
        src={artwork(album.artwork)}
        placeholder={placeholderFor(album.title)}
        alt=""
        size="hero"
      />
      <h1>{album.title}</h1>
      <ArtistLink
        class="artist"
        label={album.displayArtist}
        artists={album.albumArtists}
        onselect={(artist) => router.navigate({ name: 'artist', id: artist.id })}
      />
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
          onclick={() => play(randomStartIndex(album.tracks.length), true)}
        >
          <Shuffle size={20} aria-hidden="true" />
          {m.album_shuffle()}
        </button>
        <IconButton
          label={m.more_actions()}
          disabled={!canControl}
          onclick={(event) =>
            (menu = {
              title: album.title,
              tracks: album.tracks,
              trigger: event.currentTarget,
            })
          }
        >
          <Ellipsis />
        </IconButton>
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
              onplay={() => play(album.tracks.indexOf(track))}
              onmore={(trigger) => (menu = { title: track.title, tracks: [track], trigger })}
            />
          </li>
        {/each}
      </ol>
    {/each}
  {/snippet}
</ResourceState>

<TrackMenu target={menu} onclose={() => (menu = null)} />

<style>
  .topbar {
    /* Above the header's backdrop, which reaches up to the top of the page. */
    position: relative;
    z-index: 1;
    margin: calc(var(--space-2) * -1) 0 0 calc(var(--space-3) * -1);
  }
  header {
    position: relative;
    isolation: isolate;
    display: grid;
    justify-items: center;
    gap: var(--space-2);
    margin-bottom: var(--space-5);
    text-align: center;
  }
  /* From the top of the page to just below the header, edge to edge across the page padding.
     The top offset is the page padding plus the top bar. */
  header :global(.backdrop) {
    inset: calc(-1 * (var(--safe-top) + var(--space-4) + var(--touch) - var(--space-2)))
      calc(-1 * (var(--safe-right) + var(--page-gutter))) calc(-1 * var(--space-5))
      calc(-1 * (var(--safe-left) + var(--page-gutter)));
  }
  h1 {
    margin: var(--space-4) 0 0;
    font-size: var(--text-xl);
  }
  header :global(.artist) {
    margin: 0;
    color: var(--color-accent);
    font-size: var(--text-l);
  }
  /* A 48 px touch target that keeps the header's spacing. */
  header :global(button.artist) {
    padding-block: 11px;
    margin-block: -11px;
  }
  .meta {
    margin: 0;
    color: var(--color-text-muted);
    font-size: var(--text-s);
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
    /* The text sits beside the cover here, so the tint fades out towards it. */
    header :global(.backdrop) {
      --backdrop-scrim: linear-gradient(
        to right,
        rgb(15 15 18 / 0.35),
        rgb(15 15 18 / 0.6) 200px,
        rgb(15 15 18 / 0.9) 320px,
        rgb(15 15 18 / 0.92)
      );
    }
  }
</style>
