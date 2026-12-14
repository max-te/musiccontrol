import { m } from '../lib/i18n';
import type { Track } from '../lib/library/types';
import type { QueueService } from '../lib/queue/queue-service';
import { toasts, withErrorToast } from '../ui/toasts.svelte';

/** Adds tracks after the current song or at the end; toasts the outcome. Never rejects. */
export async function enqueueTracks(
  queueService: Pick<QueueService, 'playNext' | 'addToQueue'>,
  where: 'next' | 'end',
  tracks: readonly Track[],
): Promise<void> {
  const done = await withErrorToast(async () => {
    if (where === 'next') await queueService.playNext(tracks);
    else await queueService.addToQueue(tracks);
    return true;
  }, m.toast_action_failed());
  if (done) toasts.show(where === 'next' ? m.toast_queued_next() : m.toast_queued(), 'info');
}
