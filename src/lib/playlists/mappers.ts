import type { HelperEntry } from '../kodi/api/types';
import { mapTrack } from '../library/mappers';
import { baseName } from './names';
import type { PlaylistDetail, PlaylistEntry } from './types';

export function mapHelperEntries(entries: readonly HelperEntry[]): PlaylistEntry[] {
  return entries.map(({ file, song }, position): PlaylistEntry => {
    const key = `${position}:${file}`;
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
