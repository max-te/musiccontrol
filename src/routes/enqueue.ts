import { m } from '../lib/i18n';
import type { Track } from '../lib/library/types';
import type { Queue } from '../lib/queue/queue.svelte';
import type { SheetAction } from '../ui/action-sheet';
import { toasts, withErrorToast } from '../ui/toasts.svelte';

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
