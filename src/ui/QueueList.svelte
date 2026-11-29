<script lang="ts">
  import { Ellipsis, GripVertical } from '@lucide/svelte';
  import { m } from '../lib/i18n';
  import ActionSheet from './ActionSheet.svelte';
  import type { SheetAction } from './action-sheet';
  import Cover from './Cover.svelte';
  import IconButton from './IconButton.svelte';
  import { dropIndex, moved, type QueueRow } from './queue-list';

  let {
    rows,
    disabled = false,
    onjump,
    onremove,
    onmove,
  }: {
    rows: readonly QueueRow[];
    disabled?: boolean;
    onjump: (index: number) => void;
    onremove: (index: number) => void;
    onmove: (from: number, to: number) => void;
  } = $props();

  type Drag = {
    from: number;
    to: number;
    startY: number;
    dy: number;
    rowHeight: number;
    pointerId: number;
  };
  let drag = $state<Drag | null>(null);
  /** List position whose row menu is open. */
  let menuFor = $state<number | null>(null);

  const shown = $derived(drag ? moved(rows, drag.from, drag.to) : rows);
  const dragged = $derived(drag ? rows[drag.from] : undefined);

  function commitMove(from: number, to: number) {
    const source = rows[from];
    const target = rows[to];
    if (source && target && from !== to) onmove(source.index, target.index);
  }

  function startDrag(event: PointerEvent, position: number) {
    if (disabled || event.button > 0) return;
    const handle = event.currentTarget as HTMLElement;
    const row = handle.closest('li');
    if (!row) return;
    event.preventDefault();
    handle.setPointerCapture?.(event.pointerId);
    drag = {
      from: position,
      to: position,
      startY: event.clientY,
      dy: 0,
      rowHeight: row.getBoundingClientRect().height,
      pointerId: event.pointerId,
    };
  }

  function moveDrag(event: PointerEvent) {
    if (!drag || event.pointerId !== drag.pointerId) return;
    const dy = event.clientY - drag.startY;
    drag = { ...drag, dy, to: dropIndex(drag.from, dy, drag.rowHeight, 1, rows.length - 1) };
  }

  function endDrag(event: PointerEvent) {
    if (!drag || event.pointerId !== drag.pointerId) return;
    const { from, to } = drag;
    drag = null;
    commitMove(from, to);
  }

  const menuActions = $derived.by((): SheetAction[] => {
    const position = menuFor;
    if (position === null) return [];
    const actions: SheetAction[] = [];
    if (position > 1) {
      actions.push({
        label: m.queue_move_up(),
        onselect: () => commitMove(position, position - 1),
      });
    }
    if (position < rows.length - 1) {
      actions.push({
        label: m.queue_move_down(),
        onselect: () => commitMove(position, position + 1),
      });
    }
    actions.push({
      label: m.queue_remove(),
      onselect: () => {
        const row = rows[position];
        if (row) onremove(row.index);
      },
    });
    return actions;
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
  {#each shown as row, position (row.key)}
    {@const isDragged = row === dragged}
    <li
      class:current={position === 0}
      class:dragging={isDragged}
      style:transform={isDragged && drag
        ? `translateY(${drag.dy - (drag.to - drag.from) * drag.rowHeight}px)`
        : undefined}
    >
      {#if position === 0}
        <div class="jump" aria-current="true">{@render content(row)}</div>
      {:else}
        <button type="button" class="jump" {disabled} onclick={() => onjump(row.index)}>
          {@render content(row)}
        </button>
        <IconButton label={m.more_actions()} {disabled} onclick={() => (menuFor = position)}>
          <Ellipsis />
        </IconButton>
        <span
          class="handle"
          aria-hidden="true"
          title={m.queue_reorder()}
          data-no-sheet-drag
          onpointerdown={(event) => startDrag(event, position)}
          onpointermove={moveDrag}
          onpointerup={endDrag}
          onpointercancel={() => (drag = null)}
        >
          <GripVertical />
        </span>
      {/if}
    </li>
  {/each}
</ol>

<ActionSheet
  open={menuFor !== null}
  title={menuFor !== null ? (rows[menuFor]?.title ?? '') : ''}
  actions={menuActions}
  onclose={() => (menuFor = null)}
/>

<style>
  .queue {
    margin: 0;
    padding: 0;
    list-style: none;
  }
  li {
    position: relative;
    display: flex;
    align-items: center;
    gap: var(--space-1);
    border-radius: var(--radius-s);
  }
  li.dragging {
    z-index: 1;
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
  }
  .dragging .handle {
    cursor: grabbing;
  }
</style>
