<script lang="ts">
  import Disc3 from '@lucide/svelte/icons/disc-3';
  import Folder from '@lucide/svelte/icons/folder';
  import LibraryIcon from '@lucide/svelte/icons/library';
  import ListMusic from '@lucide/svelte/icons/list-music';
  import MicVocal from '@lucide/svelte/icons/mic-vocal';
  import Plus from '@lucide/svelte/icons/plus';
  import SearchIcon from '@lucide/svelte/icons/search';
  import SettingsIcon from '@lucide/svelte/icons/settings';
  import type { Component } from 'svelte';
  import { getServices } from '../app/context';
  import { m } from '../lib/i18n';
  import { canEditPlaylists, playlistsUnsupported } from '../lib/playlists/availability';
  import { hrefFor, type Route } from '../lib/router/router.svelte';
  import IconButton from '../ui/IconButton.svelte';
  import CreatePlaylist from './CreatePlaylist.svelte';
  import { currentHref } from './sidebar-current';

  const { router, search, playlists, connection } = getServices();

  const live = $derived(!playlistsUnsupported(connection));
  const current = $derived(currentHref(router.route));
  let creating = $state(false);

  $effect(() => playlists.watch());
</script>

{#snippet link(route: Route, label: string, Icon?: Component<{ 'aria-hidden'?: 'true' }>)}
  <a
    href={hrefFor(route)}
    title={label}
    class={{ indented: !Icon }}
    aria-current={currentHref(route) === current ? 'page' : undefined}
  >
    {#if Icon}<Icon aria-hidden="true" />{/if}
    <span>{label}</span>
  </a>
{/snippet}

<nav class="sidebar">
  <div class="sections">
    {@render link({ name: 'library' }, m.nav_library(), LibraryIcon)}
    {@render link({ name: 'search', query: search.query }, m.nav_search(), SearchIcon)}
    {@render link({ name: 'albums' }, m.nav_albums(), Disc3)}
    {@render link({ name: 'artists' }, m.nav_artists(), MicVocal)}
    {@render link({ name: 'folders', path: null }, m.nav_folders(), Folder)}
    <div class="playlists">
      {@render link({ name: 'playlists' }, m.nav_playlists(), ListMusic)}
      {#if live}
        <IconButton
          label={m.playlists_new()}
          disabled={!canEditPlaylists(connection)}
          onclick={() => (creating = true)}
        >
          <Plus />
        </IconButton>
      {/if}
    </div>
    {#if live}
      {#if playlists.value}
        {#each playlists.value as name (name)}
          {@render link({ name: 'playlist', playlist: name }, name)}
        {/each}
      {:else if playlists.error}
        <p class="error">{m.playlists_load_error()}</p>
      {/if}
    {/if}
  </div>
  <div class="settings">
    {@render link({ name: 'settings' }, m.nav_settings(), SettingsIcon)}
  </div>
</nav>

<CreatePlaylist open={creating} onclose={() => (creating = false)} />

<style>
  .sidebar {
    position: fixed;
    top: 0;
    bottom: var(--player-inset, 0px);
    left: 0;
    z-index: 10;
    /* Own transition group, so that the morphing album cover is painted below the sidebar. */
    view-transition-name: sidebar;
    display: flex;
    flex-direction: column;
    width: var(--sidebar-width, 240px);
    padding: var(--safe-top) 0 0 var(--safe-left);
    border-right: 1px solid var(--color-border);
  }
  .sections {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    overscroll-behavior: contain;
    padding: var(--space-4) var(--space-2) var(--space-2);
  }
  .settings {
    padding: var(--space-2);
    border-top: 1px solid var(--color-border);
  }
  .playlists {
    display: flex;
    align-items: center;
    margin-top: var(--space-4);
  }
  a {
    display: flex;
    flex: 1;
    align-items: center;
    gap: var(--space-3);
    min-width: 0;
    min-height: var(--touch);
    padding: 0 var(--space-3);
    border-radius: var(--radius-s);
    color: var(--color-text-muted);
    text-decoration: none;
  }
  /* Lines names up with the labels above, which have a 24 px icon. */
  .indented {
    padding-left: calc(var(--space-3) * 2 + 24px);
  }
  a[aria-current] {
    background: rgb(255 255 255 / 0.08);
    color: var(--color-text);
    font-weight: 600;
  }
  a[aria-current] :global(svg) {
    color: var(--color-accent);
  }
  a :global(svg) {
    flex: none;
  }
  /* The scrolling list clips outside paint, so draw the focus ring inside the row. */
  a:focus-visible {
    outline-offset: -2px;
  }
  @media (hover: hover) {
    a:hover {
      color: var(--color-text);
    }
  }
  span {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .error {
    margin: var(--space-2) var(--space-3);
    color: var(--color-text-muted);
    font-size: var(--text-s);
  }
</style>
