<script lang="ts">
  import type { Snippet } from 'svelte';

  let {
    open,
    label,
    onclose,
    children,
  }: { open: boolean; label: string; onclose: () => void; children: Snippet } = $props();

  const CLOSE_THRESHOLD_PX = 120;
  /** Drags starting on these stay with the control (sliders, buttons, fields, drag handles). */
  const CONTROLS = 'button, a, input, select, textarea, [role="slider"], [data-no-sheet-drag]';
  let dialog: HTMLElement | undefined = $state();
  let startY = $state<number | null>(null);
  let dragY = $state(0);

  /* Touch browsers claim a vertical pan on scrollable content and cancel our pointer.
     Cancelling the first downward touchmove (from the top) keeps the drag ours; an upward
     one is left alone so tall content (e.g. near-square screens) still scrolls.
     Must be non-passive, which Svelte's ontouchmove attribute is not. */
  $effect(() => {
    const sheet = dialog;
    if (!sheet) return;
    const ontouchmove = (event: TouchEvent) => {
      const touch = event.touches[0];
      if (startY !== null && touch && event.cancelable && touch.clientY > startY) {
        event.preventDefault();
      }
    };
    sheet.addEventListener('touchmove', ontouchmove, { passive: false });
    return () => sheet.removeEventListener('touchmove', ontouchmove);
  });

  /* Portal to document.body so sheets inside isolated route containers (e.g. TagDetailsSheet)
     stack above the fixed player bar, sidebar, and queue panel. */
  $effect(() => {
    const sheet = dialog;
    if (!sheet || sheet.parentNode === document.body) return;
    document.body.appendChild(sheet);
    return () => sheet.remove();
  });

  $effect(() => {
    if (!open) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    dialog?.focus({ preventScroll: true });
    return () => {
      if (previous?.isConnected) previous.focus({ preventScroll: true });
    };
  });

  function onpointerdown(event: PointerEvent) {
    if (event.button > 0 || (dialog?.scrollTop ?? 0) > 0) return;
    if (event.target instanceof Element && event.target.closest(CONTROLS)) return;
    startY = event.clientY;
    dialog?.setPointerCapture?.(event.pointerId);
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
  bind:this={dialog}
  class={['sheet', { open, dragging: startY !== null }]}
  role="dialog"
  tabindex="-1"
  aria-modal="true"
  aria-label={label}
  aria-hidden={!open}
  inert={!open}
  style:transform={open ? `translateY(${dragY}px)` : 'translateY(100%)'}
  {onpointerdown}
  {onpointermove}
  {onpointerup}
  onpointercancel={onpointerup}
>
  <div class="grabber" role="presentation">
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
    /* Chrome may size this box to the viewport with the URL bar shown.
       translateY(100%) alone would then leave the top edge on screen. */
    visibility: hidden;
    /* The delay keeps the sheet visible while it slides down. */
    transition:
      transform 280ms var(--ease),
      visibility 0s 280ms;
  }
  .sheet.open {
    visibility: visible;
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
