import { describe, expect, it } from 'vitest';
import { mirrorStatusView, type MirrorStatusState } from '../../../src/routes/mirror-status';

const base: MirrorStatusState = {
  available: true,
  status: 'idle',
  progress: null,
  error: null,
  songCount: null,
  lastSyncedAt: null,
};

describe('mirrorStatusView', () => {
  it('shows nothing stored yet', () => {
    expect(mirrorStatusView(base, 'de')).toEqual({ kind: 'none' });
  });

  it('shows the song count and when it was stored, in the locale format', () => {
    const syncedAt = Date.UTC(2026, 10, 29, 9, 42);
    const view = mirrorStatusView({ ...base, songCount: 19234, lastSyncedAt: syncedAt }, 'de');
    expect(view).toEqual({
      kind: 'ready',
      count: '19.234',
      when: new Intl.DateTimeFormat('de', { dateStyle: 'medium', timeStyle: 'short' }).format(
        syncedAt,
      ),
    });
  });

  it('shows download progress, ahead of an older state', () => {
    const view = mirrorStatusView(
      {
        ...base,
        status: 'syncing',
        progress: { done: 8000, total: 19234 },
        songCount: 5,
        lastSyncedAt: 1,
      },
      'en',
    );
    expect(view).toEqual({ kind: 'syncing', done: '8,000', total: '19,234' });
  });

  it('shows a failure with its reason', () => {
    const view = mirrorStatusView(
      { ...base, status: 'failed', error: new Error('connection lost') },
      'de',
    );
    expect(view).toEqual({ kind: 'failed', reason: 'connection lost' });
  });

  it('shows that the device cannot keep a copy', () => {
    expect(mirrorStatusView({ ...base, available: false }, 'de')).toEqual({ kind: 'unavailable' });
  });
});
