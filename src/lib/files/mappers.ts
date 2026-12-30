import { toArtworkRef } from '../artwork/artwork';
import type { KodiDirectoryEntry, KodiSource } from '../kodi/api/types';
import { kodiNumericId } from '../library/ids';
import { mapArtistRefs } from '../library/mappers';
import { compareKeys } from '../library/sort';
import type { Track } from '../library/types';
import { itemAlbumId, itemArtist } from '../player/now-playing';
import { displayName, isPlaylistFile } from './paths';
import type { FolderFile, FolderListing, FolderSubdir, MusicSource } from './types';

export function mapSources(sources: readonly KodiSource[]): MusicSource[] {
  return sources
    .map((source) => ({ path: source.file, label: source.label }))
    .sort((a, b) => compareKeys(a.label, b.label));
}

function mapFile(
  entry: KodiDirectoryEntry,
  tracksByFile: ReadonlyMap<string, Track> | null,
): FolderFile {
  const filename = displayName(entry.file);
  const known = tracksByFile?.get(entry.file) ?? null;
  if (known) {
    return {
      path: entry.file,
      filename,
      duration: known.duration,
      artwork: known.artwork,
      tagTitle: known.title,
      tagArtist: known.displayArtist,
      tagAlbum: known.albumTitle,
      track: known,
      songId: kodiNumericId(known.id),
      albumId: known.albumId,
      artists: [],
    };
  }
  const songId = entry.type === 'song' && typeof entry.id === 'number' ? entry.id : null;
  return {
    path: entry.file,
    filename,
    duration: entry.duration ?? 0,
    artwork: toArtworkRef(entry.thumbnail),
    tagTitle: entry.title ?? '',
    tagArtist: itemArtist(entry),
    tagAlbum: entry.album ?? '',
    track: null,
    songId,
    albumId: itemAlbumId(entry),
    artists: mapArtistRefs(entry.artistid, entry.artist),
  };
}

export function mapDirectory(
  path: string,
  entries: readonly KodiDirectoryEntry[],
  tracksByFile: ReadonlyMap<string, Track> | null,
): FolderListing {
  const dirs: FolderSubdir[] = [];
  const files: FolderFile[] = [];
  for (const entry of entries) {
    if (isPlaylistFile(entry.file)) continue;
    if (entry.filetype === 'directory') {
      dirs.push({ path: entry.file, name: displayName(entry.file) || entry.label });
    } else if (entry.filetype === 'file') {
      files.push(mapFile(entry, tracksByFile));
    }
  }
  dirs.sort((a, b) => compareKeys(a.name, b.name));
  files.sort((a, b) => compareKeys(a.filename, b.filename));
  return { path, dirs, files };
}
