<script lang="ts">
  import { m } from '../lib/i18n';

  let {
    open,
    title,
    initial,
    error,
    onsubmit,
    oncancel,
  }: {
    open: boolean;
    title: string;
    initial: string;
    error: string | null;
    onsubmit: (raw: string) => void;
    oncancel: () => void;
  } = $props();

  const uid = $props.id();
  let dialog: HTMLDialogElement | undefined = $state();
  let value = $state('');

  $effect(() => {
    if (!dialog) return;
    if (open && !dialog.open) {
      value = initial;
      dialog.showModal();
    } else if (!open && dialog.open) dialog.close();
  });

  function onkeydown(event: KeyboardEvent) {
    // The Now Playing sheet closes on Escape via a window listener; only this dialog should close.
    if (event.key === 'Escape') event.stopPropagation();
  }
</script>

<dialog
  bind:this={dialog}
  class="name-dialog"
  data-no-sheet-drag
  aria-labelledby="{uid}-title"
  {onkeydown}
  oncancel={(event) => {
    event.preventDefault();
    oncancel();
  }}
  onclose={() => {
    if (open) oncancel();
  }}
>
  <form
    onsubmit={(event) => {
      event.preventDefault();
      onsubmit(value);
    }}
  >
    <h1 id="{uid}-title">{title}</h1>
    <label for="{uid}-name">{m.playlist_name_label()}</label>
    <!-- svelte-ignore a11y_autofocus -->
    <input
      id="{uid}-name"
      type="text"
      autofocus
      autocomplete="off"
      enterkeyhint="done"
      bind:value
      aria-invalid={error ? 'true' : undefined}
      aria-describedby={error ? `${uid}-error` : undefined}
    />
    {#if error}<p class="error" id="{uid}-error">{error}</p>{/if}
    <div class="buttons">
      <button type="button" onclick={oncancel}>{m.cancel()}</button>
      <button type="submit" class="primary">{m.save()}</button>
    </div>
  </form>
</dialog>

<style>
  .name-dialog {
    width: min(calc(100% - 2 * var(--space-3)), 420px);
    margin: auto;
    padding: var(--space-4);
    border: none;
    border-radius: var(--radius-m);
    background: var(--color-surface-2);
    color: var(--color-text);
  }
  .name-dialog:modal {
    overscroll-behavior: contain;
  }
  .name-dialog::backdrop {
    overflow: hidden;
    overscroll-behavior: contain;
    background: rgb(0 0 0 / 0.5);
  }
  form {
    display: grid;
    gap: var(--space-2);
  }
  h1 {
    margin: 0;
    font-size: var(--text-l);
  }
  label {
    color: var(--color-text-muted);
    font-size: var(--text-s);
  }
  input {
    min-height: var(--touch);
    padding: 0 var(--space-3);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-s);
    background: var(--color-surface);
    color: inherit;
    /* 16px or more stops iOS Safari zooming into the field. */
    font-size: max(16px, var(--text-m));
  }
  input[aria-invalid='true'] {
    border-color: var(--color-danger);
  }
  .error {
    margin: 0;
    color: var(--color-danger);
    font-size: var(--text-s);
  }
  .buttons {
    display: flex;
    gap: var(--space-2);
    justify-content: flex-end;
    margin-top: var(--space-2);
  }
  button {
    min-width: 96px;
    min-height: var(--touch);
    padding: 0 var(--space-3);
    border: none;
    border-radius: var(--radius-s);
    background: var(--color-surface);
    color: inherit;
    font-size: var(--text-m);
    cursor: pointer;
  }
  .primary {
    background: var(--color-accent);
    color: var(--color-accent-contrast);
    font-weight: 600;
  }
</style>
