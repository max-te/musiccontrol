import { describe, expect, it } from 'vitest';
import { FilesService, FolderNotFoundError } from '../../../src/lib/files/files-service';
import { KodiApi } from '../../../src/lib/kodi/api/api';
import { KodiRpcError } from '../../../src/lib/kodi/rpc/errors';
import { kodiAlbumId, kodiTrackId } from '../../../src/lib/library/ids';
import type { Track } from '../../../src/lib/library/types';
import { FakeRpc } from '../../helpers/fake-rpc';

describe('FilesService', () => {
  it('lists and sorts music sources', async () => {
    const rpc = new FakeRpc().respond('Files.GetSources', {
      sources: [
        { file: '/music/b/', label: 'B' },
        { file: '/music/a/', label: 'A' },
      ],
    });
    const service = new FilesService(new KodiApi(rpc));
    expect(await service.getSources()).toEqual([
      { path: '/music/a/', label: 'A' },
      { path: '/music/b/', label: 'B' },
    ]);
  });

  it('derives library sources from tracksByFile when available without calling GetSongs', async () => {
    const rpc = new FakeRpc().respond('Files.GetSources', {
      sources: [
        { file: 'http://host/music/', label: 'Music' },
        { file: 'dav://nas/', label: 'media davs' },
      ],
    });
    const track: Track = {
      id: kodiTrackId(1),
      title: 'A',
      displayArtist: 'B',
      albumId: kodiAlbumId(1),
      albumTitle: 'C',
      disc: 1,
      trackNumber: 1,
      duration: 60,
    };
    const service = new FilesService(
      new KodiApi(rpc),
      async () =>
        new Map([
          ['http://host/music/Rock/01.mp3', track],
          ['http://host/music/Jazz/02.mp3', track],
        ]),
    );
    expect(await service.getLibrarySources()).toEqual([
      { path: 'http://host/music/', label: 'Music' },
    ]);
    expect(rpc.calls.map((call) => call.method)).toEqual(['Files.GetSources']);
  });

  it('falls back to AudioLibrary.GetSongs when no mirror is loaded', async () => {
    const rpc = new FakeRpc()
      .respond('Files.GetSources', {
        sources: [
          { file: 'http://host/music/', label: 'Music' },
          { file: 'dav://nas/', label: 'media davs' },
        ],
      })
      .respond('AudioLibrary.GetSongs', {
        songs: [
          { file: 'http://host/music/Rock/01.mp3' },
          { file: 'http://host/music/Jazz/02.mp3' },
        ],
      });
    const service = new FilesService(new KodiApi(rpc));
    expect(await service.getLibrarySources()).toEqual([
      { path: 'http://host/music/', label: 'Music' },
    ]);
    expect(rpc.calls.map((call) => call.method)).toEqual([
      'Files.GetSources',
      'AudioLibrary.GetSongs',
    ]);
  });

  it('fetches directory contents and enriches them with tracksByFile', async () => {
    const track: Track = {
      id: kodiTrackId(3),
      title: 'Known',
      displayArtist: 'Band',
      albumId: kodiAlbumId(1),
      albumTitle: 'LP',
      disc: 1,
      trackNumber: 1,
      duration: 120,
    };
    const rpc = new FakeRpc().respond('Files.GetDirectory', {
      files: [{ file: '/music/01.flac', filetype: 'file', label: '01' }],
    });
    const service = new FilesService(
      new KodiApi(rpc),
      async () => new Map([['/music/01.flac', track]]),
    );
    const listing = await service.getDirectory('/music/');
    expect(listing.files[0]?.songId).toBe(3);
    expect(listing.files[0]?.tagTitle).toBe('Known');
  });

  it('translates -32602 into FolderNotFoundError', async () => {
    const rpc = new FakeRpc().respond('Files.GetDirectory', () => {
      throw new KodiRpcError('Files.GetDirectory', -32602, 'Invalid params.');
    });
    const service = new FilesService(new KodiApi(rpc));
    await expect(service.getDirectory('/gone/')).rejects.toThrow(FolderNotFoundError);
  });

  it('rethrows non-404 RPC errors unchanged', async () => {
    const rpc = new FakeRpc().respond('Files.GetDirectory', () => {
      throw new KodiRpcError('Files.GetDirectory', -32603, 'Internal error.');
    });
    const service = new FilesService(new KodiApi(rpc));
    await expect(service.getDirectory('/broken/')).rejects.toThrow(KodiRpcError);
  });
});
