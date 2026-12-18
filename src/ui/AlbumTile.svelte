<script lang="ts">
  import Cover from './Cover.svelte';

  let {
    href,
    title,
    artist,
    coverSrc,
    placeholder,
  }: {
    href: string;
    title: string;
    artist: string;
    coverSrc?: string;
    placeholder: { initials: string; hue: number };
  } = $props();
</script>

<a class="tile" {href}>
  <Cover src={coverSrc} {placeholder} />
  <span class="title">{title}</span>
  <span class="artist">{artist}</span>
</a>

<style>
  .tile {
    display: flex;
    flex-direction: column;
    gap: 2px;
    color: inherit;
    text-decoration: none;
    transition: transform 120ms var(--ease);
  }
  /* The grid and the shelf clip outside paint, so draw the focus ring inside the box */
  .tile:focus-visible {
    outline: none;
  }
  .tile:focus-visible :global(.cover) {
    outline: 2px solid var(--color-accent);
    outline-offset: -2px;
  }
  /* Brighter, not smaller, because a tile shrinking under the pointer looks jumpy. */
  @media (hover: hover) {
    .tile:hover {
      filter: brightness(1.08);
    }
  }
  .tile:active {
    transform: scale(0.97);
  }
  .title,
  .artist {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .title {
    margin-top: var(--space-1);
    font-weight: 600;
  }
  .artist {
    color: var(--color-text-muted);
    font-size: var(--text-s);
  }
</style>
