<script lang="ts">
  import type { Snippet } from 'svelte';

  let {
    open,
    label,
    onclose,
    children,
  }: { open: boolean; label: string; onclose: () => void; children: Snippet } = $props();

  const CLOSE_THRESHOLD_PX = 120;
  /** Drags starting on these stay with the control (sliders, buttons, fields). */
  const CONTROLS = 'button, a, input, select, textarea, [role="slider"]';
  let dialog: HTMLElement | undefined = $state();
  let startY = $state<number | null>(null);
  let dragY = $state(0);
  /** Content fits without scrolling, so a vertical touch drag can't mean "scroll". */
  let fits = $state(true);

  $effect(() => {
    if (!open || !dialog || typeof ResizeObserver === 'undefined') return;
    const sheet = dialog;
    const measure = () => (fits = sheet.scrollHeight <= sheet.clientHeight);
    const observer = new ResizeObserver(measure);
    observer.observe(sheet);
    for (const child of sheet.children) observer.observe(child);
    return () => observer.disconnect();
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
  class="sheet"
  class:dragging={startY !== null}
  class:fits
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
    transition: transform 280ms var(--ease);
  }
  .sheet.dragging {
    transition: none;
  }
  /* Without this, touch browsers claim the vertical drag (overscroll) and cancel our pointer.
     When the content scrolls, only the grabber drags so scrolling keeps working. */
  .sheet.fits {
    touch-action: none;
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
