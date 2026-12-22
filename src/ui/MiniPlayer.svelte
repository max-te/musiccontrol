<script lang="ts">
  import Pause from '@lucide/svelte/icons/pause';
  import Play from '@lucide/svelte/icons/play';
  import { cubicOut } from 'svelte/easing';
  import { scale } from 'svelte/transition';
  import { motionMs } from './motion';
  import { m } from '../lib/i18n';
  import { positionAt, type PositionClock } from '../lib/player/position';
  import IconButton from './IconButton.svelte';
  import PlayingTrack from './PlayingTrack.svelte';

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
  <PlayingTrack {title} {artist} {coverSrc} {placeholder} {onopen} />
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
    height: var(--player-height);
    touch-action: pan-x;
    margin: 0 var(--space-2);
    padding: var(--space-2);
    border-radius: var(--radius-m);
    background: var(--color-surface-2);
    box-shadow: 0 -4px 24px rgb(0 0 0 / 0.35);
  }
  .icon {
    display: grid;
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
