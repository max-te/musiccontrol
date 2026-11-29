import { describe, expect, it } from 'vitest';
import { KodiApi } from '../../../src/lib/kodi/api/api';
import { kodiAlbumId, type AlbumId } from '../../../src/lib/library/ids';
import { KodiLiveRepository } from '../../../src/lib/library/kodi-live-repository';
import { AlbumNotFoundError } from '../../../src/lib/library/repository';
import { FakeRpc } from '../../helpers/fake-rpc';

const kodiAlbum = {
  albumid: 3,
  label: 'Arrival',
  title: 'Arrival',
  displayartist: 'ABBA',
  year: 1976,
  thumbnail: '',
  compilation: false,
};

describe('KodiLiveRepository', () => {
  it('maps all albums', async () => {
    const rpc = new FakeRpc().respond('AudioLibrary.GetAlbums', { albums: [kodiAlbum] });
    const albums = await new KodiLiveRepository(new KodiApi(rpc)).getAlbums();
    expect(albums).toHaveLength(1);
    expect(albums[0]!.id).toBe('k:3');
  });

  it('loads album details and songs in parallel', async () => {
    const rpc = new FakeRpc()
      .respond('AudioLibrary.GetAlbumDetails', { albumdetails: kodiAlbum })
      .respond('AudioLibrary.GetSongs', {
        songs: [
          {
            songid: 10,
            label: 'Dancing Queen',
            title: 'Dancing Queen',
            displayartist: 'ABBA',
            albumid: 3,
            album: 'Arrival',
            track: 1,
            disc: 0,
            duration: 230,
            thumbnail: '',
          },
        ],
      });
    const detail = await new KodiLiveRepository(new KodiApi(rpc)).getAlbum(kodiAlbumId(3));
    expect(detail.title).toBe('Arrival');
    expect(detail.tracks.map((t) => t.id)).toEqual(['k:10']);
    expect(rpc.methods().sort()).toEqual(['AudioLibrary.GetAlbumDetails', 'AudioLibrary.GetSongs']);
  });

  it('rejects non-Kodi album ids with AlbumNotFoundError', async () => {
    const repo = new KodiLiveRepository(new KodiApi(new FakeRpc()));
    await expect(repo.getAlbum('c:abc' as AlbumId)).rejects.toBeInstanceOf(AlbumNotFoundError);
  });
});
