<script lang="ts">
  import Ellipsis from '@lucide/svelte/icons/ellipsis';
  import GripVertical from '@lucide/svelte/icons/grip-vertical';
  import { m } from '../lib/i18n';
  import { formatDuration } from './format';
  import IconButton from './IconButton.svelte';
  import { DragReorder } from './drag-reorder.svelte';
  import type { PlaylistRow } from './playlist-tracks';

  let {
    rows,
    disabled = false,
    playingKey = null,
    onplay,
    onmore,
    onmove,
  }: {
    rows: readonly PlaylistRow[];
    disabled?: boolean;
    playingKey?: string | null;
    onplay: (position: number) => void;
    onmore: (position: number, trigger: HTMLElement) => void;
    onmove: (from: number, to: number) => void;
  } = $props();

  const uid = $props.id();
  const positionOf = (key: string) => rows.findIndex((row) => row.key === key);

  const reorder = new DragReorder({
    rows: () => rows,
    first: 0,
    disabled: () => disabled,
    onmove: (from, to) => {
      if (from !== to) onmove(from, to);
    },
  });
</script>

<ol class="tracks">
  {#each reorder.shown as row, position (row.key)}
    <li class={{ dragging: reorder.isDragging(row.key) }} style:transform={reorder.offset(row.key)}>
      <button
        type="button"
        class={['play', { playing: row.key === playingKey }]}
        aria-current={row.key === playingKey ? 'true' : undefined}
        disabled={disabled || !row.available}
        onclick={() => onplay(positionOf(row.key))}
      >
        <span class="text">
          <span class="title" id="{uid}-title-{position}">{row.title}</span>
          <span class="artist">{row.artist}</span>
        </span>
        <span class="duration">{formatDuration(row.duration)}</span>
      </button>
      <IconButton
        label={m.more_actions()}
        describedby="{uid}-title-{position}"
        {disabled}
        onclick={(event) => onmore(positionOf(row.key), event.currentTarget)}
      >
        <Ellipsis />
      </IconButton>
      <span
        class="handle"
        aria-hidden="true"
        title={m.queue_reorder()}
        data-no-sheet-drag
        onpointerdown={(event) => reorder.start(event, row.key)}
      >
        <GripVertical />
      </span>
    </li>
  {/each}
</ol>

<style>
  .tracks {
    margin: 0;
    padding: 0;
    list-style: none;
    /* Dragging moves rows in the DOM, and scroll anchoring would scroll after a moved row. */
    overflow-anchor: none;
  }
  li {
    position: relative;
    display: flex;
    align-items: center;
    gap: var(--space-1);
    border-radius: var(--radius-s);
    content-visibility: auto;
    contain-intrinsic-size: auto none auto 56px;
  }
  /* content-visibility clips outside paint, so draw the focus ring inside the row */
  li :global(:focus-visible) {
    outline-offset: -2px;
  }
  li.dragging {
    z-index: 1;
    content-visibility: visible;
    background: var(--color-surface-2);
    box-shadow: 0 8px 24px rgb(0 0 0 / 0.4);
  }
  .play {
    display: grid;
    grid-template-columns: 1fr auto;
    align-items: center;
    gap: var(--space-3);
    flex: 1;
    min-width: 0;
    min-height: 56px;
    padding: var(--space-2);
    border: none;
    border-radius: var(--radius-s);
    background: transparent;
    color: inherit;
    text-align: start;
    cursor: pointer;
  }
  .play:active:not(:disabled) {
    background: var(--color-surface-2);
  }
  .play:disabled {
    opacity: 0.5;
    cursor: default;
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
  .artist,
  .duration {
    color: var(--color-text-muted);
  }
  .artist {
    font-size: var(--text-s);
  }
  .duration {
    font-variant-numeric: tabular-nums;
  }
  .playing .title {
    color: var(--color-accent);
    font-weight: 600;
  }
  .handle {
    display: grid;
    place-items: center;
    width: var(--touch);
    height: var(--touch);
    color: var(--color-text-muted);
    cursor: grab;
    /* The handle owns vertical pans; the rest of the list scrolls normally. */
    touch-action: none;
    user-select: none;
    -webkit-user-select: none;
    -webkit-touch-callout: none;
  }
  .dragging .handle {
    cursor: grabbing;
  }
</style>
