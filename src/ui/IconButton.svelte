<script lang="ts">
  import type { Snippet } from 'svelte';

  let {
    label,
    onclick,
    disabled = false,
    size = 'm',
    variant = 'plain',
    pressed,
    describedby,
    children,
  }: {
    label: string;
    onclick?: (event: MouseEvent & { currentTarget: HTMLButtonElement }) => void;
    disabled?: boolean;
    size?: 'm' | 'l' | 'xl';
    variant?: 'plain' | 'filled';
    pressed?: boolean;
    describedby?: string;
    children: Snippet;
  } = $props();
</script>

<button
  type="button"
  class="icon-button {size} {variant}"
  aria-label={label}
  title={label}
  aria-pressed={pressed}
  aria-describedby={describedby}
  {disabled}
  {onclick}
>
  {@render children()}
</button>

<style>
  .icon-button {
    display: inline-grid;
    place-items: center;
    width: var(--touch);
    height: var(--touch);
    padding: 0;
    border: none;
    border-radius: 999px;
    background: transparent;
    cursor: pointer;
    transition:
      transform 120ms var(--ease),
      background 120ms var(--ease);
  }
  .icon-button:active:not(:disabled) {
    transform: scale(0.92);
  }
  .icon-button:disabled {
    opacity: 0.4;
    cursor: default;
  }
  @media (hover: hover) {
    .icon-button:hover:not(:disabled) {
      background: rgb(255 255 255 / 0.08);
    }
    .filled:hover:not(:disabled) {
      background: var(--color-text);
      filter: brightness(0.9);
    }
  }
  .l {
    width: 56px;
    height: 56px;
  }
  .xl {
    width: 72px;
    height: 72px;
  }
  .filled {
    background: var(--color-text);
    color: var(--color-bg);
  }
  .icon-button[aria-pressed='true'] {
    color: var(--color-accent);
  }
  .icon-button :global(svg) {
    width: 24px;
    height: 24px;
  }
  .l :global(svg) {
    width: 28px;
    height: 28px;
  }
  .xl :global(svg) {
    width: 36px;
    height: 36px;
  }
</style>
