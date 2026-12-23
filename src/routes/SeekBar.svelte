<script lang="ts">
  import { getServices } from '../app/context';
  import { m } from '../lib/i18n';
  import { positionAt } from '../lib/player/position';
  import { formatDuration } from '../ui/format';
  import { HeldValue } from '../ui/held-value.svelte';
  import Slider from '../ui/Slider.svelte';
  import { withErrorToast } from '../ui/toasts.svelte';

  let {
    active = true,
    inline = false,
  }: {
    /** False while the slider is off screen, so the clock does not tick there. */
    active?: boolean;
    /** Puts the times beside the slider, not below it. */
    inline?: boolean;
  } = $props();

  const { player, playback, connection } = getServices();

  let now = $state(Date.now());
  let preview = $state<number | null>(null);
  // Shows a committed value until Kodi reports the change.
  const hold = new HeldValue<number>(() => player.clock);

  const duration = $derived(player.clock.duration);
  const position = $derived(preview ?? hold.value ?? positionAt(player.clock, now));
  const disabled = $derived(connection.status !== 'connected' || player.item === null);

  function commit(value: number) {
    hold.hold(value);
    void withErrorToast(() => playback.seek(value), m.toast_action_failed());
  }

  $effect(() => () => hold.release());

  $effect(() => {
    if (!active) return;
    now = Date.now();
    const timer = setInterval(() => (now = Date.now()), 250);
    return () => clearInterval(timer);
  });

  $effect(() => {
    if (!active || disabled) {
      preview = null;
      hold.release();
    }
  });
</script>

<div class={['seek', { inline }]}>
  {#if inline}<span class="time">{formatDuration(position)}</span>{/if}
  <Slider
    value={Math.floor(position)}
    max={Math.floor(duration)}
    label={m.player_seek()}
    {disabled}
    onpreview={(value) => (preview = value)}
    oncommit={commit}
  />
  {#if inline}
    <span class="time">{formatDuration(duration)}</span>
  {:else}
    <div class="times">
      <span>{formatDuration(position)}</span>
      <span>-{formatDuration(Math.max(0, duration - position))}</span>
    </div>
  {/if}
</div>

<style>
  .times {
    display: flex;
    justify-content: space-between;
    margin-top: -8px;
  }
  .inline {
    display: flex;
    align-items: center;
    gap: var(--space-3);
  }
  .time,
  .times {
    color: var(--color-text-muted);
    font-size: var(--text-s);
    font-variant-numeric: tabular-nums;
  }
</style>
