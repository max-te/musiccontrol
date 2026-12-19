<script lang="ts">
  import ChevronDown from '@lucide/svelte/icons/chevron-down';
  import Dices from '@lucide/svelte/icons/dices';
  import ListMusic from '@lucide/svelte/icons/list-music';
  import ListX from '@lucide/svelte/icons/list-x';
  import Pause from '@lucide/svelte/icons/pause';
  import Play from '@lucide/svelte/icons/play';
  import Repeat from '@lucide/svelte/icons/repeat';
  import Repeat1 from '@lucide/svelte/icons/repeat-1';
  import Shuffle from '@lucide/svelte/icons/shuffle';
  import SkipBack from '@lucide/svelte/icons/skip-back';
  import SkipForward from '@lucide/svelte/icons/skip-forward';
  import Volume from '@lucide/svelte/icons/volume';
  import Volume1 from '@lucide/svelte/icons/volume-1';
  import Volume2 from '@lucide/svelte/icons/volume-2';
  import VolumeX from '@lucide/svelte/icons/volume-x';
  import { cubicOut } from 'svelte/easing';
  import { fade, scale } from 'svelte/transition';
  import { motionMs } from '../ui/motion';
  import { getServices } from '../app/context';
  import { placeholderFor } from '../lib/artwork/artwork';
  import { m } from '../lib/i18n';
  import type { ArtistRef } from '../lib/library/types';
  import { positionAt } from '../lib/player/position';
  import { queueView } from './queue-view';
  import ActionSheet from '../ui/ActionSheet.svelte';
  import type { SheetAction } from '../ui/action-sheet';
  import ArtistLink from '../ui/ArtistLink.svelte';
  import ArtworkBackdrop from '../ui/ArtworkBackdrop.svelte';
  import Cover from '../ui/Cover.svelte';
  import { formatDuration } from '../ui/format';
  import IconButton from '../ui/IconButton.svelte';
  import QueueList from '../ui/QueueList.svelte';
  import type { QueueRow } from '../ui/queue-list';
  import Sheet from '../ui/Sheet.svelte';
  import Slider from '../ui/Slider.svelte';
  import { withErrorToast } from '../ui/toasts.svelte';

  let { open, onclose }: { open: boolean; onclose: () => void } = $props();

  const { player, playback, artwork, connection, router, queue, queueService, volumeControl } =
    getServices();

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

  // Same hold for the volume slider, until Kodi reports a new volume (or 1.5 s).
  let committedVolume = $state.raw<{ level: number; previous: number } | null>(null);
  let committedVolumeTimer: ReturnType<typeof setTimeout> | undefined;

  function commitVolume(level: number) {
    clearTimeout(committedVolumeTimer);
    committedVolume = { level, previous: player.volume };
    committedVolumeTimer = setTimeout(() => (committedVolume = null), 1500);
    act(() => playback.setVolume(level));
  }

  $effect(() => {
    if (committedVolume && player.volume !== committedVolume.previous) {
      clearTimeout(committedVolumeTimer);
      committedVolume = null;
    }
  });

  $effect(() => () => clearTimeout(committedVolumeTimer));

  $effect(() => {
    if (!open) return;
    now = Date.now();
    const timer = setInterval(() => (now = Date.now()), 250);
    return () => clearInterval(timer);
  });

  /** Changes with the cover, so the next track of the same album keeps its artwork still. */
  const coverKey = $derived(
    player.item ? (artwork(player.item.artwork) ?? (player.item.album || player.item.title)) : '',
  );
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

  let showQueue = $state(false);

  $effect(() => {
    // PlayerStore debounces Kodi's stop/start on a jump, so no item means playback really ended.
    if (!open || !player.item) showQueue = false;
  });

  // Mirror Kodi's playlist only while the queue is on screen.
  $effect(() => {
    if (open && showQueue) return queue.activate();
  });

  const queueRows = $derived(
    queue.upcoming.map((item): QueueRow => ({
      key: item.key,
      index: item.index,
      title: item.title,
      artist: item.artist,
      coverSrc: artwork(item.artwork),
      placeholder: placeholderFor(item.album || item.title),
    })),
  );

  const view = $derived(queueView(queue.status, queueRows.length));

  // Clearing while paused also removes the current song.
  type ClearScope = 'upcoming' | 'all';
  let confirmingClear = $state<ClearScope | null>(null);
  const canClear = $derived(!player.playing || queueRows.length > 1);

  // The action captures the scope: ActionSheet calls onclose (clearing it) before onselect.
  const clearActions = $derived.by((): SheetAction[] => {
    const scope = confirmingClear;
    return [
      {
        label: m.queue_clear(),
        onselect: () =>
          act(() => (scope === 'all' ? queueService.clear() : queueService.clearUpcoming())),
      },
    ];
  });

  function moveInQueue(from: number, to: number) {
    const trackId = queue.items[from]?.trackId ?? null;
    queue.applyMove(from, to);
    act(() => queueService.move(from, to, trackId));
  }

  function openAlbum() {
    const albumId = player.item?.albumId;
    if (!albumId) return;
    onclose();
    router.navigate({ name: 'album', id: albumId });
  }

  function openArtist(artist: ArtistRef) {
    onclose();
    router.navigate({ name: 'artist', id: artist.id });
  }
</script>

<Sheet {open} label={m.now_playing()} {onclose}>
  {#if player.item}
    <ArtworkBackdrop
      class="now-playing-backdrop"
      faint={showQueue}
      src={artwork(player.item.artwork)}
      hue={placeholderFor(player.item.album || player.item.title).hue}
    />
  {/if}
  <div class="now-playing" class:with-queue={showQueue}>
    <div class="top">
      <IconButton label={m.close()} onclick={onclose}><ChevronDown /></IconButton>
      {#if player.item}
        <div class="top-actions">
          {#if showQueue}
            <IconButton
              label={m.queue_clear()}
              disabled={disabled || !canClear}
              onclick={() => (confirmingClear = player.playing ? 'upcoming' : 'all')}
            >
              <ListX />
            </IconButton>
          {/if}
          <IconButton
            label={m.queue_title()}
            pressed={showQueue}
            onclick={() => (showQueue = !showQueue)}
          >
            <ListMusic />
          </IconButton>
        </div>
      {/if}
    </div>

    {#if player.item}
      {#if showQueue}
        <div class="queue">
          {#if view === 'error'}
            <div class="queue-message">
              <p>{m.queue_load_error()}</p>
              <button
                type="button"
                class="button primary"
                onclick={() => void queue.reload().catch(() => {})}
              >
                {m.retry()}
              </button>
            </div>
          {:else if view === 'loading'}
            <p class="queue-message">{m.loading()}</p>
          {:else}
            <QueueList
              rows={queueRows}
              {disabled}
              onjump={(index) => act(() => queueService.jumpTo(index))}
              onremove={(index) => act(() => queueService.remove(index))}
              onmove={moveInQueue}
            />
            {#if queueRows.length <= 1}
              <p class="queue-message">{m.queue_no_more()}</p>
            {/if}
          {/if}
        </div>
      {:else}
        <div class="art" class:paused={!player.playing}>
          {#key coverKey}
            <div
              class="art-cover"
              in:scale={{ start: 0.94, duration: motionMs(350), easing: cubicOut }}
              out:fade={{ duration: motionMs(200) }}
            >
              <Cover
                src={artwork(player.item.artwork)}
                placeholder={placeholderFor(player.item.album || player.item.title)}
                size="hero"
              />
            </div>
          {/key}
        </div>
      {/if}

      <div class="info">
        <h2>{player.item.title}</h2>
        <ArtistLink
          class="artist"
          label={player.item.artist}
          artists={player.item.artists}
          onselect={openArtist}
        />
        {#if player.item.albumId}
          <button type="button" class="album" onclick={openAlbum}>{player.item.album}</button>
        {:else if player.item.album}
          <p class="album">{player.item.album}</p>
        {/if}
      </div>

      {#if player.partyMode}
        <div class="party">
          <Dices size={20} aria-hidden="true" />
          <span>{m.party_active()}</span>
          <button
            type="button"
            class="button"
            aria-label={m.party_stop_label()}
            {disabled}
            onclick={() => act(() => queueService.stopPartyMode())}
          >
            {m.party_stop()}
          </button>
        </div>
      {/if}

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
          <!-- A plain speaker, because the stepper's down and up buttons use Volume1 and Volume2. -->
          {#if player.muted}<VolumeX />{:else}<Volume />{/if}
        </IconButton>
        {#if volumeControl.style === 'slider'}
          <Slider
            value={committedVolume?.level ?? player.volume}
            max={100}
            label={m.player_volume()}
            disabled={connection.status !== 'connected'}
            oncommit={commitVolume}
          />
        {:else}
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
        {/if}
      </div>
    {:else}
      <p class="idle">{m.nothing_playing()}</p>
    {/if}
  </div>
</Sheet>

<ActionSheet
  open={confirmingClear !== null}
  title={confirmingClear === 'all' ? m.queue_clear_all_confirm() : m.queue_clear_upcoming_confirm()}
  actions={clearActions}
  onclose={() => (confirmingClear = null)}
/>

<style>
  /* Dark from just below the cover, because the title and links start there. */
  :global(.now-playing-backdrop) {
    --backdrop-scrim: linear-gradient(
      to bottom,
      rgb(15 15 18 / 0.35),
      rgb(15 15 18 / 0.6) 25%,
      rgb(15 15 18 / 0.9) 40%,
      rgb(15 15 18 / 0.92)
    );
  }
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
    display: flex;
    justify-content: space-between;
    position: relative;
    z-index: 1;
    margin-top: -32px;
    margin-left: calc(var(--space-3) * -1);
  }
  .top-actions {
    display: flex;
  }
  .now-playing.with-queue {
    /* Bound the column to the sheet so the queue scrolls inside it, controls stay visible. */
    min-height: 0;
  }
  .queue {
    flex: 1 1 0;
    min-height: 12rem;
    overflow-y: auto;
    overscroll-behavior: contain;
    margin: 0 calc(var(--space-3) * -1);
  }
  .queue-message {
    margin: var(--space-4) 0;
    color: var(--color-text-muted);
    text-align: center;
  }
  .party {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    color: var(--color-accent);
  }
  .party .button {
    margin-left: auto;
  }
  /* The free space goes around the cover, not above the controls. So title, seek bar and
     controls stay in place when the queue replaces the cover. */
  .art {
    display: grid;
    place-items: center;
    margin-block: auto;
    /* Grows back with a slight overshoot when playback starts. */
    transition: transform 450ms cubic-bezier(0.34, 1.3, 0.64, 1);
  }
  .art.paused {
    transform: scale(0.88);
    transition: transform 300ms var(--ease);
  }
  /* One grid cell, so the old and the new cover overlap while they crossfade. */
  .art-cover {
    grid-area: 1 / 1;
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
  .info :global(.artist),
  .album {
    margin: 2px 0 0;
    overflow: hidden;
    color: var(--color-text-muted);
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .info :global(button.artist),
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
  .transport,
  .volume {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }
  .volume {
    gap: var(--space-3);
  }
  .idle {
    margin-top: 30vh;
    color: var(--color-text-muted);
    text-align: center;
  }
</style>
