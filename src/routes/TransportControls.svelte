<script lang="ts">
  import Pause from '@lucide/svelte/icons/pause';
  import Play from '@lucide/svelte/icons/play';
  import Repeat from '@lucide/svelte/icons/repeat';
  import Repeat1 from '@lucide/svelte/icons/repeat-1';
  import Shuffle from '@lucide/svelte/icons/shuffle';
  import SkipBack from '@lucide/svelte/icons/skip-back';
  import SkipForward from '@lucide/svelte/icons/skip-forward';
  import { getServices } from '../app/context';
  import { m } from '../lib/i18n';
  import IconButton from '../ui/IconButton.svelte';
  import { withErrorToast } from '../ui/toasts.svelte';

  /** Smaller buttons, close together. */
  let { compact = false }: { compact?: boolean } = $props();

  const { player, playback, connection } = getServices();

  const disabled = $derived(connection.status !== 'connected' || player.item === null);
  const repeatLabel = $derived(
    player.repeat === 'all'
      ? m.player_repeat_all()
      : player.repeat === 'one'
        ? m.player_repeat_one()
        : m.player_repeat_off(),
  );

  function act(action: () => Promise<void>) {
    void withErrorToast(action, m.toast_action_failed());
  }
</script>

<div class={['transport', { compact }]}>
  <IconButton
    label={m.player_shuffle()}
    pressed={player.shuffled}
    {disabled}
    onclick={() => act(() => playback.setShuffle(!player.shuffled))}
  >
    <Shuffle />
  </IconButton>
  <IconButton
    label={m.player_previous()}
    size={compact ? 'm' : 'l'}
    {disabled}
    onclick={() => act(() => playback.previous())}
  >
    <SkipBack />
  </IconButton>
  <IconButton
    label={player.playing ? m.player_pause() : m.player_play()}
    size={compact ? 'm' : 'xl'}
    variant="filled"
    {disabled}
    onclick={() => act(() => playback.togglePause())}
  >
    {#if player.playing}<Pause />{:else}<Play />{/if}
  </IconButton>
  <IconButton
    label={m.player_next()}
    size={compact ? 'm' : 'l'}
    {disabled}
    onclick={() => act(() => playback.next())}
  >
    <SkipForward />
  </IconButton>
  <IconButton
    label={repeatLabel}
    pressed={player.repeat !== 'off'}
    {disabled}
    onclick={() => act(() => playback.cycleRepeat(player.repeat))}
  >
    {#if player.repeat === 'one'}<Repeat1 />{:else}<Repeat />{/if}
  </IconButton>
</div>

<style>
  .transport {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }
  .compact {
    justify-content: center;
    gap: var(--space-2);
  }
</style>
