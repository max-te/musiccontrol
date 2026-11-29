import type { QueueStatus } from '../lib/queue/queue-store.svelte';

export type QueueView = 'error' | 'loading' | 'list';

/** Which part of the queue panel to show; rows already on screen are never replaced by a state card. */
export function queueView(status: QueueStatus, rowCount: number): QueueView {
  if (rowCount > 0) return 'list';
  if (status === 'error') return 'error';
  if (status === 'idle' || status === 'loading') return 'loading';
  return 'list';
}
