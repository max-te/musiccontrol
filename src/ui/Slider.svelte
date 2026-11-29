<script lang="ts">
  let {
    value,
    max,
    label,
    disabled = false,
    oncommit,
    onpreview,
  }: {
    value: number;
    max: number;
    label: string;
    disabled?: boolean;
    oncommit: (value: number) => void;
    onpreview?: (value: number | null) => void;
  } = $props();

  let dragging = $state<number | null>(null);
  const shown = $derived(dragging ?? value);
  const fill = $derived(max > 0 ? (Math.min(shown, max) / max) * 100 : 0);
</script>

<input
  type="range"
  min="0"
  max={max > 0 ? max : 1}
  step="1"
  value={shown}
  aria-label={label}
  {disabled}
  style:--fill="{fill}%"
  oninput={(event) => {
    dragging = Number(event.currentTarget.value);
    onpreview?.(dragging);
  }}
  onchange={(event) => {
    const committed = Number(event.currentTarget.value);
    dragging = null;
    onpreview?.(null);
    oncommit(committed);
  }}
/>

<style>
  input {
    width: 100%;
    height: var(--touch);
    margin: 0;
    background: transparent;
    appearance: none;
    touch-action: none;
  }
  input::-webkit-slider-runnable-track {
    height: 4px;
    border-radius: 2px;
    background: linear-gradient(
      to right,
      var(--color-text) var(--fill),
      rgb(255 255 255 / 0.2) var(--fill)
    );
  }
  input::-webkit-slider-thumb {
    width: 16px;
    height: 16px;
    margin-top: -6px;
    border-radius: 50%;
    background: var(--color-text);
    appearance: none;
  }
  input::-moz-range-track {
    height: 4px;
    border-radius: 2px;
    background: rgb(255 255 255 / 0.2);
  }
  input::-moz-range-progress {
    height: 4px;
    border-radius: 2px;
    background: var(--color-text);
  }
  input::-moz-range-thumb {
    width: 16px;
    height: 16px;
    border: none;
    border-radius: 50%;
    background: var(--color-text);
  }
  input:disabled {
    opacity: 0.4;
  }
</style>
