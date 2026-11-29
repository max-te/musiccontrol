import { AlbumNotFoundError, type LibraryRepository } from '../library/repository';
import type { Track } from '../library/types';
import type { PlaybackService } from './playback-service';

/** Plays a song found outside its album page (search, "Appears on") so the album continues after it. */
export async function playInAlbum(
  library: Pick<LibraryRepository, 'getAlbum'>,
  playback: Pick<PlaybackService, 'playTracks'>,
  track: Track,
): Promise<void> {
  let album;
  try {
    album = await library.getAlbum(track.albumId);
  } catch (error) {
    // A song without an album tag sits in a "single" album that Kodi leaves out of GetAlbums.
    if (!(error instanceof AlbumNotFoundError)) throw error;
    return playback.playTracks([track], 0);
  }
  const index = album.tracks.findIndex((candidate) => candidate.id === track.id);
  if (index >= 0) await playback.playTracks(album.tracks, index);
  else await playback.playTracks([track], 0);
}
