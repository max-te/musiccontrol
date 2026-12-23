<script lang="ts">
  import X from '@lucide/svelte/icons/x';
  import { cubicOut } from 'svelte/easing';
  import { fly } from 'svelte/transition';
  import { getServices } from '../app/context';
  import { m } from '../lib/i18n';
  import IconButton from '../ui/IconButton.svelte';
  import { motionMs } from '../ui/motion';
  import ClearQueueButton from './ClearQueueButton.svelte';
  import QueueContent from './QueueContent.svelte';

  /** `docked` means that the panel has its own column. Otherwise it is a drawer over the page. */
  let { docked, onclose }: { docked: boolean; onclose: () => void } = $props();

  const { player } = getServices();

  function onkeydown(event: KeyboardEvent) {
    if (!docked && event.key === 'Escape') onclose();
  }
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<aside
  class={['queue-panel', { docked }]}
  aria-label={m.queue_title()}
  {onkeydown}
  transition:fly={{ x: '100%', duration: motionMs(240), easing: cubicOut }}
>
  <header>
    <h2>{m.queue_title()}</h2>
    <ClearQueueButton />
    <IconButton label={m.close()} onclick={onclose}><X /></IconButton>
  </header>
  <div class="content">
    {#if player.item}
      <QueueContent sectioned />
    {:else}
      <p class="idle">{m.nothing_playing()}</p>
    {/if}
  </div>
</aside>

<style>
  .queue-panel {
    position: fixed;
    top: 0;
    right: 0;
    bottom: var(--player-inset, 0px);
    z-index: 10;
    /* Own transition group, so that the morphing album cover is painted below the panel. */
    view-transition-name: queue-panel;
    display: flex;
    flex-direction: column;
    width: var(--queue-panel-width, 360px);
    padding: var(--safe-top) var(--safe-right) 0 0;
    border-left: 1px solid var(--color-border);
    background: var(--color-surface);
    box-shadow: -8px 0 32px rgb(0 0 0 / 0.5);
  }
  .docked {
    background: none;
    box-shadow: none;
  }
  header {
    display: flex;
    flex: none;
    align-items: center;
    padding: var(--space-3) var(--space-2) var(--space-2) var(--space-4);
  }
  h2 {
    flex: 1;
    margin: 0;
    font-size: var(--text-l);
  }
  .content {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    overscroll-behavior: contain;
    padding: 0 var(--space-2) var(--space-4);
  }
  .idle {
    margin-top: 20vh;
    color: var(--color-text-muted);
    text-align: center;
  }
</style>
