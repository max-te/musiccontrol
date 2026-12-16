import type { HelperEntry } from '../kodi/api/types';
import { mapTrack } from '../library/mappers';
import { baseName } from './names';
import type { PlaylistDetail, PlaylistEntry } from './types';

/** Keys are file plus occurrence, so they survive reorders and reloads during a drag. */
function keysOf(files: readonly string[]): string[] {
  const seen = new Map<string, number>();
  return files.map((file) => {
    const occurrence = seen.get(file) ?? 0;
    seen.set(file, occurrence + 1);
    return `${file}#${occurrence}`;
  });
}

function mapEntry({ file, song }: HelperEntry, key: string): PlaylistEntry {
  return song
    ? { kind: 'track', key, file, track: mapTrack(song) }
    : { kind: 'missing', key, file, label: baseName(file) };
}

export function mapHelperEntries(entries: readonly HelperEntry[]): PlaylistEntry[] {
  const keys = keysOf(entries.map((entry) => entry.file));
  return entries.map((entry, index) => mapEntry(entry, keys[index] ?? ''));
}

/** The rows of a read that has only reported its paths so far. */
export function pendingEntries(files: readonly string[]): PlaylistEntry[] {
  const keys = keysOf(files);
  return files.map((file, index) => ({
    kind: 'pending',
    key: keys[index] ?? '',
    file,
    label: decodeURIComponent(baseName(file)),
  }));
}

/** Replaces the entries from `offset` on with a looked-up batch, keeping their keys. */
export function fillEntries(
  entries: readonly PlaylistEntry[],
  offset: number,
  batch: readonly HelperEntry[],
): PlaylistEntry[] {
  return entries.map((entry, index) => {
    const looked = batch[index - offset];
    return looked ? mapEntry(looked, entry.key) : entry;
  });
}

/** Fills pending entries whose file a previous read already looked up, keeping their keys. */
export function withKnown(
  entries: readonly PlaylistEntry[],
  previous: readonly PlaylistEntry[],
): PlaylistEntry[] {
  const known = new Map<string, PlaylistEntry>();
  for (const entry of previous) {
    if (entry.kind !== 'pending' && !known.has(entry.file)) known.set(entry.file, entry);
  }
  return entries.map((entry) => {
    const found = entry.kind === 'pending' ? known.get(entry.file) : undefined;
    return found ? { ...found, key: entry.key } : entry;
  });
}

export function detailOf(name: string, entries: PlaylistEntry[]): PlaylistDetail {
  const tracks = entries.flatMap((entry) => (entry.kind === 'track' ? [entry.track] : []));
  const totalDuration = tracks.reduce((sum, track) => sum + track.duration, 0);
  return { name, entries, tracks, totalDuration };
}

export function toDetail(name: string, entries: readonly HelperEntry[]): PlaylistDetail {
  return detailOf(name, mapHelperEntries(entries));
}
