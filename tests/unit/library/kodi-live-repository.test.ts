import { describe, expect, it } from 'vitest';
import { KodiApi } from '../../../src/lib/kodi/api/api';
import { KodiRpcError } from '../../../src/lib/kodi/rpc/errors';
import {
  kodiAlbumId,
  kodiArtistId,
  kodiGenreId,
  kodiTrackId,
  type AlbumId,
  type ArtistId,
} from '../../../src/lib/library/ids';
import { KodiLiveRepository } from '../../../src/lib/library/kodi-live-repository';
import {
  AlbumNotFoundError,
  ArtistNotFoundError,
  GenreNotFoundError,
} from '../../../src/lib/library/repository';
import { appearsOn } from '../../../src/lib/library/artist-detail';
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

const kodiArtist = { artistid: 5, artist: 'ABBA', label: 'ABBA', thumbnail: '' };
const kodiSong = (
  songid: number,
  albumid: number,
  album: string,
  title: string,
  track: number,
) => ({
  songid,
  label: title,
  title,
  displayartist: 'ABBA',
  albumid,
  album,
  track,
  disc: 1,
  duration: 200,
  thumbnail: '',
});

describe('KodiLiveRepository artists', () => {
  it('maps all artists', async () => {
    const rpc = new FakeRpc().respond('AudioLibrary.GetArtists', { artists: [kodiArtist] });
    const artists = await new KodiLiveRepository(new KodiApi(rpc)).getArtists();
    expect(artists.map((a) => [a.id, a.name])).toEqual([['k:5', 'ABBA']]);
  });

  it('getArtist splits own albums from albums the artist only appears on', async () => {
    const rpc = new FakeRpc()
      .respond('AudioLibrary.GetArtistDetails', { artistdetails: kodiArtist })
      .respond('AudioLibrary.GetAlbums', {
        albums: [
          { ...kodiAlbum, albumid: 3, artistid: [5] },
          {
            ...kodiAlbum,
            albumid: 4,
            title: 'Kuschelrock 5',
            label: 'Kuschelrock 5',
            displayartist: 'Various Artists',
            artistid: [9],
          },
        ],
      })
      .respond('AudioLibrary.GetSongs', {
        songs: [
          kodiSong(11, 4, 'Kuschelrock 5', 'Fernando', 2),
          kodiSong(10, 3, 'Arrival', 'Dancing Queen', 1),
        ],
      });
    const detail = await new KodiLiveRepository(new KodiApi(rpc)).getArtist(kodiArtistId(5));
    expect(detail.artist.name).toBe('ABBA');
    expect(detail.albums.map((a) => a.id)).toEqual(['k:3']);
    expect(detail.tracks.map((t) => t.title)).toEqual(['Dancing Queen', 'Fernando']);
    expect(appearsOn(detail).map((t) => t.title)).toEqual(['Fernando']);
  });

  it('maps Kodi "invalid params" for an unknown artist to ArtistNotFoundError', async () => {
    const rpc = new FakeRpc()
      .respond('AudioLibrary.GetArtistDetails', () => {
        throw new KodiRpcError('AudioLibrary.GetArtistDetails', -32602, 'Invalid params.');
      })
      .respond('AudioLibrary.GetAlbums', {})
      .respond('AudioLibrary.GetSongs', {});
    const repo = new KodiLiveRepository(new KodiApi(rpc));
    await expect(repo.getArtist(kodiArtistId(999))).rejects.toBeInstanceOf(ArtistNotFoundError);
  });

  it('passes other errors through', async () => {
    const rpc = new FakeRpc()
      .respond('AudioLibrary.GetArtistDetails', () => {
        throw new Error('socket closed');
      })
      .respond('AudioLibrary.GetAlbums', {})
      .respond('AudioLibrary.GetSongs', {});
    const repo = new KodiLiveRepository(new KodiApi(rpc));
    await expect(repo.getArtist(kodiArtistId(5))).rejects.toThrow('socket closed');
  });

  it('rejects non-Kodi artist ids with ArtistNotFoundError', async () => {
    const repo = new KodiLiveRepository(new KodiApi(new FakeRpc()));
    await expect(repo.getArtist('c:x' as ArtistId)).rejects.toBeInstanceOf(ArtistNotFoundError);
  });

  it('getTrackArtists maps song details and treats unknown songs as having no artists', async () => {
    const rpc = new FakeRpc().respond(
      'AudioLibrary.GetSongDetails',
      (params: Record<string, unknown> | undefined) => {
        if (params?.['songid'] === 1) {
          return { songdetails: { artist: ['ABBA'], artistid: [4] } };
        }
        throw new KodiRpcError('AudioLibrary.GetSongDetails', -32602, 'Invalid params.');
      },
    );
    const repo = new KodiLiveRepository(new KodiApi(rpc));
    expect(await repo.getTrackArtists(kodiTrackId(1))).toEqual([{ id: 'k:4', name: 'ABBA' }]);
    expect(await repo.getTrackArtists(kodiTrackId(2))).toEqual([]);
  });

  it('getTrackFile returns the song file path and null for unknown songs', async () => {
    const rpc = new FakeRpc().respond(
      'AudioLibrary.GetSongDetails',
      (params: Record<string, unknown> | undefined) => {
        if (params?.['songid'] === 1) return { songdetails: { file: '/music/abba.flac' } };
        throw new KodiRpcError('AudioLibrary.GetSongDetails', -32602, 'Invalid params.');
      },
    );
    const repo = new KodiLiveRepository(new KodiApi(rpc));
    expect(await repo.getTrackFile(kodiTrackId(1))).toBe('/music/abba.flac');
    expect(await repo.getTrackFile(kodiTrackId(2))).toBeNull();
  });
});

describe('KodiLiveRepository genres', () => {
  const genres = { genres: [{ genreid: 2, label: 'Pop', title: 'Pop' }] };

  it('maps all genres', async () => {
    const rpc = new FakeRpc().respond('AudioLibrary.GetGenres', genres);
    await expect(new KodiLiveRepository(new KodiApi(rpc)).getGenres()).resolves.toEqual([
      { id: 'k:2', name: 'Pop' },
    ]);
  });

  it('getGenreAlbums returns the genre and its albums', async () => {
    const rpc = new FakeRpc()
      .respond('AudioLibrary.GetGenres', genres)
      .respond('AudioLibrary.GetAlbums', { albums: [kodiAlbum] });
    const result = await new KodiLiveRepository(new KodiApi(rpc)).getGenreAlbums(kodiGenreId(2));
    expect(result.genre).toEqual({ id: 'k:2', name: 'Pop' });
    expect(result.albums.map((a) => a.title)).toEqual(['Arrival']);
  });

  it('throws GenreNotFoundError for a genre Kodi no longer has', async () => {
    const rpc = new FakeRpc()
      .respond('AudioLibrary.GetGenres', genres)
      .respond('AudioLibrary.GetAlbums', {});
    const repo = new KodiLiveRepository(new KodiApi(rpc));
    await expect(repo.getGenreAlbums(kodiGenreId(7))).rejects.toBeInstanceOf(GenreNotFoundError);
  });
});

describe('KodiLiveRepository search', () => {
  it('runs artist, album and song queries with the shared limit and maps totals', async () => {
    const rpc = new FakeRpc()
      .respond('AudioLibrary.GetArtists', { artists: [kodiArtist], limits: { total: 1 } })
      .respond('AudioLibrary.GetAlbums', { albums: [kodiAlbum], limits: { total: 60 } })
      .respond('AudioLibrary.GetSongs', { limits: { total: 0 } });
    const results = await new KodiLiveRepository(new KodiApi(rpc)).search('abba');
    expect(results.artists).toEqual({
      items: [expect.objectContaining({ name: 'ABBA' })],
      total: 1,
    });
    expect(results.albums.total).toBe(60);
    expect(results.albums.items.map((a) => a.title)).toEqual(['Arrival']);
    expect(results.tracks).toEqual({ items: [], total: 0 });
    expect(rpc.calls.map((c) => (c.params as { limits: unknown }).limits)).toEqual([
      { start: 0, end: 50 },
      { start: 0, end: 50 },
      { start: 0, end: 50 },
    ]);
  });
});
