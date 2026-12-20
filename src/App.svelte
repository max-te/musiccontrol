<script lang="ts">
  import './ui/tokens.css';
  import LibraryIcon from '@lucide/svelte/icons/library';
  import SearchIcon from '@lucide/svelte/icons/search';
  import SettingsIcon from '@lucide/svelte/icons/settings';
  import { onDestroy } from 'svelte';
  import { cubicIn, cubicOut } from 'svelte/easing';
  import { fly } from 'svelte/transition';
  import { motionMs } from './ui/motion';
  import { setServices } from './app/context';
  import { createServices } from './app/services';
  import { placeholderFor } from './lib/artwork/artwork';
  import { m } from './lib/i18n';
  import { hrefFor, type Route } from './lib/router/router.svelte';
  import Album from './routes/Album.svelte';
  import Albums from './routes/Albums.svelte';
  import Artist from './routes/Artist.svelte';
  import Artists from './routes/Artists.svelte';
  import Genre from './routes/Genre.svelte';
  import Library from './routes/Library.svelte';
  import NowPlaying from './routes/NowPlaying.svelte';
  import Playlist from './routes/Playlist.svelte';
  import Playlists from './routes/Playlists.svelte';
  import Search from './routes/Search.svelte';
  import Settings from './routes/Settings.svelte';
  import ShelfPage from './routes/ShelfPage.svelte';
  import ConnectionBanner from './ui/ConnectionBanner.svelte';
  import MiniPlayer from './ui/MiniPlayer.svelte';
  import OfflineCard from './ui/OfflineCard.svelte';
  import TabBar from './ui/TabBar.svelte';
  import ToastHost from './ui/ToastHost.svelte';
  import { withErrorToast } from './ui/toasts.svelte';

  const services = createServices();
  setServices(services);
  onDestroy(services.stop);

  const { connection, player, playback, router, artwork, search } = services;
  let nowPlayingOpen = $state(false);
  /** The mini player's height plus the gap, so it starts fully behind the tab bar. */
  const MINI_PLAYER_TRAVEL_PX = 72;
  const route = $derived(router.route);
  const showOffline = $derived(connection.status === 'offline' && route.name !== 'settings');

  const libraryRoutes = new Set<Route['name']>([
    'library',
    'shelf',
    'albums',
    'album',
    'artists',
    'artist',
    'playlists',
    'playlist',
  ]);

  const tabs = $derived([
    {
      href: hrefFor({ name: 'library' }),
      label: m.nav_library(),
      icon: LibraryIcon,
      active: libraryRoutes.has(route.name),
    },
    {
      href: hrefFor({ name: 'search', query: search.query }),
      label: m.nav_search(),
      icon: SearchIcon,
      active: route.name === 'search' || route.name === 'genre',
    },
    {
      href: hrefFor({ name: 'settings' }),
      label: m.nav_settings(),
      icon: SettingsIcon,
      active: route.name === 'settings',
    },
  ]);
</script>

<ConnectionBanner status={connection.status} />

<main class:with-player={player.item !== null}>
  {#if showOffline}
    <OfflineCard
      onretry={() => connection.retryNow()}
      settingsHref={hrefFor({ name: 'settings' })}
    />
  {:else if route.name === 'shelf'}
    {#key route.shelf}
      <ShelfPage shelf={route.shelf} />
    {/key}
  {:else if route.name === 'albums'}
    <Albums />
  {:else if route.name === 'album'}
    {#key route.id}
      <Album id={route.id} />
    {/key}
  {:else if route.name === 'artists'}
    <Artists />
  {:else if route.name === 'artist'}
    {#key route.id}
      <Artist id={route.id} />
    {/key}
  {:else if route.name === 'playlists'}
    <Playlists />
  {:else if route.name === 'playlist'}
    {#key route.playlist}
      <Playlist name={route.playlist} />
    {/key}
  {:else if route.name === 'search'}
    <Search query={route.query} />
  {:else if route.name === 'genre'}
    {#key route.id}
      <Genre id={route.id} />
    {/key}
  {:else if route.name === 'settings'}
    <Settings />
  {:else}
    <Library />
  {/if}
</main>

<div class="bottom">
  {#if player.item}
    <div
      in:fly={{ y: MINI_PLAYER_TRAVEL_PX, duration: motionMs(320), easing: cubicOut }}
      out:fly={{ y: MINI_PLAYER_TRAVEL_PX, duration: motionMs(200), easing: cubicIn }}
    >
      <MiniPlayer
        title={player.item.title}
        artist={player.item.artist}
        coverSrc={artwork(player.item.artwork)}
        placeholder={placeholderFor(player.item.album || player.item.title)}
        playing={player.playing}
        clock={player.clock}
        disabled={connection.status !== 'connected'}
        ontoggle={() => void withErrorToast(() => playback.togglePause(), m.toast_action_failed())}
        onopen={() => (nowPlayingOpen = true)}
      />
    </div>
  {/if}
  <TabBar {tabs} />
</div>

<NowPlaying open={nowPlayingOpen} onclose={() => (nowPlayingOpen = false)} />
<ToastHost />

<style>
  :global(html) {
    scroll-padding-top: var(--safe-top);
    scroll-padding-bottom: calc(var(--tabbar-height) + var(--safe-bottom));
  }
  :global(html:has(main.with-player)) {
    scroll-padding-bottom: calc(
      var(--tabbar-height) + var(--miniplayer-height) + var(--space-2) + var(--safe-bottom)
    );
  }
  main {
    min-height: 100dvh;
    padding: calc(var(--safe-top) + var(--space-4)) calc(var(--safe-right) + var(--space-4))
      calc(var(--tabbar-height) + var(--safe-bottom) + var(--space-5))
      calc(var(--safe-left) + var(--space-4));
  }
  main.with-player {
    padding-bottom: calc(
      var(--tabbar-height) + var(--miniplayer-height) + var(--safe-bottom) + var(--space-6)
    );
  }
  .bottom {
    position: fixed;
    inset-inline: 0;
    bottom: 0;
    z-index: 10;
    /* Own transition group, so that the morphing album cover is painted below the bar. */
    view-transition-name: bottom-bar;
    display: grid;
    /* minmax(0, …): otherwise a long track title widens the column past the viewport. */
    grid-template-columns: minmax(0, 1fr);
    gap: var(--space-2);
  }
</style>
