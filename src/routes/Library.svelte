<script lang="ts">
  import { ChevronRight, Disc3, ListMusic, MicVocal } from '@lucide/svelte';
  import { m } from '../lib/i18n';
  import { hrefFor } from '../lib/router/router.svelte';

  const sections = [
    { href: hrefFor({ name: 'albums' }), label: m.nav_albums(), icon: Disc3 },
    { href: hrefFor({ name: 'artists' }), label: m.nav_artists(), icon: MicVocal },
    { href: hrefFor({ name: 'playlists' }), label: m.nav_playlists(), icon: ListMusic },
  ];
</script>

<h1>{m.nav_library()}</h1>

<ul class="list">
  {#each sections as section (section.href)}
    <li>
      <a class="row" href={section.href}>
        <section.icon aria-hidden="true" />
        <span class="name">{section.label}</span>
        <ChevronRight aria-hidden="true" />
      </a>
    </li>
  {/each}
</ul>

<style>
  h1 {
    margin: 0 0 var(--space-4);
    font-size: var(--text-xl);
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
  }
</style>
