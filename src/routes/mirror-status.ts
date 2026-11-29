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
  | { kind: 'failed'; reason: 'connection' | 'storage' | 'kodi'; count?: string; when?: string }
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
  const snapshot =
    state.songCount !== null && state.lastSyncedAt !== null
      ? {
          count: number.format(state.songCount),
          when: new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(
            state.lastSyncedAt,
          ),
        }
      : null;
  if (state.status === 'failed') {
    return { kind: 'failed', reason: failureReason(state), ...snapshot };
  }
  if (!state.available) return { kind: 'unavailable' };
  if (snapshot) return { kind: 'ready', ...snapshot };
  return { kind: 'none' };
}

function failureReason(state: MirrorStatusState): 'connection' | 'storage' | 'kodi' {
  if (!state.available) return 'storage';
  if (state.error?.name === 'MirrorDownloadError') return 'kodi';
  return 'connection';
}
