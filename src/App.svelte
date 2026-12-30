<script lang="ts">
  import './ui/tokens.css';
  import LibraryIcon from '@lucide/svelte/icons/library';
  import SearchIcon from '@lucide/svelte/icons/search';
  import SettingsIcon from '@lucide/svelte/icons/settings';
  import { onDestroy } from 'svelte';
  import { cubicIn, cubicOut } from 'svelte/easing';
  import { MediaQuery } from 'svelte/reactivity';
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
  import Folders from './routes/Folders.svelte';
  import Genre from './routes/Genre.svelte';
  import Library from './routes/Library.svelte';
  import NowPlaying from './routes/NowPlaying.svelte';
  import PlayerBar from './routes/PlayerBar.svelte';
  import Playlist from './routes/Playlist.svelte';
  import Playlists from './routes/Playlists.svelte';
  import QueuePanel from './routes/QueuePanel.svelte';
  import Search from './routes/Search.svelte';
  import Settings from './routes/Settings.svelte';
  import ShelfPage from './routes/ShelfPage.svelte';
  import Sidebar from './routes/Sidebar.svelte';
  import ArtworkBackdrop from './ui/ArtworkBackdrop.svelte';
  import ConnectionBanner from './ui/ConnectionBanner.svelte';
  import { DOCKED_QUEUE_QUERY, WIDE_QUERY } from './ui/layout';
  import MiniPlayer from './ui/MiniPlayer.svelte';
  import OfflineCard from './ui/OfflineCard.svelte';
  import { QueuePanelState } from './ui/queue-panel.svelte';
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

  const wide = new MediaQuery(WIDE_QUERY);
  const queueDocked = new MediaQuery(DOCKED_QUEUE_QUERY);
  const queuePanel = new QueuePanelState(localStorage, () => queueDocked.current);

  $effect(() => {
    if (!player.item || queueDocked.current) queuePanel.closeDrawer();
  });

  const libraryRoutes = new Set<Route['name']>([
    'library',
    'shelf',
    'albums',
    'album',
    'artists',
    'artist',
    'folders',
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

{#if wide.current}
  <Sidebar />
{/if}

<div class="page">
  {#if wide.current && player.item}
    <ArtworkBackdrop
      class="window-backdrop"
      src={artwork(player.item.artwork)}
      hue={placeholderFor(player.item.album || player.item.title).hue}
    />
  {/if}
  <main
    class={{
      wide: wide.current,
      'with-player': player.item !== null,
      'with-docked-queue': queueDocked.current && queuePanel.open,
    }}
  >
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
    {:else if route.name === 'folders'}
      {#key route.path}
        <Folders path={route.path} />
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
</div>

{#if wide.current && queuePanel.open}
  <QueuePanel docked={queueDocked.current} onclose={() => queuePanel.close()} />
{/if}

<div class="bottom">
  {#if wide.current}
    {#if player.item}
      <div
        in:fly={{ y: '100%', duration: motionMs(320), easing: cubicOut }}
        out:fly={{ y: '100%', duration: motionMs(200), easing: cubicIn }}
      >
        <PlayerBar
          queueOpen={queuePanel.open}
          onopen={() => (nowPlayingOpen = true)}
          ontogglequeue={() => queuePanel.toggle()}
        />
      </div>
    {/if}
  {:else if player.item}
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
  {#if !wide.current}
    <TabBar {tabs} />
  {/if}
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
      var(--tabbar-height) + var(--player-height) + var(--space-2) + var(--safe-bottom)
    );
  }
  :global(html:has(main.wide.with-player)) {
    --player-inset: calc(var(--player-height) + var(--safe-bottom));
  }
  :global(html:has(main.with-docked-queue)) {
    --queue-inset: var(--queue-panel-width);
  }
  /* Its own stacking context, because the background of <body> would cover the backdrop. */
  .page {
    isolation: isolate;
  }
  /* Muted and accent text keep a contrast of 4.5:1 on this scrim even over a white cover. */
  :global(.window-backdrop) {
    position: fixed;
    --backdrop-scrim: linear-gradient(rgb(15 15 18 / 0.86), rgb(15 15 18 / 0.92));
  }
  main {
    min-height: 100dvh;
    margin: 0 var(--queue-inset) 0 var(--sidebar-width);
    padding: calc(var(--safe-top) + var(--space-4)) calc(var(--safe-right) + var(--page-gutter))
      calc(var(--tabbar-height) + var(--safe-bottom) + var(--space-5))
      calc(var(--safe-left) + var(--page-gutter));
  }
  main.with-player {
    padding-bottom: calc(
      var(--tabbar-height) + var(--player-height) + var(--safe-bottom) + var(--space-6)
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
