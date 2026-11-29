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
    /** Key of the dragged row: identity, not list position. */
    key: string;
    startY: number;
    dy: number;
    rowHeight: number;
    pointerId: number;
  };
  let drag = $state<Drag | null>(null);
  /** Key of the row whose menu is open. */
  let menuFor = $state<string | null>(null);

  const positionOf = (key: string) => rows.findIndex((row) => row.key === key);
  const dragActive = $derived(drag !== null);
  const dragFrom = $derived(drag ? positionOf(drag.key) : -1);
  const dragTo = $derived(
    drag && dragFrom > 0
      ? dropIndex(dragFrom, drag.dy, drag.rowHeight, 1, rows.length - 1)
      : dragFrom,
  );
  const shown = $derived(drag && dragFrom > 0 ? moved(rows, dragFrom, dragTo) : rows);
  const menuPosition = $derived(menuFor === null ? -1 : positionOf(menuFor));

  // The dragged row vanished or became the playing song, or the list got disabled.
  $effect(() => {
    if (drag && (dragFrom < 1 || disabled)) drag = null;
  });
  $effect(() => {
    if (menuFor !== null && menuPosition < 1) menuFor = null;
  });

  // Window listeners carry the drag even if the handle loses (or never gets) pointer capture.
  $effect(() => {
    if (!dragActive) return;
    window.addEventListener('pointermove', moveDrag);
    window.addEventListener('pointerup', endDrag);
    window.addEventListener('pointercancel', cancelDrag);
    return () => {
      window.removeEventListener('pointermove', moveDrag);
      window.removeEventListener('pointerup', endDrag);
      window.removeEventListener('pointercancel', cancelDrag);
    };
  });

  function commitMove(from: number, to: number) {
    const source = rows[from];
    const target = rows[to];
    if (source && target && from !== to) onmove(source.index, target.index);
  }

  function startDrag(event: PointerEvent, row: QueueRow) {
    if (disabled || event.button > 0) return;
    const handle = event.currentTarget as HTMLElement;
    const item = handle.closest('li');
    if (!item) return;
    event.preventDefault();
    handle.setPointerCapture?.(event.pointerId);
    drag = {
      key: row.key,
      startY: event.clientY,
      dy: 0,
      rowHeight: item.getBoundingClientRect().height,
      pointerId: event.pointerId,
    };
  }

  function moveDrag(event: PointerEvent) {
    if (!drag || event.pointerId !== drag.pointerId) return;
    drag = { ...drag, dy: event.clientY - drag.startY };
  }

  function endDrag(event: PointerEvent) {
    if (!drag || event.pointerId !== drag.pointerId) return;
    const from = dragFrom;
    const to = dragTo;
    drag = null;
    if (from > 0) commitMove(from, to);
  }

  function cancelDrag(event: PointerEvent) {
    if (drag && event.pointerId === drag.pointerId) drag = null;
  }

  /** Runs a menu action against the row's position at selection time (the sheet closes first). */
  function withRow(key: string, action: (position: number) => void) {
    const position = positionOf(key);
    if (position >= 1) action(position);
  }

  const menuActions = $derived.by((): SheetAction[] => {
    const position = menuPosition;
    const key = menuFor;
    if (key === null || position < 1) return [];
    const actions: SheetAction[] = [];
    if (position > 1) {
      actions.push({
        label: m.queue_move_up(),
        onselect: () => withRow(key, (p) => commitMove(p, p - 1)),
      });
    }
    if (position < rows.length - 1) {
      actions.push({
        label: m.queue_move_down(),
        onselect: () => withRow(key, (p) => commitMove(p, p + 1)),
      });
    }
    actions.push({
      label: m.queue_remove(),
      onselect: () =>
        withRow(key, (p) => {
          const row = rows[p];
          if (row) onremove(row.index);
        }),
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
    {@const isDragged = drag !== null && row.key === drag.key}
    <li
      class:current={position === 0}
      class:dragging={isDragged}
      style:transform={isDragged && drag
        ? `translateY(${drag.dy - (dragTo - dragFrom) * drag.rowHeight}px)`
        : undefined}
    >
      {#if position === 0}
        <div class="jump" aria-current="true">{@render content(row)}</div>
      {:else}
        <button type="button" class="jump" {disabled} onclick={() => onjump(row.index)}>
          {@render content(row)}
        </button>
        <IconButton label={m.more_actions()} {disabled} onclick={() => (menuFor = row.key)}>
          <Ellipsis />
        </IconButton>
        <span
          class="handle"
          aria-hidden="true"
          title={m.queue_reorder()}
          data-no-sheet-drag
          onpointerdown={(event) => startDrag(event, row)}
        >
          <GripVertical />
        </span>
      {/if}
    </li>
  {/each}
</ol>

<ActionSheet
  open={menuFor !== null && menuPosition > 0}
  title={menuPosition > 0 ? (rows[menuPosition]?.title ?? '') : ''}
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
    user-select: none;
    -webkit-user-select: none;
    -webkit-touch-callout: none;
  }
  .dragging .handle {
    cursor: grabbing;
  }
</style>
