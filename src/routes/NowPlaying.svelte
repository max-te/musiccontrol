<script lang="ts">
  import ChevronDown from '@lucide/svelte/icons/chevron-down';
  import Dices from '@lucide/svelte/icons/dices';
  import ListMusic from '@lucide/svelte/icons/list-music';
  import ListX from '@lucide/svelte/icons/list-x';
  import Square from '@lucide/svelte/icons/square';
  import { cubicOut } from 'svelte/easing';
  import { fade, scale } from 'svelte/transition';
  import { motionMs } from '../ui/motion';
  import { getServices } from '../app/context';
  import { placeholderFor } from '../lib/artwork/artwork';
  import { m } from '../lib/i18n';
  import type { ArtistRef } from '../lib/library/types';
  import { queueView } from './queue-view';
  import SeekBar from './SeekBar.svelte';
  import TransportControls from './TransportControls.svelte';
  import VolumeControls from './VolumeControls.svelte';
  import ActionSheet from '../ui/ActionSheet.svelte';
  import type { SheetAction } from '../ui/action-sheet';
  import ArtistLink from '../ui/ArtistLink.svelte';
  import ArtworkBackdrop from '../ui/ArtworkBackdrop.svelte';
  import Cover from '../ui/Cover.svelte';
  import IconButton from '../ui/IconButton.svelte';
  import QueueList from '../ui/QueueList.svelte';
  import type { QueueRow } from '../ui/queue-list';
  import Sheet from '../ui/Sheet.svelte';
  import { withErrorToast } from '../ui/toasts.svelte';

  let { open, onclose }: { open: boolean; onclose: () => void } = $props();

  const { player, artwork, connection, router, queue } = getServices();

  /** Changes with the cover, so the next track of the same album keeps its artwork still. */
  const coverKey = $derived(
    player.item ? (artwork(player.item.artwork) ?? (player.item.album || player.item.title)) : '',
  );
  const disabled = $derived(connection.status !== 'connected' || player.item === null);
  function act(action: () => Promise<void>) {
    void withErrorToast(action, m.toast_action_failed());
  }

  let showQueue = $state(false);

  $effect(() => {
    // PlayerStore debounces Kodi's stop/start on a jump, so no item means playback really ended.
    if (!open || !player.item) {
      showQueue = false;
      confirmingClear = false;
      confirmingStop = false;
    }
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

  let confirmingClear = $state(false);
  let confirmingStop = $state(false);
  const canClear = $derived(queueRows.length > 1);

  const clearActions = $derived<SheetAction[]>([
    { label: m.queue_clear(), onselect: () => act(() => queue.clearUpcoming()) },
  ]);

  async function stopPlayback() {
    const ok = await withErrorToast(async () => {
      await queue.clear();
      return true;
    }, m.toast_action_failed());
    if (ok && open) onclose();
  }

  const stopActions = $derived<SheetAction[]>([
    { label: m.player_stop(), onselect: () => void stopPlayback() },
  ]);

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
              onclick={() => (confirmingClear = true)}
            >
              <ListX />
            </IconButton>
          {/if}
          <IconButton label={m.player_stop()} {disabled} onclick={() => (confirmingStop = true)}>
            <Square />
          </IconButton>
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
              onjump={(index) => act(() => queue.jumpTo(index))}
              onremove={(index) => act(() => queue.remove(index))}
              onmove={(from, to) => act(() => queue.move(from, to))}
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
            onclick={() => act(() => queue.stopPartyMode())}
          >
            {m.party_stop()}
          </button>
        </div>
      {/if}

      <SeekBar active={open} />
      <TransportControls />
      <VolumeControls />
    {:else}
      <p class="idle">{m.nothing_playing()}</p>
    {/if}
  </div>
</Sheet>

<ActionSheet
  open={confirmingClear}
  title={m.queue_clear_upcoming_confirm()}
  actions={clearActions}
  onclose={() => (confirmingClear = false)}
/>

<ActionSheet
  open={confirmingStop}
  title={m.queue_clear_all_confirm()}
  actions={stopActions}
  onclose={() => (confirmingStop = false)}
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
    margin-top: -24px;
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
  /* Use svh so controls fit on phones and the cover does not resize when browser bars hide. */
  .art-cover :global(.cover) {
    width: min(78vw, 32svh, 420px);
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
  .idle {
    margin-top: 30vh;
    color: var(--color-text-muted);
    text-align: center;
  }
</style>
