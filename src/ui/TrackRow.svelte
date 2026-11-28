<script lang="ts">
  import { formatDuration } from './format';

  let {
    number,
    title,
    artist,
    duration,
    playing = false,
    disabled = false,
    onplay,
  }: {
    number: number;
    title: string;
    artist?: string;
    duration: number;
    playing?: boolean;
    disabled?: boolean;
    onplay: () => void;
  } = $props();
</script>

<button
  type="button"
  class="row"
  class:playing
  aria-current={playing ? 'true' : undefined}
  {disabled}
  onclick={onplay}
>
  <span class="number">{number}</span>
  <span class="text">
    <span class="title">{title}</span>
    {#if artist}<span class="artist">{artist}</span>{/if}
  </span>
  <span class="duration">{formatDuration(duration)}</span>
</button>

<style>
  .row {
    display: grid;
    grid-template-columns: 2rem 1fr auto;
    align-items: center;
    gap: var(--space-3);
    width: 100%;
    min-height: 56px;
    padding: var(--space-2) var(--space-2);
    border: none;
    border-radius: var(--radius-s);
    background: transparent;
    text-align: start;
    cursor: pointer;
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
