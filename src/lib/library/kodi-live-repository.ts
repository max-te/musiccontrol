import type { KodiApi } from '../kodi/api/api';
import { kodiNumericId, type AlbumId } from './ids';
import { mapAlbumDetail, mapAlbumSummary } from './mappers';
import { AlbumNotFoundError, type LibraryRepository } from './repository';
import type { AlbumDetail, AlbumSummary } from './types';

type LibraryApi = Pick<KodiApi, 'getAlbums' | 'getAlbumDetails' | 'getAlbumSongs'>;

export class KodiLiveRepository implements LibraryRepository {
  readonly #api: LibraryApi;

  constructor(api: LibraryApi) {
    this.#api = api;
  }

  async getAlbums(): Promise<AlbumSummary[]> {
    return (await this.#api.getAlbums()).map(mapAlbumSummary);
  }

  async getAlbum(id: AlbumId): Promise<AlbumDetail> {
    const albumid = kodiNumericId(id);
    if (albumid === null) throw new AlbumNotFoundError(id);
    const [album, songs] = await Promise.all([
      this.#api.getAlbumDetails(albumid),
      this.#api.getAlbumSongs(albumid),
    ]);
    return mapAlbumDetail(album, songs);
  }
}
