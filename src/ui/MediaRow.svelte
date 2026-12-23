<script lang="ts">
  import Ellipsis from '@lucide/svelte/icons/ellipsis';
  import { m } from '../lib/i18n';
  import Cover from './Cover.svelte';
  import IconButton from './IconButton.svelte';

  let {
    title,
    subtitle,
    coverSrc,
    placeholder,
    round = false,
    href,
    onclick,
    onmore,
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
    onmore?: (trigger: HTMLElement) => void;
    playing?: boolean;
    disabled?: boolean;
  } = $props();
  const uid = $props.id();
</script>

{#snippet content()}
  <Cover src={coverSrc} {placeholder} size="thumb" />
  <span class="text">
    <span class="title" id="{uid}-title">{title}</span>
    {#if subtitle}<span class="subtitle">{subtitle}</span>{/if}
  </span>
{/snippet}

<div class="media-row">
  {#if href}
    <a class={['row', { round }]} {href}>{@render content()}</a>
  {:else}
    <button
      type="button"
      class={['row', { round, playing }]}
      aria-current={playing ? 'true' : undefined}
      {disabled}
      {onclick}
    >
      {@render content()}
    </button>
  {/if}
  {#if onmore}
    <IconButton
      label={m.more_actions()}
      describedby="{uid}-title"
      {disabled}
      onclick={(event) => onmore(event.currentTarget)}
    >
      <Ellipsis />
    </IconButton>
  {/if}
</div>

<style>
  .media-row {
    display: flex;
    align-items: center;
  }
  .row {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    flex: 1;
    min-width: 0;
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
  @media (hover: hover) {
    .row:hover:not(:disabled) {
      background: var(--color-surface);
    }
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
