<script lang="ts">
  import type { Component } from 'svelte';

  type Tab = {
    href: string;
    label: string;
    icon: Component<{ size?: number | string; 'aria-hidden'?: 'true' | 'false' | boolean }>;
    active: boolean;
  };

  let { tabs }: { tabs: Tab[] } = $props();
</script>

<nav class="tabbar">
  {#each tabs as tab (tab.href)}
    <a
      href={tab.href}
      class={{ active: tab.active }}
      aria-current={tab.active ? 'page' : undefined}
    >
      <tab.icon size={24} aria-hidden="true" />
      <span>{tab.label}</span>
    </a>
  {/each}
</nav>

<style>
  .tabbar {
    /* Above the mini player, which slides in from behind the tab bar. */
    position: relative;
    z-index: 1;
    display: flex;
    height: calc(var(--tabbar-height) + var(--safe-bottom));
    padding: 0 var(--safe-right) var(--safe-bottom) var(--safe-left);
    border-top: 1px solid var(--color-border);
    background: rgb(15 15 18 / 0.85);
    backdrop-filter: blur(20px);
    -webkit-backdrop-filter: blur(20px);
  }
  a {
    position: relative;
    display: flex;
    flex: 1;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 2px;
    color: var(--color-text-muted);
    font-size: 0.6875rem;
    text-decoration: none;
  }
  a.active {
    color: var(--color-accent);
  }
  a.active::after {
    content: '';
    position: absolute;
    bottom: 0;
    inset-inline: 0;
    width: 24px;
    height: 3px;
    margin-inline: auto;
    border-radius: 3px;
    background: currentColor;
  }
</style>
