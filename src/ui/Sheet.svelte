<script lang="ts">
  import type { Snippet } from 'svelte';

  let {
    open,
    label,
    onclose,
    children,
  }: { open: boolean; label: string; onclose: () => void; children: Snippet } = $props();

  const CLOSE_THRESHOLD_PX = 120;
  let startY = $state<number | null>(null);
  let dragY = $state(0);

  function onpointerdown(event: PointerEvent) {
    startY = event.clientY;
    (event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId);
  }

  function onpointermove(event: PointerEvent) {
    if (startY !== null) dragY = Math.max(0, event.clientY - startY);
  }

  function onpointerup() {
    if (startY === null) return;
    const shouldClose = dragY > CLOSE_THRESHOLD_PX;
    startY = null;
    dragY = 0;
    if (shouldClose) onclose();
  }

  function onkeydown(event: KeyboardEvent) {
    if (open && event.key === 'Escape') onclose();
  }
</script>

<svelte:window {onkeydown} />

<div
  class="sheet"
  class:dragging={startY !== null}
  role="dialog"
  aria-modal="true"
  aria-label={label}
  aria-hidden={!open}
  inert={!open}
  style:transform={open ? `translateY(${dragY}px)` : 'translateY(100%)'}
>
  <div
    class="grabber"
    role="presentation"
    {onpointerdown}
    {onpointermove}
    {onpointerup}
    onpointercancel={onpointerup}
  >
    <span></span>
  </div>
  {@render children()}
</div>

<style>
  .sheet {
    position: fixed;
    inset: 0;
    z-index: 50;
    display: flex;
    flex-direction: column;
    padding: var(--safe-top) var(--safe-right) var(--safe-bottom) var(--safe-left);
    overflow-y: auto;
    background: linear-gradient(180deg, var(--color-surface-2), var(--color-bg) 70%);
    transition: transform 280ms var(--ease);
  }
  .sheet.dragging {
    transition: none;
  }
  .grabber {
    display: grid;
    place-items: center;
    height: 32px;
    flex: none;
    touch-action: none;
  }
  .grabber span {
    width: 40px;
    height: 5px;
    border-radius: 3px;
    background: rgb(255 255 255 / 0.3);
  }
</style>
