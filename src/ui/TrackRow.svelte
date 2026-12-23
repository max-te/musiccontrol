<script lang="ts">
  import Ellipsis from '@lucide/svelte/icons/ellipsis';
  import { m } from '../lib/i18n';
  import { formatDuration } from './format';
  import IconButton from './IconButton.svelte';

  let {
    number,
    title,
    artist,
    duration,
    playing = false,
    disabled = false,
    onplay,
    onmore,
  }: {
    number: number;
    title: string;
    artist?: string;
    duration: number;
    playing?: boolean;
    disabled?: boolean;
    onplay: () => void;
    onmore?: (trigger: HTMLElement) => void;
  } = $props();
  const uid = $props.id();
</script>

<div class="track-row">
  <button
    type="button"
    class={['row', { playing }]}
    aria-current={playing ? 'true' : undefined}
    {disabled}
    onclick={onplay}
  >
    <span class="number">{number}</span>
    <span class="text">
      <span class="title" id="{uid}-title">{title}</span>
      {#if artist}<span class="artist">{artist}</span>{/if}
    </span>
    <span class="duration">{formatDuration(duration)}</span>
  </button>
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
  .track-row {
    display: flex;
    align-items: center;
  }
  .row {
    display: grid;
    grid-template-columns: 2rem 1fr auto;
    align-items: center;
    gap: var(--space-3);
    flex: 1;
    min-width: 0;
    min-height: 56px;
    padding: var(--space-2) var(--space-2);
    border: none;
    border-radius: var(--radius-s);
    background: transparent;
    text-align: start;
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
  .number,
  .duration {
    color: var(--color-text-muted);
    font-variant-numeric: tabular-nums;
  }
  .number {
    text-align: end;
  }
  .text {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }
  .title,
  .artist {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .artist {
    color: var(--color-text-muted);
    font-size: var(--text-s);
  }
  .playing .title,
  .playing .number {
    color: var(--color-accent);
    font-weight: 600;
  }
</style>
