<script lang="ts">
  import ChevronRight from '@lucide/svelte/icons/chevron-right';
  import ListMusic from '@lucide/svelte/icons/list-music';
  import Plus from '@lucide/svelte/icons/plus';
  import { getServices } from '../app/context';
  import { m } from '../lib/i18n';
  import { canEditPlaylists, playlistsUnsupported } from '../lib/playlists/availability';
  import { hrefFor } from '../lib/router/router.svelte';
  import ResourceState from '../ui/ResourceState.svelte';
  import LibrarySectionTitle from './LibrarySectionTitle.svelte';
  import { runPlaylistCommand } from './playlist-command';
  import PlaylistNameDialog from './PlaylistNameDialog.svelte';

  const { playlists, playlistService, connection } = getServices();

  const live = $derived(!playlistsUnsupported(connection));
  let creating = $state(false);

  $effect(() => playlists.watch());

  async function create(name: string) {
    creating = false;
    const created = await runPlaylistCommand(async () => {
      await playlistService.create(name, []);
      return true;
    });
    if (!created) playlists.retry();
  }
</script>

<header>
  <LibrarySectionTitle title={m.nav_playlists()} />
  {#if live}
    <button
      type="button"
      class="button"
      disabled={!canEditPlaylists(connection)}
      onclick={() => (creating = true)}
    >
      <Plus size={20} aria-hidden="true" />
      {m.playlists_new()}
    </button>
  {/if}
</header>

{#if !live}
  <p class="message">{m.playlists_need_websocket()}</p>
{:else}
  <ResourceState resource={playlists} errorMessage={m.playlists_load_error()}>
    {#snippet children(names)}
      {#if names.length === 0}
        <p class="message">{m.playlists_empty()}</p>
      {:else}
        <ul class="list">
          {#each names as name (name)}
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
    {/snippet}
  </ResourceState>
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
</style>
