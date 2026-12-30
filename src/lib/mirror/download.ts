import type { KodiApi } from '../kodi/api/api';
import type { AlbumId, GenreId, TrackId } from '../library/ids';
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

const KODI_STAMP = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})$/;

export function latestLibraryChange(stamps: Record<string, string>): number | null {
  let latest: number | null = null;
  for (const value of Object.values(stamps)) {
    const match = KODI_STAMP.exec(value);
    if (!match) continue;
    const year = Number(match[1]);
    // Skip zero-date sentinels because Date.UTC maps year 0 to 1900.
    if (year === 0) continue;
    const time = Date.UTC(
      year,
      Number(match[2]) - 1,
      Number(match[3]),
      Number(match[4]),
      Number(match[5]),
      Number(match[6]),
    );
    if (Number.isFinite(time) && (latest === null || time > latest)) latest = time;
  }
  return latest;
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
  const seen = new Set<TrackId>();
  let total = Number.POSITIVE_INFINITY;
  for (let start = 0; start < total; start += pageSize) {
    const page = await api.getSongsPage(start, start + pageSize);
    total = page.total;
    for (const song of page.items) {
      const mapped = mapMirrorSong(song);
      if (seen.has(mapped.id)) throw new MirrorDownloadError(`Song ${mapped.id} listed twice`);
      seen.add(mapped.id);
      songs.push(mapped);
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
  const albums = kodiAlbums.map((album) => {
    const mapped = mapMirrorAlbum(album, []);
    return { ...mapped, genreIds: [...(genresByAlbum.get(mapped.id) ?? [])] };
  });
  return { songs, albums, artists, genres };
}
