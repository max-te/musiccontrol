<script lang="ts">
  import { fade } from 'svelte/transition';
  import { motionMs } from './motion';

  /**
   * Tints the area behind a page with its blurred artwork. It sits behind the caller's content,
   * so the caller must create a stacking context. The backdrop fades out towards its lower edge.
   * `faint` keeps only a trace of the tint, for text that covers the whole area.
   */
  let {
    src,
    hue,
    faint = false,
    class: className = '',
  }: { src?: string; hue: number; faint?: boolean; class?: string } = $props();

  // Stored per src for the same reason as in Cover: an effect would reset it on every new item.
  let failedSrc = $state<string>();
  const failed = $derived(src !== undefined && failedSrc === src);
</script>

<div class={['backdrop', className, { faint }]} style:--hue={hue} aria-hidden="true">
  {#if src && !failed}
    {#key src}
      <img
        {src}
        alt=""
        draggable="false"
        transition:fade={{ duration: motionMs(400) }}
        onerror={() => (failedSrc = src)}
      />
    {/key}
  {/if}
</div>

<style>
  /* Zero specificity, so the caller's class can move and size the backdrop. */
  :where(.backdrop) {
    position: absolute;
    inset: 0;
    z-index: -1;
    overflow: hidden;
    pointer-events: none;
    /* Same colour as the cover placeholder, for albums without artwork. */
    background: hsl(var(--hue) 45% 32%);
    /* Fades the whole layer out, because a scrim leaves a bright last pixel row. */
    mask-image: linear-gradient(to bottom, black 60%, transparent);
    transition: opacity 280ms var(--ease);
  }
  /* Dark enough for muted text even on a white cover. */
  .faint {
    opacity: 0.12;
  }
  img {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
    filter: blur(48px) saturate(1.4);
    /* The blur fades out at the edges, so the image is scaled past them. */
    transform: scale(1.3);
    -webkit-user-drag: none;
  }
  .backdrop::after {
    content: '';
    position: absolute;
    inset: 0;
    /* A caller with text higher up sets a darker scrim, so the text keeps its contrast. */
    background: var(
      --backdrop-scrim,
      linear-gradient(
        to bottom,
        rgb(15 15 18 / 0.4),
        rgb(15 15 18 / 0.75) 40%,
        rgb(15 15 18 / 0.9) 60%,
        rgb(15 15 18 / 0.92)
      )
    );
  }
</style>
