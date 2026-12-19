<script lang="ts">
  import ChevronRight from '@lucide/svelte/icons/chevron-right';
  import ListMusic from '@lucide/svelte/icons/list-music';
  import Plus from '@lucide/svelte/icons/plus';
  import { untrack } from 'svelte';
  import { getServices } from '../app/context';
  import { m } from '../lib/i18n';
  import { playlistsUnsupported } from '../lib/playlists/availability';
  import { hrefFor } from '../lib/router/router.svelte';
  import LibrarySectionTitle from './LibrarySectionTitle.svelte';
  import { runPlaylistCommand } from './playlist-command';
  import PlaylistNameDialog from './PlaylistNameDialog.svelte';

  const { playlists, playlistService, connection } = getServices();

  const live = $derived(!playlistsUnsupported(connection));
  let creating = $state(false);

  $effect(() => {
    // Reload when the tab is shown and on every reconnect; services.ts covers visibility and broadcasts.
    if (connection.status === 'connected' && live) untrack(() => void playlists.refresh());
  });

  async function create(name: string) {
    creating = false;
    const created = await runPlaylistCommand(async () => {
      await playlistService.create(name, []);
      return true;
    });
    if (!created) void playlists.refresh();
  }
</script>

<header>
  <LibrarySectionTitle title={m.nav_playlists()} />
  {#if live}
    <button
      type="button"
      class="button"
      disabled={connection.status !== 'connected'}
      onclick={() => (creating = true)}
    >
      <Plus size={20} aria-hidden="true" />
      {m.playlists_new()}
    </button>
  {/if}
</header>

{#if !live}
  <p class="message">{m.playlists_need_websocket()}</p>
{:else if playlists.error && !playlists.items}
  <div class="message">
    <p>{m.playlists_load_error()}</p>
    <button type="button" class="button primary" onclick={() => void playlists.refresh()}>
      {m.retry()}
    </button>
  </div>
{:else if playlists.loading && !playlists.items}
  <p class="message">{m.loading()}</p>
{:else if playlists.items && playlists.items.length === 0}
  <p class="message">{m.playlists_empty()}</p>
{:else if playlists.items}
  <ul class="list">
    {#each playlists.items as name (name)}
      <li>
        <a class="row" href={hrefFor({ name: 'playlist', playlist: name })}>
          <ListMusic aria-hidden="true" />
          <span class="name">{name}</span>
          <ChevronRight aria-hidden="true" />
        </a>
      </li>
    {/each}
  </ul>
{/if}

<PlaylistNameDialog
  open={creating}
  mode="create"
  onsubmit={(name) => void create(name)}
  oncancel={() => (creating = false)}
/>

<style>
  header {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
    margin-bottom: var(--space-4);
  }
  .list {
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .row {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    min-height: 56px;
    padding: var(--space-2);
    border-radius: var(--radius-s);
    color: inherit;
    text-decoration: none;
  }
  .row:active {
    background: var(--color-surface-2);
  }
  .row :global(svg) {
    flex: none;
    color: var(--color-text-muted);
  }
  .name {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .message {
    margin-top: 20vh;
    color: var(--color-text-muted);
    text-align: center;
  }
  div.message {
    display: grid;
    gap: var(--space-3);
    justify-items: center;
  }
</style>
