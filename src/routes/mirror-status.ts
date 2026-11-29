import type { MirrorSyncStatus } from '../lib/mirror/mirror-sync.svelte';
import type { SyncProgress } from '../lib/mirror/types';

export type MirrorStatusState = {
  available: boolean;
  status: MirrorSyncStatus;
  progress: SyncProgress | null;
  error: Error | null;
  songCount: number | null;
  lastSyncedAt: number | null;
};

export type MirrorStatusView =
  | { kind: 'syncing'; done: string; total: string }
  | { kind: 'failed'; reason: string }
  | { kind: 'unavailable' }
  | { kind: 'ready'; count: string; when: string }
  | { kind: 'none' };

/** What Settings says about the library copy on this device. The branch order decides which state wins. */
export function mirrorStatusView(state: MirrorStatusState, locale: string): MirrorStatusView {
  const number = new Intl.NumberFormat(locale);
  if (state.status === 'syncing' && state.progress) {
    return {
      kind: 'syncing',
      done: number.format(state.progress.done),
      total: number.format(state.progress.total),
    };
  }
  if (state.status === 'failed') return { kind: 'failed', reason: state.error?.message ?? '' };
  if (!state.available) return { kind: 'unavailable' };
  if (state.songCount !== null && state.lastSyncedAt !== null) {
    return {
      kind: 'ready',
      count: number.format(state.songCount),
      when: new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(
        state.lastSyncedAt,
      ),
    };
  }
  return { kind: 'none' };
}
