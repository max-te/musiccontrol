<script lang="ts">
  import Ellipsis from '@lucide/svelte/icons/ellipsis';
  import GripVertical from '@lucide/svelte/icons/grip-vertical';
  import { m } from '../lib/i18n';
  import Cover from './Cover.svelte';
  import IconButton from './IconButton.svelte';
  import { DragReorder } from './drag-reorder.svelte';
  import type { QueueRow } from './queue-list';

  let {
    rows,
    disabled = false,
    sectioned = false,
    onjump,
    onmove,
    onmore = () => {},
  }: {
    rows: readonly QueueRow[];
    disabled?: boolean;
    /** Puts a heading before the playing song and one before the songs after it. */
    sectioned?: boolean;
    onjump: (index: number) => void;
    onmove: (from: number, to: number) => void;
    /** Asks to open the menu of an upcoming song. */
    onmore?: (row: QueueRow, trigger: HTMLElement) => void;
  } = $props();

  function commitMove(from: number, to: number) {
    const source = rows[from];
    const target = rows[to];
    if (source && target && from !== to) onmove(source.index, target.index);
  }

  const reorder = new DragReorder({
    rows: () => rows,
    first: 1,
    disabled: () => disabled,
    onmove: commitMove,
  });
</script>

{#snippet content(row: QueueRow)}
  <Cover src={row.coverSrc} placeholder={row.placeholder} size="thumb" />
  <span class="text">
    <span class="title">{row.title}</span>
    <span class="artist">{row.artist}</span>
  </span>
{/snippet}

<ol class="queue">
  {#each reorder.shown as row, position (row.key)}
    {#if sectioned && position <= 1}
      <li class="heading">
        <h3>{position === 0 ? m.now_playing() : m.queue_next_up()}</h3>
      </li>
    {/if}
    <li
      class={{
        current: position === 0,
        dragging: reorder.isDragging(row.key),
      }}
      style:transform={reorder.offset(row.key)}
    >
      {#if position === 0}
        <div class="jump" aria-current="true">
          {@render content(row)}
        </div>
        <IconButton
          label={m.more_actions()}
          {disabled}
          onclick={(event) => onmore(row, event.currentTarget)}
        >
          <Ellipsis />
        </IconButton>
      {:else}
        <button type="button" class="jump" {disabled} onclick={() => onjump(row.index)}>
          {@render content(row)}
        </button>
        <IconButton
          label={m.more_actions()}
          {disabled}
          onclick={(event) => onmore(row, event.currentTarget)}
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
      {/if}
    </li>
  {/each}
</ol>

<style>
  .queue {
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
    contain-intrinsic-size: auto none auto 64px;
  }
  li.heading {
    display: block;
    content-visibility: visible;
  }
  h3 {
    margin: var(--space-3) var(--space-2) var(--space-1);
    color: var(--color-text-muted);
    font-size: var(--text-s);
    font-weight: 400;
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
  .jump {
    display: flex;
    flex: 1;
    align-items: center;
    gap: var(--space-3);
    min-width: 0;
    min-height: 64px;
    padding: var(--space-2);
    border: none;
    border-radius: var(--radius-s);
    background: transparent;
    color: inherit;
    text-align: start;
  }
  button.jump {
    cursor: pointer;
  }
  @media (hover: hover) {
    button.jump:hover:not(:disabled) {
      background: var(--color-surface);
    }
  }
  button.jump:active:not(:disabled) {
    background: var(--color-surface-2);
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
  .current .title {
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
