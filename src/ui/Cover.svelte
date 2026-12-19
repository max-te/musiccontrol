<script lang="ts">
  let {
    src,
    placeholder,
    alt = '',
    size = 'tile',
    id,
  }: {
    src?: string;
    placeholder: { initials: string; hue: number };
    alt?: string;
    size?: 'thumb' | 'tile' | 'hero';
    id?: string;
  } = $props();

  // The load state is stored per src instead of being reset in an effect. A parent that passes
  // src={row.src} re-runs such an effect for every new row object, even when src is unchanged.
  // An unchanged image fires no second load or error event, so a reset would never be undone.
  let loadedSrc = $state<string>();
  let failedSrc = $state<string>();
  const loaded = $derived(src !== undefined && loadedSrc === src);
  const failed = $derived(src !== undefined && failedSrc === src);

  let img = $state<HTMLImageElement>();
  // A cached image is complete before the first paint. Marking it loaded at once skips the fade-in,
  // so a view transition that morphs this cover ends on the image and not on the placeholder.
  $effect(() => {
    if (img?.complete && img.naturalWidth > 0) loadedSrc = src;
  });
</script>

<div class="cover {size}" {id} style:--hue={placeholder.hue}>
  {#if src && !failed}
    <!-- draggable="false" and -webkit-user-drag: none stop native image drag from hijacking sheet drag gestures (and crashing WebKit); keep both. -->
    <img
      bind:this={img}
      {src}
      {alt}
      loading={size === 'hero' ? 'eager' : 'lazy'}
      decoding="async"
      draggable="false"
      class:loaded
      onload={() => (loadedSrc = src)}
      onerror={() => (failedSrc = src)}
    />
  {:else}
    <span class="initials" aria-hidden="true">{placeholder.initials}</span>
  {/if}
</div>

<style>
  .cover {
    position: relative;
    display: grid;
    place-items: center;
    aspect-ratio: 1;
    overflow: hidden;
    border-radius: var(--radius-m);
    background: hsl(var(--hue) 45% 32%);
  }
  /* A faint edge, so dark artwork does not merge into the dark page. */
  .cover::after {
    content: '';
    position: absolute;
    inset: 0;
    border-radius: inherit;
    box-shadow: inset 0 0 0 1px rgb(255 255 255 / 0.08);
    pointer-events: none;
  }
  .tile {
    width: 100%;
  }
  .thumb {
    width: 48px;
    flex: none;
    border-radius: var(--radius-s);
  }
  .hero {
    width: min(78vw, 32dvh, 420px);
    border-radius: var(--radius-l);
    box-shadow: 0 20px 60px rgb(0 0 0 / 0.5);
  }
  img {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: cover;
    /* see draggable="false" above: native image drag hijacks sheet drags and crashes WebKit */
    -webkit-user-drag: none;
    opacity: 0;
    transition: opacity 250ms var(--ease);
  }
  img.loaded {
    opacity: 1;
  }
  .initials {
    color: rgb(255 255 255 / 0.85);
    font-size: 2rem;
    font-weight: 700;
    letter-spacing: 0.02em;
  }
  .thumb .initials {
    font-size: 1rem;
  }
  .hero .initials {
    font-size: 4rem;
  }
</style>
