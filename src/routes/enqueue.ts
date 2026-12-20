import { m } from '../lib/i18n';
import type { Track } from '../lib/library/types';
import type { Queue } from '../lib/queue/queue.svelte';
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
