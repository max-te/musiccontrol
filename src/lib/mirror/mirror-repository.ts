import { toAlbumDetail } from '../library/album-detail';
import { artistPlayOrder } from '../library/artist-detail';
import type { AlbumId, ArtistId, GenreId, TrackId } from '../library/ids';
import {
  AlbumNotFoundError,
  ArtistNotFoundError,
  GenreNotFoundError,
  type LibraryRepository,
} from '../library/repository';
import { compareKeys } from '../library/sort';
import type {
  AlbumDetail,
  AlbumSummary,
  ArtistDetail,
  ArtistRef,
  ArtistSummary,
  GenreSummary,
  SearchResults,
  Track,
} from '../library/types';
import { SearchIndex } from './search-index';
import type { MirrorAlbum, MirrorRecords, MirrorSong, TrackFiles } from './types';

function append<K, V>(map: Map<K, V[]>, key: K, value: V): void {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}

const byTitle = (a: AlbumSummary, b: AlbumSummary) =>
  compareKeys(a.sortTitle, b.sortTitle) || compareKeys(a.sortArtist, b.sortArtist);

/** Answers every library question from an in-memory copy of the mirror (spec §5.2). */
export class MirrorRepository implements LibraryRepository, TrackFiles {
  readonly #albums: MirrorAlbum[];
  readonly #artists: ArtistSummary[];
  readonly #genres: GenreSummary[];
  readonly #albumById = new Map<AlbumId, MirrorAlbum>();
  readonly #artistById = new Map<ArtistId, ArtistSummary>();
  readonly #genreById = new Map<GenreId, GenreSummary>();
  readonly #songsByAlbum = new Map<AlbumId, MirrorSong[]>();
  /** Songs where the artist is a song artist or an album artist (Kodi's artistid filter). */
  readonly #songsByArtist = new Map<ArtistId, MirrorSong[]>();
  readonly #albumsByArtist = new Map<ArtistId, MirrorAlbum[]>();
  readonly #albumsByGenre = new Map<GenreId, MirrorAlbum[]>();
  readonly #songById = new Map<TrackId, MirrorSong>();
  readonly #songByFile = new Map<string, MirrorSong>();
  readonly #search: SearchIndex;

  constructor(records: MirrorRecords) {
    this.#albums = [...records.albums].sort(byTitle);
    this.#artists = [...records.artists].sort((a, b) => compareKeys(a.sortName, b.sortName));
    this.#genres = [...records.genres].sort((a, b) => compareKeys(a.name, b.name));
    for (const artist of this.#artists) this.#artistById.set(artist.id, artist);
    for (const genre of this.#genres) this.#genreById.set(genre.id, genre);
    for (const album of this.#albums) {
      this.#albumById.set(album.id, album);
      for (const artistId of album.artistIds) append(this.#albumsByArtist, artistId, album);
      for (const genreId of album.genreIds) append(this.#albumsByGenre, genreId, album);
    }
    for (const song of records.songs) {
      this.#songById.set(song.id, song);
      append(this.#songsByAlbum, song.albumId, song);
      const artistIds = new Set(song.artistIds);
      for (const id of this.#albumById.get(song.albumId)?.artistIds ?? []) artistIds.add(id);
      for (const id of artistIds) append(this.#songsByArtist, id, song);
      if (!this.#songByFile.has(song.file)) this.#songByFile.set(song.file, song);
    }
    this.#search = new SearchIndex({
      artists: this.#artists,
      albums: this.#albums,
      songs: records.songs,
    });
  }

  async getAlbums(): Promise<AlbumSummary[]> {
    return [...this.#albums];
  }

  async getAlbum(id: AlbumId): Promise<AlbumDetail> {
    const album = this.#albumById.get(id);
    if (!album) throw new AlbumNotFoundError(id);
    const albumArtists = album.artistIds.flatMap((artistId) => {
      const artist = this.#artistById.get(artistId);
      return artist ? [{ id: artist.id, name: artist.name }] : [];
    });
    return toAlbumDetail(
      album,
      album.isCompilation,
      albumArtists,
      this.#songsByAlbum.get(id) ?? [],
    );
  }

  async getArtists(): Promise<ArtistSummary[]> {
    return [...this.#artists];
  }

  async getArtist(id: ArtistId): Promise<ArtistDetail> {
    const artist = this.#artistById.get(id);
    if (!artist) throw new ArtistNotFoundError(id);
    return {
      artist,
      albums: [...(this.#albumsByArtist.get(id) ?? [])],
      tracks: artistPlayOrder(this.#songsByArtist.get(id) ?? []),
    };
  }

  async getTrackArtists(id: TrackId): Promise<ArtistRef[]> {
    const song = this.#songById.get(id);
    if (!song) return [];
    return song.artistIds.flatMap((artistId) => {
      const artist = this.#artistById.get(artistId);
      return artist ? [{ id: artist.id, name: artist.name }] : [];
    });
  }

  async getTrackFile(id: TrackId): Promise<string | null> {
    return this.#songById.get(id)?.file ?? null;
  }

  async getGenres(): Promise<GenreSummary[]> {
    return [...this.#genres];
  }

  async getGenreAlbums(id: GenreId): Promise<{ genre: GenreSummary; albums: AlbumSummary[] }> {
    const genre = this.#genreById.get(id);
    if (!genre) throw new GenreNotFoundError(id);
    return { genre, albums: [...(this.#albumsByGenre.get(id) ?? [])] };
  }

  async search(query: string): Promise<SearchResults> {
    return this.#search.search(query);
  }

  /** Keeps the first song when several share a file. */
  tracksByFile(): ReadonlyMap<string, Track> {
    return this.#songByFile;
  }
}
