<script lang="ts">
  import { cubicIn, cubicOut } from 'svelte/easing';
  import { fly } from 'svelte/transition';
  import Cover from './Cover.svelte';
  import { motionMs } from './motion';

  let {
    title,
    artist,
    coverSrc,
    placeholder,
    onopen,
  }: {
    title: string;
    artist: string;
    coverSrc?: string;
    placeholder: { initials: string; hue: number };
    onopen: () => void;
  } = $props();

  /** Changes with the track, so a new track crossfades in. */
  const trackKey = $derived(`${title}\n${artist}`);
</script>

<button type="button" class="open" onclick={onopen}>
  {#key trackKey}
    <!-- One after the other, because two crossfading titles blur into each other. -->
    <span
      class="track"
      in:fly={{ y: 6, duration: motionMs(240), delay: motionMs(100), easing: cubicOut }}
      out:fly={{ y: -6, duration: motionMs(140), easing: cubicIn }}
    >
      <Cover src={coverSrc} {placeholder} size="thumb" />
      <span class="text">
        <span class="title">{title}</span>
        <span class="artist">{artist}</span>
      </span>
    </span>
  {/key}
</button>

<style>
  .open {
    /* One grid cell, so the old and the new track overlap while they crossfade. */
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    align-items: center;
    flex: 1;
    min-width: 0;
    height: 100%;
    padding: 0;
    border: none;
    background: transparent;
    text-align: start;
    cursor: pointer;
  }
  .track {
    grid-area: 1 / 1;
    display: flex;
    align-items: center;
    gap: var(--space-3);
    min-width: 0;
  }
  .text {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }
  .title,
  .artist {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .title {
    font-weight: 600;
  }
  .artist {
    color: var(--color-text-muted);
    font-size: var(--text-s);
  }
</style>
