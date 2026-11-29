import type { AlbumDetail, Track } from '../lib/library/types';

export function groupByDisc(tracks: readonly Track[]): { disc: number; tracks: Track[] }[] {
  const groups: { disc: number; tracks: Track[] }[] = [];
  for (const track of tracks) {
    const last = groups.at(-1);
    if (last && last.disc === track.disc) last.tracks.push(track);
    else groups.push({ disc: track.disc, tracks: [track] });
  }
  return groups;
}

export function trackArtistLabel(track: Track, album: AlbumDetail): string | undefined {
  return track.displayArtist && track.displayArtist !== album.displayArtist
    ? track.displayArtist
    : undefined;
}

export function randomStartIndex(count: number, random: () => number = Math.random): number {
  return count > 0 ? Math.min(count - 1, Math.floor(random() * count)) : 0;
}
