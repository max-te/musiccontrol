import type { KodiApi } from '../kodi/api/api';
import { KodiRpcError } from '../kodi/rpc/errors';
import type { Track } from '../library/types';
import { mapDirectory, mapSources } from './mappers';
import type { FolderListing, MusicSource } from './types';

/** JSON-RPC "Invalid params": what Kodi answers for a missing or invalid folder path. */
const INVALID_PARAMS = -32602;

export class FolderNotFoundError extends Error {
  constructor(path: string) {
    super(`Folder not found: ${path}`);
    this.name = 'FolderNotFoundError';
  }
}

type FilesApi = Pick<KodiApi, 'getMusicSources' | 'getLibrarySources' | 'getDirectory'>;

export class FilesService {
  readonly #api: FilesApi;
  readonly #tracksByFile: () => Promise<ReadonlyMap<string, Track> | null>;

  constructor(
    api: FilesApi,
    tracksByFile: () => Promise<ReadonlyMap<string, Track> | null> = async () => null,
  ) {
    this.#api = api;
    this.#tracksByFile = tracksByFile;
  }

  async getSources(): Promise<MusicSource[]> {
    return mapSources(await this.#api.getMusicSources());
  }

  async getLibrarySources(): Promise<MusicSource[]> {
    return mapSources(await this.#api.getLibrarySources());
  }

  async getDirectory(path: string): Promise<FolderListing> {
    try {
      const [entries, tracks] = await Promise.all([
        this.#api.getDirectory(path),
        this.#tracksByFile(),
      ]);
      return mapDirectory(path, entries, tracks);
    } catch (error) {
      if (error instanceof KodiRpcError && error.code === INVALID_PARAMS) {
        throw new FolderNotFoundError(path);
      }
      throw error;
    }
  }
}
