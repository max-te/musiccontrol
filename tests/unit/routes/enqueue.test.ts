import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { kodiAlbumId, kodiTrackId } from '../../../src/lib/library/ids';
import type { Track } from '../../../src/lib/library/types';
import { enqueueTracks } from '../../../src/routes/enqueue';
import { toasts } from '../../../src/ui/toasts.svelte';

const tracks: Track[] = [
  {
    id: kodiTrackId(1),
    title: 'Eins',
    displayArtist: 'ABBA',
    albumId: kodiAlbumId(1),
    albumTitle: 'Arrival',
    disc: 1,
    trackNumber: 1,
    duration: 60,
  },
];

function queueService() {
  return { playNext: vi.fn(async () => {}), addToQueue: vi.fn(async () => {}) };
}

const shown = () => toasts.items.map(({ message, kind }) => ({ message, kind }));

afterEach(() => {
  vi.restoreAllMocks();
  toasts.items = [];
});

describe('enqueueTracks', () => {
  it('plays next and says so', async () => {
    const service = queueService();
    await enqueueTracks(service, 'next', tracks);
    expect(service.playNext).toHaveBeenCalledExactlyOnceWith(tracks);
    expect(service.addToQueue).not.toHaveBeenCalled();
    expect(shown()).toEqual([{ message: 'Wird als Nächstes gespielt', kind: 'info' }]);
  });

  it('adds to the end and says so', async () => {
    const service = queueService();
    await enqueueTracks(service, 'end', tracks);
    expect(service.addToQueue).toHaveBeenCalledExactlyOnceWith(tracks);
    expect(service.playNext).not.toHaveBeenCalled();
    expect(shown()).toEqual([{ message: 'Zur Warteschlange hinzugefügt', kind: 'info' }]);
  });

  it('shows only the error toast on failure', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const service = queueService();
    service.addToQueue.mockRejectedValue(new Error('offline'));
    await enqueueTracks(service, 'end', tracks);
    expect(shown()).toEqual([{ message: 'Aktion fehlgeschlagen', kind: 'error' }]);
  });
});
