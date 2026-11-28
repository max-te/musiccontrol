<script lang="ts">
  import { toasts } from './toasts.svelte';
</script>

<div class="toasts" role="status" aria-live="polite">
  {#each toasts.items as toast (toast.id)}
    <button type="button" class="toast {toast.kind}" onclick={() => toasts.dismiss(toast.id)}>
      {toast.message}
    </button>
  {/each}
</div>

<style>
  .toasts {
    position: fixed;
    inset-inline: var(--space-4);
    top: calc(var(--safe-top) + var(--space-3));
    z-index: 100;
    display: grid;
    gap: var(--space-2);
    justify-items: center;
    pointer-events: none;
  }
  .toast {
    min-height: var(--touch);
    padding: var(--space-3) var(--space-5);
    border: none;
    border-radius: var(--radius-m);
    background: var(--color-surface-2);
    box-shadow: 0 8px 24px rgb(0 0 0 / 0.4);
    pointer-events: auto;
  }
  .toast.error {
    background: var(--color-danger-strong);
    color: #fff;
  }
</style>
