import { m } from '../lib/i18n';
import type { Track } from '../lib/library/types';
import type { PlayableItem } from '../lib/playback/start-tracks';
import type { Queue } from '../lib/queue/queue.svelte';
import type { SheetAction } from '../ui/action-sheet';
import { toasts, withErrorToast } from '../ui/toasts.svelte';

/** Adds playable items after the current song or at the end; toasts the outcome. Never rejects. */
export async function enqueueItems(
  queue: Pick<Queue, 'playNextItems' | 'appendItems'>,
  where: 'next' | 'end',
  items: readonly PlayableItem[],
): Promise<void> {
  const done = await withErrorToast(async () => {
    if (where === 'next') await queue.playNextItems(items);
    else await queue.appendItems(items);
    return true;
  }, m.toast_action_failed());
  if (done) toasts.show(where === 'next' ? m.toast_queued_next() : m.toast_queued(), 'info');
}

/** Adds tracks after the current song or at the end; toasts the outcome. Never rejects. */
export async function enqueueTracks(
  queue: Pick<Queue, 'playNext' | 'append'>,
  where: 'next' | 'end',
  tracks: readonly Track[],
): Promise<void> {
  const done = await withErrorToast(async () => {
    if (where === 'next') await queue.playNext(tracks);
    else await queue.append(tracks);
    return true;
  }, m.toast_action_failed());
  if (done) toasts.show(where === 'next' ? m.toast_queued_next() : m.toast_queued(), 'info');
}

/** The "Play next" and "Add to queue" entries for playable items; none when empty. */
export function enqueueItemActions(
  queue: Pick<Queue, 'playNextItems' | 'appendItems'>,
  items: readonly PlayableItem[],
  disabled: boolean,
): SheetAction[] {
  if (items.length === 0) return [];
  return [
    {
      label: m.queue_play_next(),
      disabled,
      onselect: () => void enqueueItems(queue, 'next', items),
    },
    {
      label: m.queue_add(),
      disabled,
      onselect: () => void enqueueItems(queue, 'end', items),
    },
  ];
}

/** The "Play next" and "Add to queue" entries; none when there are no tracks. */
export function enqueueActions(
  queue: Pick<Queue, 'playNext' | 'append'>,
  tracks: readonly Track[],
  disabled: boolean,
): SheetAction[] {
  if (tracks.length === 0) return [];
  return [
    {
      label: m.queue_play_next(),
      disabled,
      onselect: () => void enqueueTracks(queue, 'next', tracks),
    },
    {
      label: m.queue_add(),
      disabled,
      onselect: () => void enqueueTracks(queue, 'end', tracks),
    },
  ];
}
