export type KodiTime = { hours: number; minutes: number; seconds: number; milliseconds: number };

export function toKodiTime(totalSeconds: number): KodiTime {
  const whole = Math.max(0, Math.floor(totalSeconds));
  return {
    hours: Math.floor(whole / 3600),
    minutes: Math.floor((whole % 3600) / 60),
    seconds: whole % 60,
    milliseconds: Math.round((Math.max(0, totalSeconds) - whole) * 1000),
  };
}

export function fromKodiTime(time: KodiTime): number {
  return time.hours * 3600 + time.minutes * 60 + time.seconds + time.milliseconds / 1000;
}

export const AUDIO_PLAYLIST_ID = 0;
export const MUSICCONTROL_ADDON_ID = 'webinterface.musiccontrol';
export const MUSIC_PLAYLIST_DIR = 'special://profile/playlists/music/';

export type KodiFileEntry = { file: string; filetype: 'file' | 'directory'; label: string };

export type KodiSource = { file: string; label: string };

export type KodiDirectoryEntry = KodiFileEntry & {
  id?: number;
  type?: string;
  title?: string;
  displayartist?: string;
  artist?: string[];
  artistid?: number[];
  album?: string;
  albumid?: number;
  duration?: number;
  thumbnail?: string;
};

export type KodiPlaylistItemRef = { songid: number } | { file: string };

export type HelperErrorCode =
  | 'not_found'
  | 'exists'
  | 'invalid_name'
  | 'unknown_song'
  | 'bad_position'
  | 'failed';
export type HelperEntry = { file: string; song: KodiSong | null };
export type HelperReply =
  | {
      request: string;
      ok: true;
      changed: string[];
      entries?: HelperEntry[];
      files?: string[];
      added?: number;
    }
  | { request: string; ok: false; error: HelperErrorCode };
/**
 * Sent before the reply. `read` sends all `files` first, then each batch of looked-up `entries`.
 * `look_up` sends only the batches.
 */
export type HelperProgress = {
  request: string;
  ok: true;
  partial: true;
  changed: [];
  files?: string[];
  offset?: number;
  entries?: HelperEntry[];
};

export type TagContainer = 'mp3' | 'flac' | 'm4a' | 'ogg' | 'opus' | 'wav' | 'unknown';
export type TagIssue =
  | 'missing_title'
  | 'missing_artist'
  | 'missing_album'
  | 'no_tags'
  | 'unsupported_format'
  | 'unreadable'
  | 'read_error'
  | 'excluded_from_scan'
  | 'nomedia'
  | 'not_in_library_path';
export type TagFields = {
  title: string | null;
  artist: string | null;
  albumArtist: string | null;
  album: string | null;
  track: string | null;
  disc: string | null;
  year: string | null;
  genre: string | null;
};
export type TagReport = {
  file: string;
  status: 'ok' | 'unreadable' | 'unsupported' | 'error';
  container: TagContainer;
  tagFormats: string[];
  tags: TagFields;
  presentKeys: string[];
  issues: TagIssue[];
  truncated: boolean;
  hasArtwork: boolean;
};
export type FolderExclusionReason = 'excluded_from_scan' | 'nomedia' | 'not_in_library_path';
export type FolderCheckReply = {
  request: string;
  ok: true;
  folder: string;
  reason: FolderExclusionReason | null;
};
export type TagErrorCode = 'invalid_request' | 'failed';
export type TagReply =
  | { request: string; ok: true; results: TagReport[] }
  | { request: string; ok: false; error: TagErrorCode };
export type TagProgress = {
  request: string;
  ok: true;
  partial: true;
  offset: number;
  results: TagReport[];
};

export type KodiRepeat = 'off' | 'one' | 'all';

export type KodiAlbum = {
  albumid: number;
  label: string;
  title: string;
  displayartist: string;
  year: number;
  thumbnail: string;
  compilation: boolean;
  /** Album artist ids (not song artists); only present when requested. */
  artistid?: number[];
  /** Album artist names, parallel to artistid; only present when requested. */
  artist?: string[];
  /** Only present when requested. */
  playcount?: number;
  /** Kodi date-time string, empty when never played; only present when requested. */
  lastplayed?: string;
  /** Only present when requested. */
  releasetype?: 'album' | 'single';
};

export type KodiArtist = {
  artistid: number;
  artist: string;
  label: string;
  thumbnail: string;
};

export type KodiGenre = {
  genreid: number;
  label: string;
  title: string;
};

/** One page of a filtered list plus the total number of matches. */
export type KodiPage<T> = { items: T[]; total: number };

export type KodiSong = {
  songid: number;
  label: string;
  title: string;
  displayartist: string;
  albumid: number;
  album: string;
  track: number;
  disc: number;
  duration: number;
  thumbnail: string;
};

/** A song with what the library mirror needs: its file, song artists and genres. */
export type KodiLinkedSong = KodiSong & { file: string; artistid: number[]; genreid: number[] };

export type KodiSongArtists = { artist?: string[]; artistid?: number[] };

export type KodiLibraryCounts = { songs: number; albums: number; artists: number };

export type KodiActivePlayer = {
  playerid: number;
  playertype: string;
  type: 'audio' | 'video' | 'picture';
};

export type KodiPlayerItem = {
  id?: number;
  type: string;
  label: string;
  title?: string;
  displayartist?: string;
  artist?: string[];
  /** Song artist ids, parallel to artist; absent for items outside the library. */
  artistid?: number[];
  album?: string;
  albumid?: number;
  duration?: number;
  thumbnail?: string;
  file?: string;
};

/** Playlist.GetItems returns the same item shape as Player.GetItem. */
export type KodiPlaylistItem = KodiPlayerItem;

export type KodiPlayerProperties = {
  speed: number;
  time: KodiTime;
  totaltime: KodiTime;
  position: number;
  shuffled: boolean;
  repeat: KodiRepeat;
  playlistid: number;
  partymode: boolean;
};

export type KodiApplicationProperties = { volume: number; muted: boolean };

type PlayerRef = { playerid: number; speed: number };
type ItemRef = { id?: number; type: string };

export type KodiNotifications = {
  'Player.OnPlay': { item: ItemRef; player: PlayerRef };
  'Player.OnResume': { item: ItemRef; player: PlayerRef };
  'Player.OnAVStart': { item: ItemRef; player: PlayerRef };
  'Player.OnPause': { item: ItemRef; player: PlayerRef };
  'Player.OnStop': { end: boolean; item: ItemRef };
  'Player.OnSeek': { item: ItemRef; player: PlayerRef & { time: KodiTime; seekoffset: KodiTime } };
  'Player.OnPropertyChanged': {
    player: { playerid: number };
    property: { shuffled?: boolean; repeat?: KodiRepeat; partymode?: boolean };
  };
  'Playlist.OnAdd': { item: ItemRef; playlistid: number; position: number };
  'Playlist.OnRemove': { playlistid: number; position: number };
  'Playlist.OnClear': { playlistid: number };
  'Application.OnVolumeChanged': { volume: number; muted: boolean };
  'AudioLibrary.OnScanStarted': null;
  'AudioLibrary.OnScanFinished': null;
  'AudioLibrary.OnCleanStarted': null;
  'AudioLibrary.OnCleanFinished': null;
  'Other.playlists': HelperReply | HelperProgress;
  'Other.tags': TagReply | TagProgress | FolderCheckReply;
};

export type KodiNotificationName = keyof KodiNotifications;
