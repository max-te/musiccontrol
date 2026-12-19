<script lang="ts">
  import { m } from '../lib/i18n';
  import type { SheetAction } from './action-sheet';

  let {
    open,
    title,
    actions,
    onclose,
  }: { open: boolean; title: string; actions: readonly SheetAction[]; onclose: () => void } =
    $props();

  let dialog: HTMLDialogElement | undefined = $state();

  $effect(() => {
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    else if (!open && dialog.open) dialog.close();
  });

  /** Runs the chosen action's `onselect` before `onclose`, so it can still read the menu target. */
  function choose(action: SheetAction) {
    try {
      action.onselect();
    } finally {
      onclose();
    }
  }

  function onkeydown(event: KeyboardEvent) {
    // The Now Playing sheet closes on Escape via a window listener; only this dialog should close.
    if (event.key === 'Escape') event.stopPropagation();
  }
</script>

<dialog
  bind:this={dialog}
  class="action-sheet"
  data-no-sheet-drag
  aria-label={title}
  {onkeydown}
  oncancel={(event) => {
    event.preventDefault();
    onclose();
  }}
  onclose={() => {
    if (open) onclose();
  }}
  onclick={(event) => {
    // A click on the backdrop targets the dialog itself.
    if (event.target === dialog) onclose();
  }}
>
  <div class="content">
    <p class="title">{title}</p>
    <ul>
      {#each actions as action, i (action.label)}
        {#if action.group && action.group !== actions[i - 1]?.group}
          <li class="group"><h2>{action.group}</h2></li>
        {/if}
        <li>
          <button type="button" disabled={action.disabled} onclick={() => choose(action)}>
            {action.label}
          </button>
        </li>
      {/each}
    </ul>
    <button type="button" class="cancel" onclick={onclose}>{m.cancel()}</button>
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
  .action-sheet:modal {
    overscroll-behavior: contain;
  }
  .action-sheet::backdrop {
    overflow: hidden;
    overscroll-behavior: contain;
    background: rgb(0 0 0 / 0.5);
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
