<script lang="ts">
  import Cover from './Cover.svelte';

  let {
    title,
    subtitle,
    coverSrc,
    placeholder,
    round = false,
    href,
    onclick,
    playing = false,
    disabled = false,
  }: {
    title: string;
    subtitle?: string;
    coverSrc?: string;
    placeholder: { initials: string; hue: number };
    /** Circular image, for artists. */
    round?: boolean;
    href?: string;
    onclick?: () => void;
    playing?: boolean;
    disabled?: boolean;
  } = $props();
</script>

{#snippet content()}
  <Cover src={coverSrc} {placeholder} size="thumb" />
  <span class="text">
    <span class="title">{title}</span>
    {#if subtitle}<span class="subtitle">{subtitle}</span>{/if}
  </span>
{/snippet}

{#if href}
  <a class="row" class:round {href}>{@render content()}</a>
{:else}
  <button
    type="button"
    class="row"
    class:round
    class:playing
    aria-current={playing ? 'true' : undefined}
    {disabled}
    {onclick}
  >
    {@render content()}
  </button>
{/if}

<style>
  .row {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    width: 100%;
    min-height: 64px;
    padding: var(--space-2);
    border: none;
    border-radius: var(--radius-s);
    background: transparent;
    color: inherit;
    text-align: start;
    text-decoration: none;
    cursor: pointer;
  }
  .row:active:not(:disabled) {
    background: var(--color-surface-2);
  }
  .row:disabled {
    opacity: 0.5;
  }
  .round :global(.cover) {
    border-radius: 50%;
  }
  .text {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }
  .title,
  .subtitle {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .subtitle {
    color: var(--color-text-muted);
    font-size: var(--text-s);
  }
  .playing .title {
    color: var(--color-accent);
    font-weight: 600;
  }
</style>
