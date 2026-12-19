<script lang="ts">
  import Pause from '@lucide/svelte/icons/pause';
  import Play from '@lucide/svelte/icons/play';
  import { cubicIn, cubicOut } from 'svelte/easing';
  import { fly, scale } from 'svelte/transition';
  import { motionMs } from './motion';
  import { m } from '../lib/i18n';
  import { positionAt, type PositionClock } from '../lib/player/position';
  import Cover from './Cover.svelte';
  import IconButton from './IconButton.svelte';

  let {
    title,
    artist,
    coverSrc,
    placeholder,
    playing,
    clock,
    disabled = false,
    ontoggle,
    onopen,
  }: {
    title: string;
    artist: string;
    coverSrc?: string;
    placeholder: { initials: string; hue: number };
    playing: boolean;
    clock: PositionClock;
    disabled?: boolean;
    ontoggle: () => void;
    onopen: () => void;
  } = $props();

  const SWIPE_UP_PX = 40;
  let startY: number | null = null;

  let now = $state(Date.now());

  $effect(() => {
    if (!clock.playing) return;
    now = Date.now();
    const timer = setInterval(() => (now = Date.now()), 1000);
    return () => clearInterval(timer);
  });

  /** Changes with the track, so a new track crossfades in. */
  const trackKey = $derived(`${title}\n${artist}`);

  const progress = $derived(clock.duration > 0 ? positionAt(clock, now) / clock.duration : null);
</script>

<section
  class="mini"
  aria-label={m.now_playing()}
  onpointerdown={(event) => {
    startY = event.clientY;
  }}
  onpointercancel={() => (startY = null)}
  onpointerup={(event) => {
    if (startY !== null && startY - event.clientY > SWIPE_UP_PX) onopen();
    startY = null;
  }}
>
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
  <IconButton label={playing ? m.player_pause() : m.player_play()} {disabled} onclick={ontoggle}>
    {#key playing}
      <span class="icon" in:scale={{ start: 0.6, duration: motionMs(180), easing: cubicOut }}>
        {#if playing}<Pause />{:else}<Play />{/if}
      </span>
    {/key}
  </IconButton>
  {#if progress !== null}
    <span class="progress" aria-hidden="true">
      <span class="progress-fill" style:transform="scaleX({progress})"></span>
    </span>
  {/if}
</section>

<style>
  .mini {
    position: relative;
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
  .icon {
    display: grid;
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
  /* Clips the stripe to the rounded corners of the bar. */
  .progress {
    position: absolute;
    inset: 0;
    overflow: hidden;
    border-radius: inherit;
    pointer-events: none;
  }
  .progress-fill {
    position: absolute;
    inset-inline: 0;
    bottom: 0;
    height: 2px;
    background: var(--color-accent);
    transform-origin: left;
    /* Matches the one-second tick, so the stripe moves continuously. */
    transition: transform 1s linear;
  }
</style>
