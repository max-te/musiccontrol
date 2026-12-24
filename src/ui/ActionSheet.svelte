<script lang="ts">
  import { MediaQuery } from 'svelte/reactivity';
  import { m } from '../lib/i18n';
  import type { SheetAction } from './action-sheet';
  import { WIDE_QUERY } from './layout';

  let {
    open,
    title,
    actions,
    onclose,
    trigger = null,
  }: {
    open: boolean;
    title: string;
    actions: readonly SheetAction[];
    onclose: () => void;
    trigger?: HTMLElement | null;
  } = $props();

  const VIEWPORT_MARGIN = 8;
  const wide = new MediaQuery(WIDE_QUERY);
  const supportsPopover =
    typeof HTMLElement !== 'undefined' &&
    Object.hasOwn(HTMLElement.prototype, 'popover') &&
    typeof HTMLElement.prototype.showPopover === 'function';
  const supportsAnchor = typeof CSS !== 'undefined' && CSS.supports('position-area: block-end');
  const uid = $props.id();
  const anchorName = `--action-sheet-${uid}`;

  let dialog: HTMLDialogElement | undefined = $state();
  let backdrop: HTMLDivElement | undefined = $state();
  let closeRequested = false;
  let suppressClose = false;
  let suppressToggle = false;

  const asPopover = $derived(wide.current && supportsPopover);

  $effect(() => {
    if (open) closeRequested = false;
  });

  $effect(() => {
    if (!dialog) return;
    const sheet = dialog;
    if (!open) {
      closeSheet(sheet);
      hidePopover(backdrop);
      return;
    }
    const target = trigger ?? focusedElement();
    if (asPopover) {
      if (sheet.open && !isPopoverOpen(sheet)) {
        suppressClose = true;
        sheet.close();
      }
      if (backdrop && !isPopoverOpen(backdrop)) backdrop.showPopover();
      setAnchor(sheet, target);
      if (!isPopoverOpen(sheet)) sheet.showPopover();
      const reposition = () => placePopover(sheet, target);
      if (!supportsAnchor) {
        reposition();
        window.addEventListener('resize', reposition);
      }
      return () => {
        if (!supportsAnchor) window.removeEventListener('resize', reposition);
        releaseAnchor(sheet, target);
      };
    }
    if (isPopoverOpen(sheet)) {
      suppressToggle = true;
      sheet.hidePopover();
    }
    if (!sheet.open) sheet.showModal();
  });

  $effect(() => {
    const sheet = dialog;
    if (!sheet || !open || !asPopover) return;
    const previous = focusedElement();
    sheet.focus({ preventScroll: true });
    return () => {
      const active = document.activeElement;
      if (!active || active === document.body || sheet.contains(active)) {
        previous?.focus({ preventScroll: true });
      }
    };
  });

  /** Runs the chosen action's `onselect` before `onclose`, so it can still read the menu target. */
  function choose(action: SheetAction) {
    try {
      action.onselect();
    } finally {
      onclose();
    }
  }

  function requestClose() {
    if (!open || closeRequested) return;
    closeRequested = true;
    onclose();
  }

  function onkeydown(event: KeyboardEvent) {
    // The Now Playing sheet closes on Escape via a window listener; only this dialog should close.
    if (event.key !== 'Escape') return;
    event.stopPropagation();
    if (asPopover) {
      event.preventDefault();
      requestClose();
    }
  }

  $effect(() => {
    if (!open || !asPopover) return;
    const onEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      requestClose();
    };
    window.addEventListener('keydown', onEscape, true);
    return () => window.removeEventListener('keydown', onEscape, true);
  });

  function focusedElement() {
    return document.activeElement instanceof HTMLElement ? document.activeElement : null;
  }

  function isPopoverOpen(element: HTMLElement) {
    return supportsPopover && element.matches(':popover-open');
  }

  function hidePopover(element: HTMLElement | undefined) {
    if (element && isPopoverOpen(element)) element.hidePopover();
  }

  function setAnchor(sheet: HTMLDialogElement, target: HTMLElement | null) {
    if (!target || !supportsAnchor) return;
    target.style.setProperty('anchor-name', anchorName);
    sheet.style.setProperty('position-anchor', anchorName);
  }

  function releaseAnchor(sheet: HTMLDialogElement, target: HTMLElement | null) {
    if (target?.style.getPropertyValue('anchor-name') === anchorName) {
      target.style.removeProperty('anchor-name');
    }
    if (sheet.style.getPropertyValue('position-anchor') === anchorName) {
      sheet.style.removeProperty('position-anchor');
    }
  }

  function placePopover(sheet: HTMLDialogElement, target: HTMLElement | null) {
    const { width, height } = sheet.getBoundingClientRect();
    const viewportWidth = window.innerWidth;
    const viewportHeight = window.innerHeight;
    if (!target) {
      sheet.style.left = `${Math.max(VIEWPORT_MARGIN, (viewportWidth - width) / 2)}px`;
      sheet.style.top = `${Math.max(VIEWPORT_MARGIN, (viewportHeight - height) / 2)}px`;
      return;
    }
    const anchor = target.getBoundingClientRect();
    let top = anchor.bottom + VIEWPORT_MARGIN;
    if (top + height > viewportHeight - VIEWPORT_MARGIN) {
      top = anchor.top - height - VIEWPORT_MARGIN;
    }
    top = Math.min(
      Math.max(top, VIEWPORT_MARGIN),
      Math.max(VIEWPORT_MARGIN, viewportHeight - height - VIEWPORT_MARGIN),
    );
    let left = anchor.right - width;
    if (left < VIEWPORT_MARGIN) left = anchor.left;
    left = Math.min(
      Math.max(left, VIEWPORT_MARGIN),
      Math.max(VIEWPORT_MARGIN, viewportWidth - width - VIEWPORT_MARGIN),
    );
    sheet.style.left = `${left}px`;
    sheet.style.top = `${top}px`;
  }

  function closeSheet(sheet: HTMLDialogElement) {
    if (isPopoverOpen(sheet)) sheet.hidePopover();
    else if (sheet.open) sheet.close();
  }

  function ontoggle(event: ToggleEvent) {
    if (event.newState !== 'closed') return;
    if (suppressToggle) {
      suppressToggle = false;
      return;
    }
    requestClose();
  }

  function handleDialogClose() {
    if (suppressClose) {
      suppressClose = false;
      return;
    }
    if (open) requestClose();
  }
</script>

{#if asPopover}
  <div
    bind:this={backdrop}
    class="popover-backdrop"
    popover="manual"
    data-no-sheet-drag
    aria-hidden="true"
    onclick={requestClose}
  ></div>
{/if}

<dialog
  bind:this={dialog}
  class={['action-sheet', { popover: asPopover }]}
  popover={asPopover ? 'manual' : undefined}
  tabindex="-1"
  data-no-sheet-drag
  aria-label={title}
  {onkeydown}
  {ontoggle}
  oncancel={(event) => {
    event.preventDefault();
    requestClose();
  }}
  onclose={handleDialogClose}
  onclick={(event) => {
    // A click on the backdrop targets the dialog itself.
    if (event.target === dialog) requestClose();
  }}
>
  <div class="content">
    <p class="title">{title}</p>
    <ul>
      {#each actions as action, i (action.label)}
        {#if action.group && action.group !== actions[i - 1]?.group}
          <li class="group"><h2>{action.group}</h2></li>
        {/if}
        <li class={{ divider: action.divider }}>
          <button type="button" disabled={action.disabled} onclick={() => choose(action)}>
            {action.label}
          </button>
        </li>
      {/each}
    </ul>
    <button type="button" class="cancel" onclick={requestClose}>{m.cancel()}</button>
  </div>
</dialog>

<style>
  .action-sheet {
    width: min(100%, 520px);
    max-width: 100%;
    margin: auto auto 0;
    padding: 0;
    border: none;
    border-radius: var(--radius-m) var(--radius-m) 0 0;
    background: var(--color-surface-2);
    color: var(--color-text);
  }
  .action-sheet.popover {
    position: fixed;
    inset: auto;
    width: min(320px, calc(100vw - 2 * var(--space-4)));
    max-width: calc(100vw - 2 * var(--space-4));
    max-height: calc(100dvh - 2 * var(--space-4));
    margin: 0;
    overflow-y: auto;
    overscroll-behavior: contain;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-m);
    box-shadow: 0 12px 32px rgb(0 0 0 / 0.45);
  }
  @supports (position-area: block-end) {
    .action-sheet.popover {
      margin: var(--space-1);
      position-area: block-end span-inline-end;
      position-try-fallbacks:
        flip-block,
        flip-inline,
        flip-block flip-inline;
    }
  }
  .action-sheet:modal {
    overscroll-behavior: contain;
  }
  .action-sheet::backdrop {
    overflow: hidden;
    overscroll-behavior: contain;
    background: rgb(0 0 0 / 0.5);
  }
  .action-sheet.popover::backdrop {
    background: transparent;
  }
  .popover-backdrop {
    position: fixed;
    inset: 0;
    width: auto;
    height: auto;
    max-width: none;
    max-height: none;
    margin: 0;
    padding: 0;
    border: none;
    overflow: hidden;
    background: rgb(0 0 0 / 0.5);
    overscroll-behavior: contain;
  }
  .content {
    padding: var(--space-3) var(--space-3) calc(var(--space-3) + var(--safe-bottom));
  }
  .title {
    margin: 0 0 var(--space-2);
    overflow: hidden;
    color: var(--color-text-muted);
    font-size: var(--text-s);
    text-align: center;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .divider {
    margin-top: var(--space-1);
    padding-top: var(--space-1);
    border-top: 1px solid var(--color-border);
  }
  .group h2 {
    margin: var(--space-2) 0 0;
    padding: var(--space-1) var(--space-2);
    color: var(--color-text-muted);
    font-size: var(--text-s);
    font-weight: 600;
  }
  button {
    width: 100%;
    min-height: 56px;
    border: none;
    border-radius: var(--radius-s);
    background: transparent;
    color: inherit;
    font-size: var(--text-m);
    cursor: pointer;
  }
  @media (hover: hover) {
    button:hover:not(:disabled) {
      background: rgb(255 255 255 / 0.04);
    }
  }
  button:active:not(:disabled) {
    background: var(--color-surface);
  }
  button:disabled {
    opacity: 0.4;
  }
  .cancel {
    margin-top: var(--space-2);
    background: var(--color-surface);
    font-weight: 600;
  }
</style>
