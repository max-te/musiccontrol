import type { HelperEntry } from '../kodi/api/types';
import { mapTrack } from '../library/mappers';
import { baseName } from './names';
import type { PlaylistDetail, PlaylistEntry } from './types';

/** Keys are file plus occurrence, so they survive reorders and reloads during a drag. */
export function mapHelperEntries(entries: readonly HelperEntry[]): PlaylistEntry[] {
  const seen = new Map<string, number>();
  return entries.map(({ file, song }): PlaylistEntry => {
    const occurrence = seen.get(file) ?? 0;
    seen.set(file, occurrence + 1);
    const key = `${file}#${occurrence}`;
    return song
      ? { kind: 'track', key, file, track: mapTrack(song) }
      : { kind: 'missing', key, file, label: baseName(file) };
  });
}

export function toDetail(name: string, entries: readonly HelperEntry[]): PlaylistDetail {
  const mapped = mapHelperEntries(entries);
  const tracks = mapped.flatMap((entry) => (entry.kind === 'track' ? [entry.track] : []));
  const totalDuration = tracks.reduce((sum, track) => sum + track.duration, 0);
  return { name, entries: mapped, tracks, totalDuration };
}
