import type { ArtistId, GenreId } from '../library/ids';
import type { AlbumSummary, ArtistSummary, GenreSummary, Track } from '../library/types';

/**
 * Bump when the shape of stored records changes, or when derived values change (sort keys,
 * `foldText`/`sortKey` rules, `mapTrack`/`mapAlbumSummary` output). Stored data with another
 * version is resynced.
 */
export const SCHEMA_VERSION = 2;

/** A song as the mirror keeps it: a Track plus its file, song artists and genres. */
export type MirrorSong = Track & { file: string; artistIds: ArtistId[]; genreIds: GenreId[] };

/** Library songs by Kodi's `file` property. The playlist helper saves songs by this path. */
export interface TrackFiles {
  tracksByFile(): ReadonlyMap<string, Track>;
}

/** An album plus its album artists and the genres of its songs. */
export type MirrorAlbum = AlbumSummary & {
  isCompilation: boolean;
  artistIds: ArtistId[];
  genreIds: GenreId[];
};

export type MirrorRecords = {
  songs: MirrorSong[];
  albums: MirrorAlbum[];
  artists: ArtistSummary[];
  genres: GenreSummary[];
};

/** What Kodi reports about its library's state; a different fingerprint means "download again". */
export type LibraryFingerprint = {
  stamps: Record<string, string>;
  songs: number;
  albums: number;
  artists: number;
};

export type MirrorMeta = {
  schemaVersion: number;
  fingerprint: LibraryFingerprint;
  syncedAt: number;
  songCount: number;
};

export type MirrorData = MirrorRecords & { meta: MirrorMeta };

export type SyncProgress = { done: number; total: number };
