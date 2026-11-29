<script lang="ts">
  import {
    ChevronDown,
    Pause,
    Play,
    Repeat,
    Repeat1,
    Shuffle,
    SkipBack,
    SkipForward,
    Volume1,
    Volume2,
    VolumeX,
  } from '@lucide/svelte';
  import { getServices } from '../app/context';
  import { placeholderFor } from '../lib/artwork/artwork';
  import { m } from '../lib/i18n';
  import { positionAt } from '../lib/player/position';
  import Cover from '../ui/Cover.svelte';
  import { formatDuration } from '../ui/format';
  import IconButton from '../ui/IconButton.svelte';
  import Sheet from '../ui/Sheet.svelte';
  import Slider from '../ui/Slider.svelte';
  import { withErrorToast } from '../ui/toasts.svelte';

  let { open, onclose }: { open: boolean; onclose: () => void } = $props();

  const { player, playback, artwork, connection, router } = getServices();

  let now = $state(Date.now());
  let preview = $state<number | null>(null);
  // After a seek, keep showing the committed value until Kodi's OnSeek updates the clock (or 1.5 s).
  let committed = $state.raw<{ value: number; clock: unknown } | null>(null);
  let committedTimer: ReturnType<typeof setTimeout> | undefined;

  function commitSeek(value: number) {
    clearTimeout(committedTimer);
    committed = { value, clock: player.clock };
    committedTimer = setTimeout(() => (committed = null), 1500);
    act(() => playback.seek(value));
  }

  $effect(() => {
    if (committed && player.clock !== committed.clock) {
      clearTimeout(committedTimer);
      committed = null;
    }
  });

  $effect(() => () => clearTimeout(committedTimer));

  $effect(() => {
    if (!open) return;
    now = Date.now();
    const timer = setInterval(() => (now = Date.now()), 250);
    return () => clearInterval(timer);
  });

  const duration = $derived(player.clock.duration);
  const position = $derived(preview ?? committed?.value ?? positionAt(player.clock, now));
  const disabled = $derived(connection.status !== 'connected' || player.item === null);
  const repeatLabel = $derived(
    player.repeat === 'all'
      ? m.player_repeat_all()
      : player.repeat === 'one'
        ? m.player_repeat_one()
        : m.player_repeat_off(),
  );

  $effect(() => {
    if (!open || disabled) {
      preview = null;
      committed = null;
    }
  });

  function act(action: () => Promise<void>) {
    void withErrorToast(action, m.toast_action_failed());
  }

  function openAlbum() {
    const albumId = player.item?.albumId;
    if (!albumId) return;
    onclose();
    router.navigate({ name: 'album', id: albumId });
  }
</script>

<Sheet {open} label={m.now_playing()} {onclose}>
  <div class="now-playing">
    <div class="top">
      <IconButton label={m.close()} onclick={onclose}><ChevronDown /></IconButton>
    </div>

    {#if player.item}
      <div class="art">
        <Cover
          src={artwork(player.item.artwork)}
          placeholder={placeholderFor(player.item.album || player.item.title)}
          size="hero"
        />
      </div>

      <div class="info">
        <h2>{player.item.title}</h2>
        <p class="artist">{player.item.artist}</p>
        {#if player.item.albumId}
          <button type="button" class="album" onclick={openAlbum}>{player.item.album}</button>
        {:else if player.item.album}
          <p class="album">{player.item.album}</p>
        {/if}
      </div>

      <div class="seek">
        <Slider
          value={Math.floor(position)}
          max={Math.floor(duration)}
          label={m.player_seek()}
          {disabled}
          onpreview={(value) => (preview = value)}
          oncommit={commitSeek}
        />
        <div class="times">
          <span>{formatDuration(position)}</span>
          <span>-{formatDuration(Math.max(0, duration - position))}</span>
        </div>
      </div>

      <div class="transport">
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
          size="l"
          {disabled}
          onclick={() => act(() => playback.previous())}
        >
          <SkipBack />
        </IconButton>
        <IconButton
          label={player.playing ? m.player_pause() : m.player_play()}
          size="xl"
          variant="filled"
          {disabled}
          onclick={() => act(() => playback.togglePause())}
        >
          {#if player.playing}<Pause />{:else}<Play />{/if}
        </IconButton>
        <IconButton
          label={m.player_next()}
          size="l"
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

      <div class="volume">
        <IconButton
          label={m.player_mute()}
          pressed={player.muted}
          disabled={connection.status !== 'connected'}
          onclick={() => act(() => playback.toggleMute())}
        >
          <VolumeX />
        </IconButton>
        <IconButton
          label={m.player_volume_down()}
          disabled={connection.status !== 'connected'}
          onclick={() => act(() => playback.volumeDown())}
        >
          <Volume1 />
        </IconButton>
        <IconButton
          label={m.player_volume_up()}
          disabled={connection.status !== 'connected'}
          onclick={() => act(() => playback.volumeUp())}
        >
          <Volume2 />
        </IconButton>
      </div>
    {:else}
      <p class="idle">{m.nothing_playing()}</p>
    {/if}
  </div>
</Sheet>

<style>
  .now-playing {
    display: flex;
    flex: 1;
    flex-direction: column;
    gap: var(--space-4);
    width: 100%;
    max-width: 520px;
    margin: 0 auto;
    padding: 0 var(--space-5) var(--space-5);
  }
  .top {
    position: relative;
    z-index: 1;
    margin-top: -32px;
    margin-left: calc(var(--space-3) * -1);
  }
  .art {
    display: grid;
    place-items: center;
  }
  .info {
    min-width: 0;
  }
  h2 {
    margin: 0;
    overflow: hidden;
    font-size: var(--text-l);
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .artist,
  .album {
    margin: 2px 0 0;
    overflow: hidden;
    color: var(--color-text-muted);
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  button.album {
    display: block;
    max-width: 100%;
    min-height: 32px;
    padding: 0;
    border: none;
    background: none;
    color: var(--color-accent);
    text-align: start;
    cursor: pointer;
  }
  .times {
    display: flex;
    justify-content: space-between;
    margin-top: -8px;
    color: var(--color-text-muted);
    font-size: var(--text-s);
    font-variant-numeric: tabular-nums;
  }
  .transport {
    margin-top: auto;
  }
  .transport,
  .volume {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }
  .volume {
    justify-content: center;
    gap: var(--space-5);
  }
  .idle {
    margin-top: 30vh;
    color: var(--color-text-muted);
    text-align: center;
  }
</style>
