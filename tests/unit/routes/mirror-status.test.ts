import { describe, expect, it } from 'vite-plus/test';
import { MirrorDownloadError } from '../../../src/lib/mirror/download';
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

  it('blames the connection for an ordinary failure', () => {
    const view = mirrorStatusView(
      { ...base, status: 'failed', error: new Error('AudioLibrary.GetSongs: not connected') },
      'de',
    );
    expect(view).toEqual({ kind: 'failed', reason: 'connection' });
  });

  it('blames Kodi for inconsistent data', () => {
    const view = mirrorStatusView(
      { ...base, status: 'failed', error: new MirrorDownloadError('Song k:1 listed twice') },
      'de',
    );
    expect(view).toEqual({ kind: 'failed', reason: 'kodi' });
  });

  it('blames storage when the copy could not be written, ahead of the error type', () => {
    const view = mirrorStatusView(
      { ...base, status: 'failed', available: false, error: new Error('Quota exceeded') },
      'de',
    );
    expect(view).toEqual({ kind: 'failed', reason: 'storage' });
  });

  it('keeps showing the snapshot in use next to a failure', () => {
    const syncedAt = Date.UTC(2026, 10, 29, 9, 42);
    const view = mirrorStatusView(
      {
        ...base,
        status: 'failed',
        error: new Error('x'),
        songCount: 19234,
        lastSyncedAt: syncedAt,
      },
      'de',
    );
    expect(view).toEqual({
      kind: 'failed',
      reason: 'connection',
      count: '19.234',
      when: new Intl.DateTimeFormat('de', { dateStyle: 'medium', timeStyle: 'short' }).format(
        syncedAt,
      ),
    });
  });

  it('shows that the device cannot keep a copy', () => {
    expect(mirrorStatusView({ ...base, available: false }, 'de')).toEqual({ kind: 'unavailable' });
  });
});
