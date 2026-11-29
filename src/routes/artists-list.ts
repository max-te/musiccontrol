import type { ArtistId } from '../lib/library/ids';
import { compareKeys, firstByLetter } from '../lib/library/sort';
import type { ArtistSummary } from '../lib/library/types';

export function sortArtists(artists: readonly ArtistSummary[]): ArtistSummary[] {
  return [...artists].sort((a, b) => compareKeys(a.sortName, b.sortName));
}

export function artistLetterAnchors(sorted: readonly ArtistSummary[]): Map<string, ArtistId> {
  return firstByLetter(
    sorted,
    (artist) => artist.sortName,
    (artist) => artist.id,
  );
}

export function artistDomId(id: ArtistId): string {
  return `artist-${id.replace(/[^a-zA-Z0-9_-]/g, '-')}`;
}
