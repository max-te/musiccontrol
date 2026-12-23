<script lang="ts">
  let { letters, onselect }: { letters: string[]; onselect: (letter: string) => void } = $props();

  let strip: HTMLElement | undefined = $state();
  let active = $state<string | null>(null);

  function letterAt(clientY: number): string | null {
    if (!strip || letters.length === 0) return null;
    const rect = strip.getBoundingClientRect();
    if (rect.height === 0) return null;
    const index = Math.floor(((clientY - rect.top) / rect.height) * letters.length);
    return letters[Math.min(letters.length - 1, Math.max(0, index))] ?? null;
  }

  function pick(clientY: number) {
    const letter = letterAt(clientY);
    if (letter && letter !== active) {
      active = letter;
      onselect(letter);
    }
  }

  function onpointerdown(event: PointerEvent) {
    event.preventDefault();
    strip?.setPointerCapture?.(event.pointerId);
    pick(event.clientY);
  }

  function onpointermove(event: PointerEvent) {
    if (active !== null) pick(event.clientY);
  }

  function release() {
    active = null;
  }
</script>

<!-- Touch accelerator only; the album grid itself stays fully accessible. -->
<div
  class="scrubber"
  bind:this={strip}
  aria-hidden="true"
  {onpointerdown}
  {onpointermove}
  onpointerup={release}
  onpointercancel={release}
  onlostpointercapture={release}
  style:--rows={letters.length}
>
  {#each letters as letter (letter)}
    <span class={{ active: letter === active }}>{letter}</span>
  {/each}
</div>
{#if active}
  <div class="bubble" aria-hidden="true">{active}</div>
{/if}

<style>
  .scrubber {
    position: fixed;
    top: calc(var(--safe-top) + 96px);
    right: calc(var(--safe-right) + var(--queue-inset) + 2px);
    bottom: calc(var(--tabbar-height) + var(--player-height) + var(--safe-bottom) + 16px);
    z-index: 5;
    display: grid;
    grid-template-rows: repeat(var(--rows, 1), 1fr);
    grid-template-columns: 1fr 24px;
    width: 48px;
    container-type: size;
    color: var(--color-accent);
    font-weight: 700;
    text-align: center;
    touch-action: none;
    user-select: none;
    -webkit-user-select: none;
  }
  .scrubber span {
    grid-column: 2;
    display: grid;
    place-items: center;
    min-height: 0;
    font-size: min(0.6875rem, calc(100cqh / var(--rows, 1)));
    line-height: 1;
  }
  span.active {
    transform: scale(1.4);
  }
  .bubble {
    position: fixed;
    top: 40%;
    left: 50%;
    z-index: 6;
    display: grid;
    place-items: center;
    width: 96px;
    height: 96px;
    border-radius: var(--radius-l);
    background: rgb(36 36 44 / 0.9);
    font-size: 3rem;
    font-weight: 700;
    transform: translate(-50%, -50%);
    pointer-events: none;
  }
</style>
