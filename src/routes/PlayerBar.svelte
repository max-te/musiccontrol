<script lang="ts">
  import ListMusic from '@lucide/svelte/icons/list-music';
  import { getServices } from '../app/context';
  import { placeholderFor } from '../lib/artwork/artwork';
  import { m } from '../lib/i18n';
  import IconButton from '../ui/IconButton.svelte';
  import PlayingTrack from '../ui/PlayingTrack.svelte';
  import SeekBar from './SeekBar.svelte';
  import StopButton from './StopButton.svelte';
  import TransportControls from './TransportControls.svelte';
  import VolumeControls from './VolumeControls.svelte';

  let {
    queueOpen,
    onopen,
    ontogglequeue,
  }: { queueOpen: boolean; onopen: () => void; ontogglequeue: () => void } = $props();

  const { player, artwork } = getServices();
</script>

{#if player.item}
  <section class="bar" aria-label={m.now_playing()}>
    <PlayingTrack
      title={player.item.title}
      artist={player.item.artist}
      coverSrc={artwork(player.item.artwork)}
      placeholder={placeholderFor(player.item.album || player.item.title)}
      {onopen}
    />
    <div class="playback">
      <TransportControls compact />
      <SeekBar inline />
    </div>
    <div class="side">
      <StopButton />
      <IconButton label={m.queue_title()} pressed={queueOpen} onclick={ontogglequeue}>
        <ListMusic />
      </IconButton>
      <div class="volume">
        <VolumeControls />
      </div>
    </div>
  </section>
{/if}

<style>
  .bar {
    display: grid;
    /* The minimum of the last column fits its buttons and a usable volume slider. */
    grid-template-columns: minmax(0, 1fr) minmax(288px, 1.6fr) minmax(280px, 1fr);
    align-items: center;
    gap: var(--space-5);
    height: calc(var(--player-height) + var(--safe-bottom));
    padding: 0 calc(var(--safe-right) + var(--space-4)) var(--safe-bottom)
      calc(var(--safe-left) + var(--space-4));
    border-top: 1px solid var(--color-border);
    background: rgb(15 15 18 / 0.96);
  }
  .playback {
    width: min(100%, 560px);
    margin-inline: auto;
  }
  .side {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: var(--space-2);
    min-width: 0;
  }
  .side :global(.icon-button) {
    flex: none;
  }
  .volume {
    flex: 0 1 200px;
    min-width: 0;
  }
</style>
