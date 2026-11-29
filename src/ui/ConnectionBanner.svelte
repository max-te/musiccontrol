<script lang="ts">
  import { m } from '../lib/i18n';

  let { status }: { status: 'connecting' | 'connected' | 'reconnecting' | 'offline' } = $props();
  const visible = $derived(status === 'connecting' || status === 'reconnecting');
</script>

{#if visible}
  <div class="banner" role="status">{m.connection_reconnecting()}</div>
{/if}

<style>
  .banner {
    position: fixed;
    inset-inline: 0;
    top: 0;
    z-index: 40;
    padding: calc(var(--safe-top) + var(--space-1)) var(--space-4) var(--space-1);
    background: var(--color-surface-2);
    color: var(--color-text-muted);
    font-size: var(--text-s);
    text-align: center;
  }
</style>
