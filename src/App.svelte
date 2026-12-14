<script lang="ts">
  import './ui/tokens.css';
  import {
    Disc3,
    ListMusic,
    MicVocal,
    Search as SearchIcon,
    Settings as SettingsIcon,
  } from '@lucide/svelte';
  import { onDestroy } from 'svelte';
  import { setServices } from './app/context';
  import { createServices } from './app/services';
  import { placeholderFor } from './lib/artwork/artwork';
  import { m } from './lib/i18n';
  import { hrefFor } from './lib/router/router.svelte';
  import Album from './routes/Album.svelte';
  import Albums from './routes/Albums.svelte';
  import Artist from './routes/Artist.svelte';
  import Artists from './routes/Artists.svelte';
  import Genre from './routes/Genre.svelte';
  import NowPlaying from './routes/NowPlaying.svelte';
  import Playlist from './routes/Playlist.svelte';
  import Playlists from './routes/Playlists.svelte';
  import Search from './routes/Search.svelte';
  import Settings from './routes/Settings.svelte';
  import ConnectionBanner from './ui/ConnectionBanner.svelte';
  import IdleBar from './ui/IdleBar.svelte';
  import MiniPlayer from './ui/MiniPlayer.svelte';
  import OfflineCard from './ui/OfflineCard.svelte';
  import TabBar from './ui/TabBar.svelte';
  import ToastHost from './ui/ToastHost.svelte';
  import { withErrorToast } from './ui/toasts.svelte';

  const services = createServices();
  setServices(services);
  onDestroy(services.stop);

  const { connection, player, playback, router, artwork, search, queueService } = services;
  let nowPlayingOpen = $state(false);
  const route = $derived(router.route);
  const showOffline = $derived(connection.status === 'offline' && route.name !== 'settings');

  const showIdleBar = $derived(player.item === null && connection.status === 'connected');

  function startParty() {
    void withErrorToast(() => queueService.startPartyMode(), m.toast_playback_failed());
  }

  const tabs = $derived([
    {
      href: hrefFor({ name: 'albums' }),
      label: m.nav_albums(),
      icon: Disc3,
      active: route.name === 'albums' || route.name === 'album',
    },
    {
      href: hrefFor({ name: 'artists' }),
      label: m.nav_artists(),
      icon: MicVocal,
      active: route.name === 'artists' || route.name === 'artist',
    },
    {
      href: hrefFor({ name: 'playlists' }),
      label: m.nav_playlists(),
      icon: ListMusic,
      active: route.name === 'playlists' || route.name === 'playlist',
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

<main class:with-player={player.item !== null || showIdleBar}>
  {#if showOffline}
    <OfflineCard
      onretry={() => connection.retryNow()}
      settingsHref={hrefFor({ name: 'settings' })}
    />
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
    <Albums />
  {/if}
</main>

<div class="bottom">
  {#if player.item}
    <MiniPlayer
      title={player.item.title}
      artist={player.item.artist}
      coverSrc={artwork(player.item.artwork)}
      placeholder={placeholderFor(player.item.album || player.item.title)}
      playing={player.playing}
      disabled={connection.status !== 'connected'}
      ontoggle={() => void withErrorToast(() => playback.togglePause(), m.toast_action_failed())}
      onopen={() => (nowPlayingOpen = true)}
    />
  {:else if showIdleBar}
    <IdleBar onparty={startParty} />
  {/if}
  <TabBar {tabs} />
</div>

<NowPlaying open={nowPlayingOpen} onclose={() => (nowPlayingOpen = false)} />
<ToastHost />

<style>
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
    display: grid;
    /* minmax(0, …): otherwise a long track title widens the column past the viewport. */
    grid-template-columns: minmax(0, 1fr);
    gap: var(--space-2);
  }
</style>
