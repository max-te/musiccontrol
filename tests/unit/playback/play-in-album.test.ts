import { describe, expect, it, vi } from 'vite-plus/test';
import { playInAlbum } from '../../../src/lib/playback/play-in-album';
import { AlbumNotFoundError } from '../../../src/lib/library/repository';
import type { AlbumDetail, Track } from '../../../src/lib/library/types';

const track = (id: string) => ({ id, albumId: 'k:4', title: id }) as Track;

describe('playInAlbum', () => {
  it('queues the whole album and starts at the tapped track', async () => {
    const tracks = [track('k:1'), track('k:2'), track('k:3')];
    const getAlbum = vi.fn().mockResolvedValue({ tracks } as unknown as AlbumDetail);
    const playTracks = vi.fn().mockResolvedValue(undefined);
    await playInAlbum({ getAlbum }, { playTracks }, track('k:2'));
    expect(getAlbum).toHaveBeenCalledWith('k:4');
    expect(playTracks).toHaveBeenCalledWith(tracks, 1);
  });

  it('plays just the track when its album no longer contains it', async () => {
    const getAlbum = vi
      .fn()
      .mockResolvedValue({ tracks: [track('k:1')] } as unknown as AlbumDetail);
    const playTracks = vi.fn().mockResolvedValue(undefined);
    const lonely = track('k:9');
    await playInAlbum({ getAlbum }, { playTracks }, lonely);
    expect(playTracks).toHaveBeenCalledWith([lonely], 0);
  });

  it('plays just the track when Kodi keeps its album hidden (song without an album tag)', async () => {
    const getAlbum = vi.fn().mockRejectedValue(new AlbumNotFoundError('k:10'));
    const playTracks = vi.fn().mockResolvedValue(undefined);
    const single = track('k:29');
    await playInAlbum({ getAlbum }, { playTracks }, single);
    expect(playTracks).toHaveBeenCalledWith([single], 0);
  });

  it('passes on other failures', async () => {
    const getAlbum = vi.fn().mockRejectedValue(new Error('offline'));
    const playTracks = vi.fn();
    await expect(playInAlbum({ getAlbum }, { playTracks }, track('k:2'))).rejects.toThrow(
      'offline',
    );
    expect(playTracks).not.toHaveBeenCalled();
  });
});
