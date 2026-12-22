<script lang="ts">
  import Volume from '@lucide/svelte/icons/volume';
  import Volume1 from '@lucide/svelte/icons/volume-1';
  import Volume2 from '@lucide/svelte/icons/volume-2';
  import VolumeX from '@lucide/svelte/icons/volume-x';
  import { getServices } from '../app/context';
  import { m } from '../lib/i18n';
  import { HeldValue } from '../ui/held-value.svelte';
  import IconButton from '../ui/IconButton.svelte';
  import Slider from '../ui/Slider.svelte';
  import { withErrorToast } from '../ui/toasts.svelte';

  const { player, playback, connection, volumeControl } = getServices();

  // Shows a committed value until Kodi reports the change.
  const hold = new HeldValue<number>(() => player.volume);
  const disabled = $derived(connection.status !== 'connected');

  $effect(() => () => hold.release());

  function act(action: () => Promise<void>) {
    void withErrorToast(action, m.toast_action_failed());
  }

  function commit(level: number) {
    hold.hold(level);
    act(() => playback.setVolume(level));
  }
</script>

<div class="volume">
  <IconButton
    label={m.player_mute()}
    pressed={player.muted}
    {disabled}
    onclick={() => act(() => playback.toggleMute())}
  >
    <!-- A plain speaker, because the stepper's down and up buttons use Volume1 and Volume2. -->
    {#if player.muted}<VolumeX />{:else}<Volume />{/if}
  </IconButton>
  {#if volumeControl.style === 'slider'}
    <Slider
      value={hold.value ?? player.volume}
      max={100}
      label={m.player_volume()}
      {disabled}
      oncommit={commit}
    />
  {:else}
    <IconButton
      label={m.player_volume_down()}
      {disabled}
      onclick={() => act(() => playback.volumeDown())}
    >
      <Volume1 />
    </IconButton>
    <IconButton
      label={m.player_volume_up()}
      {disabled}
      onclick={() => act(() => playback.volumeUp())}
    >
      <Volume2 />
    </IconButton>
  {/if}
</div>

<style>
  .volume {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
  }
</style>
