<script lang="ts">
  import { Pause, Play } from '@lucide/svelte';
  import { m } from '../lib/i18n';
  import Cover from './Cover.svelte';
  import IconButton from './IconButton.svelte';

  let {
    title,
    artist,
    coverSrc,
    placeholder,
    playing,
    disabled = false,
    ontoggle,
    onopen,
  }: {
    title: string;
    artist: string;
    coverSrc?: string;
    placeholder: { initials: string; hue: number };
    playing: boolean;
    disabled?: boolean;
    ontoggle: () => void;
    onopen: () => void;
  } = $props();

  const SWIPE_UP_PX = 40;
  let startY: number | null = null;
</script>

<section
  class="mini"
  aria-label={m.now_playing()}
  onpointerdown={(event) => {
    startY = event.clientY;
    event.currentTarget.setPointerCapture?.(event.pointerId);
  }}
  onpointercancel={() => (startY = null)}
  onpointerup={(event) => {
    if (startY !== null && startY - event.clientY > SWIPE_UP_PX) onopen();
    startY = null;
  }}
>
  <button type="button" class="open" onclick={onopen}>
    <Cover src={coverSrc} {placeholder} size="thumb" />
    <span class="text">
      <span class="title">{title}</span>
      <span class="artist">{artist}</span>
    </span>
  </button>
  <IconButton label={playing ? m.player_pause() : m.player_play()} {disabled} onclick={ontoggle}>
    {#if playing}<Pause />{:else}<Play />{/if}
  </IconButton>
</section>

<style>
  .mini {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    height: var(--miniplayer-height);
    touch-action: pan-x;
    margin: 0 var(--space-2);
    padding: var(--space-2);
    border-radius: var(--radius-m);
    background: var(--color-surface-2);
    box-shadow: 0 -4px 24px rgb(0 0 0 / 0.35);
  }
  .open {
    display: flex;
    flex: 1;
    align-items: center;
    gap: var(--space-3);
    min-width: 0;
    height: 100%;
    padding: 0;
    border: none;
    background: transparent;
    text-align: start;
    cursor: pointer;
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
