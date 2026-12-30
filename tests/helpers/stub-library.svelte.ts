import { vi } from 'vitest';
import type { AlbumId, ArtistId, GenreId, TrackId } from '../../src/lib/library/ids';
import type {
  AlbumDetail,
  AlbumSummary,
  ArtistDetail,
  ArtistRef,
  ArtistSummary,
  GenreSummary,
  SearchResults,
} from '../../src/lib/library/types';
import type { MirrorSyncStatus } from '../../src/lib/mirror/mirror-sync.svelte';

/** Reactive stand-in for FallbackRepository. */
export class StubLibrary {
  source = $state<'live' | 'mirror'>('live');
  getAlbums = vi.fn(async (): Promise<AlbumSummary[]> => []);
  getArtists = vi.fn(async (): Promise<ArtistSummary[]> => []);
  getGenres = vi.fn(async (): Promise<GenreSummary[]> => []);
  getAlbum = vi.fn(async (_id: AlbumId): Promise<AlbumDetail> => {
    throw new Error('getAlbum is not stubbed');
  });
  getArtist = vi.fn(async (_id: ArtistId): Promise<ArtistDetail> => {
    throw new Error('getArtist is not stubbed');
  });
  getTrackArtists = vi.fn(async (_id: TrackId): Promise<ArtistRef[]> => []);
  getTrackFile = vi.fn(async (_id: TrackId): Promise<string | null> => null);
  getGenreAlbums = vi.fn(
    async (_id: GenreId): Promise<{ genre: GenreSummary; albums: AlbumSummary[] }> => {
      throw new Error('getGenreAlbums is not stubbed');
    },
  );
  search = vi.fn(async (_query: string): Promise<SearchResults> => ({
    artists: { items: [], total: 0 },
    albums: { items: [], total: 0 },
    tracks: { items: [], total: 0 },
  }));
}

/** Reactive stand-in for MirrorSync. */
export class StubMirror {
  status = $state<MirrorSyncStatus>('idle');
}
