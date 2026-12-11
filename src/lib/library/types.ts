import type { ArtworkRef } from '../artwork/artwork';
import type { AlbumId, ArtistId, GenreId, TrackId } from './ids';

export type AlbumSummary = {
  id: AlbumId;
  title: string;
  displayArtist: string;
  year?: number;
  artwork?: ArtworkRef;
  sortTitle: string;
  sortArtist: string;
};

export type Track = {
  id: TrackId;
  title: string;
  displayArtist: string;
  albumId: AlbumId;
  albumTitle: string;
  disc: number;
  trackNumber: number;
  duration: number;
  artwork?: ArtworkRef;
};

/** Enough of an artist to name it and link to its page. */
export type ArtistRef = { id: ArtistId; name: string };

export type AlbumDetail = AlbumSummary & {
  isCompilation: boolean;
  albumArtists: ArtistRef[];
  tracks: Track[];
  totalDuration: number;
  discCount: number;
};

export type ArtistSummary = {
  id: ArtistId;
  name: string;
  sortName: string;
  artwork?: ArtworkRef;
};

export type ArtistDetail = {
  artist: ArtistSummary;
  /** Albums whose album artists include this artist. */
  albums: AlbumSummary[];
  /** Every song the artist performs, in play order (see artistPlayOrder). */
  tracks: Track[];
};

export type GenreSummary = {
  id: GenreId;
  name: string;
};

export type ResultGroup<T> = { items: T[]; total: number };

export type SearchResults = {
  artists: ResultGroup<ArtistSummary>;
  albums: ResultGroup<AlbumSummary>;
  tracks: ResultGroup<Track>;
};
