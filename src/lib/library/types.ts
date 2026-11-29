import type { ArtworkRef } from '../artwork/artwork';
import type { AlbumId, TrackId } from './ids';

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
  disc: number;
  trackNumber: number;
  duration: number;
  artwork?: ArtworkRef;
};

export type AlbumDetail = AlbumSummary & {
  isCompilation: boolean;
  tracks: Track[];
  totalDuration: number;
  discCount: number;
};
