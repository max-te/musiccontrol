<script lang="ts">
  import Dices from '@lucide/svelte/icons/dices';
  import Disc3 from '@lucide/svelte/icons/disc-3';
  import ListMusic from '@lucide/svelte/icons/list-music';
  import MicVocal from '@lucide/svelte/icons/mic-vocal';
  import { getServices } from '../app/context';
  import { m } from '../lib/i18n';
  import { HISTORY_SHELVES, type HistoryShelf } from '../lib/library/shelves';
  import { hrefFor } from '../lib/router/router.svelte';
  import { withErrorToast } from '../ui/toasts.svelte';
  import AlbumShelf from './AlbumShelf.svelte';
  import { keepShelvesFresh } from './shelf-refresh.svelte';

  const { shelves, connection, player, queueService } = getServices();

  const sections = [
    { href: hrefFor({ name: 'albums' }), label: m.nav_albums(), icon: Disc3 },
    { href: hrefFor({ name: 'artists' }), label: m.nav_artists(), icon: MicVocal },
    { href: hrefFor({ name: 'playlists' }), label: m.nav_playlists(), icon: ListMusic },
  ];

  const historyTitles: Record<HistoryShelf, string> = {
    played: m.shelf_played(),
    added: m.shelf_added(),
    top: m.shelf_top(),
  };

  const allShelves = Object.values(shelves);
  const someFailed = $derived(
    allShelves.some((list) => list.items === null && list.error !== null),
  );

  keepShelvesFresh({
    connection,
    player,
    lists: () => allShelves,
    history: () => [shelves.played, shelves.top],
    // Random albums change only when the page is shown, unless they failed to load.
    reconnect: () => [
      shelves.played,
      shelves.added,
      shelves.top,
      ...(shelves.random.items ? [] : [shelves.random]),
    ],
  });

  function startParty() {
    void withErrorToast(() => queueService.startPartyMode(), m.toast_playback_failed());
  }
</script>

<h1>{m.nav_library()}</h1>

<ul class="sections" aria-label={m.nav_library()}>
  {#each sections as section (section.href)}
    <li>
      <a class="section" href={section.href}>
        <section.icon aria-hidden="true" />
        <span>{section.label}</span>
      </a>
    </li>
  {/each}
</ul>

{#if someFailed}
  <p class="error">{m.shelves_load_error()}</p>
{/if}

{#each HISTORY_SHELVES as shelf (shelf)}
  <AlbumShelf
    title={historyTitles[shelf]}
    list={shelves[shelf]}
    seeAllHref={hrefFor({ name: 'shelf', shelf })}
    rememberScrollAs={shelf}
  />
{/each}

<AlbumShelf title={m.shelf_random()} list={shelves.random} keepHeader>
  {#snippet actions()}
    <button
      type="button"
      class="button primary party"
      disabled={connection.status !== 'connected'}
      onclick={startParty}
    >
      <Dices size={18} aria-hidden="true" />
      {m.party_start()}
    </button>
  {/snippet}
</AlbumShelf>

<style>
  h1 {
    margin: 0 0 var(--space-4);
    font-size: var(--text-xl);
  }
  .sections {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: var(--space-2);
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .section {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: var(--space-2);
    min-height: 76px;
    border-radius: var(--radius-m);
    background: var(--color-surface-2);
    color: inherit;
    font-size: var(--text-s);
    font-weight: 600;
    text-decoration: none;
  }
  @media (hover: hover) {
    .section:hover {
      filter: brightness(1.15);
    }
  }
  .section:active {
    background: var(--color-surface);
  }
  .section :global(svg) {
    color: var(--color-accent);
  }
  .error {
    margin: var(--space-4) 0 0;
    color: var(--color-text-muted);
    font-size: var(--text-s);
  }
  .party {
    padding: 0 var(--space-4);
  }
</style>
