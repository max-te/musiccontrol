import type { KodiApi } from '../kodi/api/api';
import { kodiAlbumId, type AlbumId, type GenreId } from '../library/ids';
import { mapArtistSummary, mapGenre } from '../library/mappers';
import { mapMirrorAlbum, mapMirrorSong } from './mappers';
import type { LibraryFingerprint, MirrorRecords, MirrorSong, SyncProgress } from './types';

export const SONG_PAGE_SIZE = 2000;

export type FingerprintApi = Pick<KodiApi, 'getLibraryStamps' | 'countLibrary'>;
export type DownloadApi = Pick<KodiApi, 'getGenres' | 'getArtists' | 'getAlbums' | 'getSongsPage'>;

/** Kodi answered inconsistently (e.g. the library changed between pages). */
export class MirrorDownloadError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MirrorDownloadError';
  }
}

export async function readFingerprint(api: FingerprintApi): Promise<LibraryFingerprint> {
  const [stamps, counts] = await Promise.all([api.getLibraryStamps(), api.countLibrary()]);
  return { stamps, ...counts };
}

export function sameFingerprint(a: LibraryFingerprint, b: LibraryFingerprint): boolean {
  if (a.songs !== b.songs || a.albums !== b.albums || a.artists !== b.artists) return false;
  const names = new Set([...Object.keys(a.stamps), ...Object.keys(b.stamps)]);
  for (const name of names) if (a.stamps[name] !== b.stamps[name]) return false;
  return true;
}

export async function downloadLibrary(
  api: DownloadApi,
  options: { pageSize?: number; onProgress?: (progress: SyncProgress) => void } = {},
): Promise<MirrorRecords> {
  const pageSize = options.pageSize ?? SONG_PAGE_SIZE;
  const genres = (await api.getGenres()).map(mapGenre);
  const artists = (await api.getArtists()).map(mapArtistSummary);
  const kodiAlbums = await api.getAlbums();

  const songs: MirrorSong[] = [];
  const seen = new Set<number>();
  let total = Number.POSITIVE_INFINITY;
  for (let start = 0; start < total; start += pageSize) {
    const page = await api.getSongsPage(start, start + pageSize);
    total = page.total;
    for (const song of page.items) {
      if (seen.has(song.songid)) throw new MirrorDownloadError(`Song ${song.songid} listed twice`);
      seen.add(song.songid);
      songs.push(mapMirrorSong(song));
    }
    options.onProgress?.({ done: songs.length, total });
    if (page.items.length === 0) break;
  }
  if (songs.length !== total) {
    throw new MirrorDownloadError(`Expected ${total} songs, received ${songs.length}`);
  }

  const genresByAlbum = new Map<AlbumId, Set<GenreId>>();
  for (const song of songs) {
    let set = genresByAlbum.get(song.albumId);
    if (!set) genresByAlbum.set(song.albumId, (set = new Set()));
    for (const genreId of song.genreIds) set.add(genreId);
  }
  const albums = kodiAlbums.map((album) =>
    mapMirrorAlbum(album, [...(genresByAlbum.get(kodiAlbumId(album.albumid)) ?? [])]),
  );
  return { songs, albums, artists, genres };
}
