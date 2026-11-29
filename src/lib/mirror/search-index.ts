import uFuzzy from '@leeoniya/ufuzzy';
import { SEARCH_LIMIT } from '../library/repository';
import { compareKeys, foldText, sortKey } from '../library/sort';
import type { ArtistSummary, ResultGroup, SearchResults } from '../library/types';
import type { MirrorAlbum, MirrorSong } from './types';

/** Queries with up to this many terms are ranked; longer ones are only filtered (uFuzzy permutes terms). */
export const RANKED_TERMS = 3;
/** Shorter terms must match exactly; "ab" with one typo would match nearly everything. */
const TYPO_MIN_LENGTH = 4;
const SEARCHABLE = /[a-z0-9]/;

const fuzzy = new uFuzzy({
  intraMode: 1,
  intraRules: (term) => {
    const typo: 0 | 1 = term.length >= TYPO_MIN_LENGTH ? 1 : 0;
    return {
      intraSlice: [1, Number.POSITIVE_INFINITY] as [number, number],
      intraIns: typo,
      intraSub: typo,
      intraTrn: typo,
      intraDel: typo,
    };
  },
  compare: compareKeys,
});

type Group<T> = { items: T[]; haystack: string[] };
type Groups = {
  artists: Group<ArtistSummary>;
  albums: Group<MirrorAlbum>;
  songs: Group<MirrorSong>;
};

/** Items in collation order plus their folded search texts, so unranked matches come out alphabetical. */
function group<T>(
  items: readonly T[],
  key: (item: T) => string,
  text: (item: T) => string,
): Group<T> {
  const sorted = items
    .map((item) => ({ item, key: key(item) }))
    .sort((a, b) => compareKeys(a.key, b.key))
    .map((entry) => entry.item);
  return { items: sorted, haystack: sorted.map((item) => foldText(text(item))) };
}

function find<T>(target: Group<T>, needle: string, limit: number): ResultGroup<T> {
  const [idxs, info, order] = fuzzy.search(target.haystack, needle, RANKED_TERMS);
  if (!idxs) return { items: [], total: 0 };
  if (info && order) {
    return {
      items: order.slice(0, limit).map((i) => target.items[info.idx[i]!]!),
      total: order.length,
    };
  }
  const sorted = [...idxs].sort((a, b) => a - b);
  return { items: sorted.slice(0, limit).map((i) => target.items[i]!), total: sorted.length };
}

const empty = <T>(): ResultGroup<T> => ({ items: [], total: 0 });

/** uFuzzy search over the mirror; haystacks are built on the first search. */
export class SearchIndex {
  readonly #records: {
    artists: readonly ArtistSummary[];
    albums: readonly MirrorAlbum[];
    songs: readonly MirrorSong[];
  };
  #groups: Groups | null = null;

  constructor(records: {
    artists: readonly ArtistSummary[];
    albums: readonly MirrorAlbum[];
    songs: readonly MirrorSong[];
  }) {
    this.#records = records;
  }

  search(query: string, limit: number = SEARCH_LIMIT): SearchResults {
    const needle = foldText(query).trim();
    if (!SEARCHABLE.test(needle)) return { artists: empty(), albums: empty(), tracks: empty() };
    const groups = (this.#groups ??= this.#build());
    return {
      artists: find(groups.artists, needle, limit),
      albums: find(groups.albums, needle, limit),
      tracks: find(groups.songs, needle, limit),
    };
  }

  #build(): Groups {
    const { artists, albums, songs } = this.#records;
    return {
      artists: group(
        artists,
        (artist) => artist.sortName,
        (artist) => artist.name,
      ),
      // Title first: uFuzzy ranks earlier matches higher.
      albums: group(
        albums,
        (album) => `${album.sortTitle} ${album.sortArtist}`,
        (album) => `${album.title} · ${album.displayArtist}`,
      ),
      songs: group(
        songs,
        (song) => `${sortKey(song.title)} ${sortKey(song.displayArtist)}`,
        (song) => `${song.title} · ${song.displayArtist} · ${song.albumTitle}`,
      ),
    };
  }
}
