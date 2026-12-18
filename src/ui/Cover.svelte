<script lang="ts">
  let {
    src,
    placeholder,
    alt = '',
    size = 'tile',
  }: {
    src?: string;
    placeholder: { initials: string; hue: number };
    alt?: string;
    size?: 'thumb' | 'tile' | 'hero';
  } = $props();

  let failed = $state(false);
  let loaded = $state(false);
  $effect.pre(() => {
    void src;
    failed = false;
    loaded = false;
  });
</script>

<div class="cover {size}" style:--hue={placeholder.hue}>
  {#if src && !failed}
    <!-- draggable="false" and -webkit-user-drag: none stop native image drag from hijacking sheet drag gestures (and crashing WebKit); keep both. -->
    <img
      {src}
      {alt}
      loading={size === 'hero' ? 'eager' : 'lazy'}
      decoding="async"
      draggable="false"
      class:loaded
      onload={() => (loaded = true)}
      onerror={() => (failed = true)}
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
