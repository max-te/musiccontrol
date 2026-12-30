import type { ArtworkRef } from '../artwork/artwork';
import type { AlbumId } from '../library/ids';
import type { ArtistRef, Track } from '../library/types';

export type MusicSource = { path: string; label: string };

export type FolderSubdir = { path: string; name: string };

export type FolderFile = {
  path: string;
  filename: string;
  duration: number;
  artwork?: ArtworkRef;
  tagTitle: string;
  tagArtist: string;
  tagAlbum: string;
  track: Track | null;
  songId: number | null;
  albumId: AlbumId | null;
  artists: ArtistRef[];
};

export type FolderListing = {
  path: string;
  dirs: FolderSubdir[];
  files: FolderFile[];
};

export type Breadcrumb = {
  label: string;
  /** `null` represents the music sources root. */
  path: string | null;
};
