<script lang="ts">
  import { Dices } from '@lucide/svelte';
  import { m } from '../lib/i18n';

  let { disabled = false, onparty }: { disabled?: boolean; onparty: () => void } = $props();
</script>

<div class="idle-bar">
  <span class="text">{m.nothing_playing()}</span>
  <button type="button" class="button primary" {disabled} onclick={onparty}>
    <Dices size={20} aria-hidden="true" />
    {m.party_start()}
  </button>
</div>

<style>
  .idle-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
    margin: 0 var(--space-2);
    padding: var(--space-2) var(--space-2) var(--space-2) var(--space-4);
    border-radius: var(--radius-m);
    background: var(--color-surface-2);
    box-shadow: 0 -4px 24px rgb(0 0 0 / 0.35);
  }
  .text {
    overflow: hidden;
    color: var(--color-text-muted);
    text-overflow: ellipsis;
    white-space: nowrap;
  }
</style>
