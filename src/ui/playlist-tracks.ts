export type PlaylistRow = {
  key: string;
  title: string;
  artist: string;
  duration: number;
  /** False when the song is no longer in the library: shown, but not playable. */
  available: boolean;
};
