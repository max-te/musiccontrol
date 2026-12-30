import { KodiRpcError } from '../rpc/errors';
import type { RpcCaller } from '../rpc/types';
import {
  AUDIO_PLAYLIST_ID,
  MUSIC_PLAYLIST_DIR,
  toKodiTime,
  type KodiActivePlayer,
  type KodiAlbum,
  type KodiApplicationProperties,
  type KodiDirectoryEntry,
  type KodiFileEntry,
  type KodiArtist,
  type KodiGenre,
  type KodiLibraryCounts,
  type KodiLinkedSong,
  type KodiNotificationName,
  type KodiNotifications,
  type KodiPage,
  type KodiPlayerItem,
  type KodiPlayerProperties,
  type KodiPlaylistItem,
  type KodiPlaylistItemRef,
  type KodiRepeat,
  type KodiSong,
  type KodiSongArtists,
  type KodiSource,
} from './types';

const ALBUM_PROPERTIES = ['title', 'displayartist', 'year', 'thumbnail', 'compilation', 'artistid'];
export const SONG_PROPERTIES = [
  'title',
  'displayartist',
  'albumid',
  'album',
  'track',
  'disc',
  'duration',
  'thumbnail',
];
const ARTIST_PROPERTIES = ['thumbnail'];
const ARTIST_SORT = { method: 'artist', ignorearticle: true };
/**
 * AudioLibrary.GetProperties fields that change when the music library changes (Kodi 21).
 * `songsmodified` is deliberately absent: playback moves it (play count, last played), which the
 * mirror does not store. Real changes also move `librarylastupdated`, `albumsmodified` and
 * `artistsmodified`.
 */
export const LIBRARY_STAMPS: readonly string[] = [
  'librarylastupdated',
  'librarylastcleaned',
  'artistlinksupdated',
  'songslastadded',
  'albumslastadded',
  'artistslastadded',
  'genreslastadded',
  'albumsmodified',
  'artistsmodified',
];
/** `end: 0` means "no limit" to Kodi, so counting asks for one item and reads the total. */
const COUNT_LIMITS = { start: 0, end: 1 };
const TITLE_SORT = { method: 'title', ignorearticle: true };

type ListResult = { limits?: { total: number } };

function contains(field: string, value: string) {
  return { field, operator: 'contains', value };
}

function page<T>(items: T[] | undefined, result: ListResult): KodiPage<T> {
  const list = items ?? [];
  return { items: list, total: result.limits?.total ?? list.length };
}
export const FOLDER_FILE_PROPERTIES: readonly string[] = [
  'title',
  'displayartist',
  'artist',
  'artistid',
  'album',
  'albumid',
  'duration',
  'thumbnail',
];
const PLAYER_ITEM_PROPERTIES = [...FOLDER_FILE_PROPERTIES, 'file'];
const PLAYER_PROPERTIES = [
  'speed',
  'time',
  'totaltime',
  'position',
  'shuffled',
  'repeat',
  'playlistid',
  'partymode',
];

export class KodiApi {
  readonly #rpc: RpcCaller;

  constructor(rpc: RpcCaller) {
    this.#rpc = rpc;
  }

  on<N extends KodiNotificationName>(
    name: N,
    handler: (data: KodiNotifications[N], sender?: string) => void,
  ): () => void {
    return this.#rpc.on(name, handler as (data: unknown, sender?: string) => void);
  }

  // --- library ---
  async getLibraryStamps(): Promise<Record<string, string>> {
    const result = await this.#rpc.call<Record<string, string | undefined>>(
      'AudioLibrary.GetProperties',
      {
        properties: [...LIBRARY_STAMPS],
      },
    );
    return Object.fromEntries(LIBRARY_STAMPS.map((name) => [name, String(result[name] ?? '')]));
  }

  async countLibrary(): Promise<KodiLibraryCounts> {
    const [songs, albums, artists] = await Promise.all([
      this.#rpc.call<ListResult>('AudioLibrary.GetSongs', { limits: COUNT_LIMITS }),
      this.#rpc.call<ListResult>('AudioLibrary.GetAlbums', { limits: COUNT_LIMITS }),
      this.#rpc.call<ListResult>('AudioLibrary.GetArtists', {
        albumartistsonly: false,
        limits: COUNT_LIMITS,
      }),
    ]);
    return {
      songs: songs.limits?.total ?? 0,
      albums: albums.limits?.total ?? 0,
      artists: artists.limits?.total ?? 0,
    };
  }

  /** Songs `start`..`end` (exclusive) in song-id order, with their file and artist and genre links. */
  async getSongsPage(start: number, end: number): Promise<KodiPage<KodiLinkedSong>> {
    const result = await this.#rpc.call<{ songs?: KodiLinkedSong[] } & ListResult>(
      'AudioLibrary.GetSongs',
      {
        properties: [...SONG_PROPERTIES, 'file', 'artistid', 'genreid'],
        sort: { method: 'none' },
        limits: { start, end },
      },
    );
    return page(result.songs, result);
  }

  async getAlbums(): Promise<KodiAlbum[]> {
    const result = await this.#rpc.call<{ albums?: KodiAlbum[] }>('AudioLibrary.GetAlbums', {
      properties: ALBUM_PROPERTIES,
      sort: { method: 'title', ignorearticle: true },
    });
    return result.albums ?? [];
  }

  async getAlbumDetails(albumid: number): Promise<KodiAlbum> {
    const result = await this.#rpc.call<{ albumdetails: KodiAlbum }>(
      'AudioLibrary.GetAlbumDetails',
      {
        albumid,
        properties: [...ALBUM_PROPERTIES, 'artist'],
      },
    );
    return result.albumdetails;
  }

  async getAlbumSongs(albumid: number): Promise<KodiSong[]> {
    const result = await this.#rpc.call<{ songs?: KodiSong[] }>('AudioLibrary.GetSongs', {
      filter: { albumid },
      properties: SONG_PROPERTIES,
      sort: { method: 'track' },
    });
    return result.songs ?? [];
  }

  /** Song artists with their library ids, which playlist items do not carry. */
  async getSongArtists(songid: number): Promise<KodiSongArtists> {
    const result = await this.#rpc.call<{ songdetails?: KodiSongArtists }>(
      'AudioLibrary.GetSongDetails',
      { songid, properties: ['artist', 'artistid'] },
    );
    return result.songdetails ?? {};
  }

  /** File path for a library song, used to link track menus back to their containing folder. */
  async getSongFile(songid: number): Promise<string | null> {
    const result = await this.#rpc.call<{ songdetails?: { file?: string } }>(
      'AudioLibrary.GetSongDetails',
      { songid, properties: ['file'] },
    );
    return result.songdetails?.file || null;
  }

  async getArtists(): Promise<KodiArtist[]> {
    const result = await this.#rpc.call<{ artists?: KodiArtist[] }>('AudioLibrary.GetArtists', {
      albumartistsonly: false,
      properties: ARTIST_PROPERTIES,
      sort: ARTIST_SORT,
    });
    return result.artists ?? [];
  }

  async getArtistDetails(artistid: number): Promise<KodiArtist> {
    const result = await this.#rpc.call<{ artistdetails: KodiArtist }>(
      'AudioLibrary.GetArtistDetails',
      { artistid, properties: ARTIST_PROPERTIES },
    );
    return result.artistdetails;
  }

  /**
   * Albums where the artist is album artist OR performs at least one song.
   * Kodi's artistid filter ignores includesingles, so this method drops singles itself.
   */
  async getAlbumsByArtist(artistid: number): Promise<KodiAlbum[]> {
    const result = await this.#rpc.call<{ albums?: KodiAlbum[] }>('AudioLibrary.GetAlbums', {
      filter: { artistid },
      properties: [...ALBUM_PROPERTIES, 'releasetype'],
    });
    return (result.albums ?? []).filter((album) => album.releasetype !== 'single');
  }

  async getSongsByArtist(artistid: number): Promise<KodiSong[]> {
    const result = await this.#rpc.call<{ songs?: KodiSong[] }>('AudioLibrary.GetSongs', {
      filter: { artistid },
      properties: SONG_PROPERTIES,
    });
    return result.songs ?? [];
  }

  async getGenres(): Promise<KodiGenre[]> {
    const result = await this.#rpc.call<{ genres?: KodiGenre[] }>('AudioLibrary.GetGenres', {
      properties: ['title'],
      sort: { method: 'title' },
    });
    return result.genres ?? [];
  }

  async getAlbumsByGenre(genreid: number): Promise<KodiAlbum[]> {
    const result = await this.#rpc.call<{ albums?: KodiAlbum[] }>('AudioLibrary.GetAlbums', {
      filter: { genreid },
      properties: ALBUM_PROPERTIES,
      sort: TITLE_SORT,
    });
    return result.albums ?? [];
  }

  async getRecentlyPlayedAlbums(limit: number): Promise<KodiAlbum[]> {
    const result = await this.#rpc.call<{ albums?: KodiAlbum[] }>(
      'AudioLibrary.GetRecentlyPlayedAlbums',
      { properties: [...ALBUM_PROPERTIES, 'lastplayed'], limits: { start: 0, end: limit } },
    );
    return result.albums ?? [];
  }

  async getRecentlyAddedAlbums(limit: number): Promise<KodiAlbum[]> {
    const result = await this.#rpc.call<{ albums?: KodiAlbum[] }>(
      'AudioLibrary.GetRecentlyAddedAlbums',
      { properties: ALBUM_PROPERTIES, limits: { start: 0, end: limit } },
    );
    return result.albums ?? [];
  }

  async getMostPlayedAlbums(limit: number): Promise<KodiAlbum[]> {
    const result = await this.#rpc.call<{ albums?: KodiAlbum[] }>('AudioLibrary.GetAlbums', {
      properties: [...ALBUM_PROPERTIES, 'playcount'],
      sort: { method: 'playcount', order: 'descending' },
      limits: { start: 0, end: limit },
    });
    return result.albums ?? [];
  }

  async getRandomAlbums(limit: number): Promise<KodiAlbum[]> {
    const result = await this.#rpc.call<{ albums?: KodiAlbum[] }>('AudioLibrary.GetAlbums', {
      properties: ALBUM_PROPERTIES,
      sort: { method: 'random' },
      limits: { start: 0, end: limit },
    });
    return result.albums ?? [];
  }

  async searchArtists(text: string, limit: number): Promise<KodiPage<KodiArtist>> {
    const result = await this.#rpc.call<{ artists?: KodiArtist[] } & ListResult>(
      'AudioLibrary.GetArtists',
      {
        albumartistsonly: false,
        properties: ARTIST_PROPERTIES,
        sort: ARTIST_SORT,
        filter: contains('artist', text),
        limits: { start: 0, end: limit },
      },
    );
    return page(result.artists, result);
  }

  /** Matches the album title only; artist hits come from searchArtists. */
  async searchAlbums(text: string, limit: number): Promise<KodiPage<KodiAlbum>> {
    const result = await this.#rpc.call<{ albums?: KodiAlbum[] } & ListResult>(
      'AudioLibrary.GetAlbums',
      {
        properties: ALBUM_PROPERTIES,
        sort: TITLE_SORT,
        filter: contains('album', text),
        limits: { start: 0, end: limit },
      },
    );
    return page(result.albums, result);
  }

  async searchSongs(text: string, limit: number): Promise<KodiPage<KodiSong>> {
    const result = await this.#rpc.call<{ songs?: KodiSong[] } & ListResult>(
      'AudioLibrary.GetSongs',
      {
        properties: SONG_PROPERTIES,
        sort: TITLE_SORT,
        filter: contains('title', text),
        limits: { start: 0, end: limit },
      },
    );
    return page(result.songs, result);
  }

  async isScanningMusic(): Promise<boolean> {
    const result = await this.#rpc.call<Record<string, boolean>>('XBMC.GetInfoBooleans', {
      booleans: ['Library.IsScanningMusic'],
    });
    return result['Library.IsScanningMusic'] === true;
  }

  /**
   * Scans every folder in Kodi's music database and its subfolders. Kodi skips sources that were
   * never scanned. Send only one request, because Kodi cancels a running scan when it receives
   * another scan request.
   */
  scanAudioLibrary(): Promise<unknown> {
    return this.#rpc.call('AudioLibrary.Scan', { showdialogs: false });
  }

  cleanAudioLibrary(): Promise<unknown> {
    return this.#rpc.call('AudioLibrary.Clean', { showdialogs: false });
  }

  // --- player state ---
  async getAudioPlayerId(): Promise<number | null> {
    const players = await this.#rpc.call<KodiActivePlayer[]>('Player.GetActivePlayers');
    return players.find((player) => player.type === 'audio')?.playerid ?? null;
  }

  async getPlayerItem(playerid: number): Promise<KodiPlayerItem> {
    const result = await this.#rpc.call<{ item: KodiPlayerItem }>('Player.GetItem', {
      playerid,
      properties: PLAYER_ITEM_PROPERTIES,
    });
    return result.item;
  }

  getPlayerProperties(playerid: number): Promise<KodiPlayerProperties> {
    return this.#rpc.call<KodiPlayerProperties>('Player.GetProperties', {
      playerid,
      properties: PLAYER_PROPERTIES,
    });
  }

  getApplicationProperties(): Promise<KodiApplicationProperties> {
    return this.#rpc.call<KodiApplicationProperties>('Application.GetProperties', {
      properties: ['volume', 'muted'],
    });
  }

  // --- player control ---
  playPause(playerid: number): Promise<unknown> {
    return this.#rpc.call('Player.PlayPause', { playerid });
  }

  goTo(playerid: number, to: 'next' | 'previous'): Promise<unknown> {
    return this.#rpc.call('Player.GoTo', { playerid, to });
  }

  seek(playerid: number, seconds: number): Promise<unknown> {
    return this.#rpc.call('Player.Seek', { playerid, value: { time: toKodiTime(seconds) } });
  }

  setShuffle(playerid: number, shuffle: boolean): Promise<unknown> {
    return this.#rpc.call('Player.SetShuffle', { playerid, shuffle });
  }

  setRepeat(playerid: number, repeat: KodiRepeat): Promise<unknown> {
    return this.#rpc.call('Player.SetRepeat', { playerid, repeat });
  }

  goToIndex(playerid: number, index: number): Promise<unknown> {
    return this.#rpc.call('Player.GoTo', { playerid, to: index });
  }

  stop(playerid: number): Promise<unknown> {
    return this.#rpc.call('Player.Stop', { playerid });
  }

  /** Kodi picks random songs from the whole library and keeps refilling the music playlist. */
  startPartyMode(): Promise<unknown> {
    return this.#rpc.call('Player.Open', { item: { partymode: 'music' } });
  }

  setPartyMode(playerid: number, on: boolean): Promise<unknown> {
    return this.#rpc.call('Player.SetPartymode', { playerid, partymode: on });
  }

  // --- playlist ---
  playlistClear(): Promise<unknown> {
    return this.#rpc.call('Playlist.Clear', { playlistid: AUDIO_PLAYLIST_ID });
  }

  playlistAddSongs(songids: readonly number[]): Promise<unknown> {
    return this.playlistAddItems(songids.map((songid) => ({ songid })));
  }

  playlistAddItems(items: readonly KodiPlaylistItemRef[]): Promise<unknown> {
    return this.#rpc.call('Playlist.Add', {
      playlistid: AUDIO_PLAYLIST_ID,
      item: [...items],
    });
  }

  async playlistGetItems(): Promise<KodiPlaylistItem[]> {
    const result = await this.#rpc.call<{ items?: KodiPlaylistItem[] }>('Playlist.GetItems', {
      playlistid: AUDIO_PLAYLIST_ID,
      properties: PLAYER_ITEM_PROPERTIES,
    });
    return result.items ?? [];
  }

  async playlistSize(): Promise<number> {
    const result = await this.#rpc.call<{ size: number }>('Playlist.GetProperties', {
      playlistid: AUDIO_PLAYLIST_ID,
      properties: ['size'],
    });
    return result.size;
  }

  playlistInsert(position: number, songids: readonly number[]): Promise<unknown> {
    return this.playlistInsertItems(
      position,
      songids.map((songid) => ({ songid })),
    );
  }

  playlistInsertItems(position: number, items: readonly KodiPlaylistItemRef[]): Promise<unknown> {
    return this.#rpc.call('Playlist.Insert', {
      playlistid: AUDIO_PLAYLIST_ID,
      position,
      item: [...items],
    });
  }

  playlistRemove(position: number): Promise<unknown> {
    return this.#rpc.call('Playlist.Remove', { playlistid: AUDIO_PLAYLIST_ID, position });
  }

  playlistSwap(a: number, b: number): Promise<unknown> {
    return this.#rpc.call('Playlist.Swap', {
      playlistid: AUDIO_PLAYLIST_ID,
      position1: a,
      position2: b,
    });
  }

  /** Always sends `shuffled`: without it Kodi keeps the shuffle state of the previous playback. */
  openPlaylist(position: number, shuffled: boolean): Promise<unknown> {
    return this.#rpc.call('Player.Open', {
      item: { playlistid: AUDIO_PLAYLIST_ID, position },
      options: { shuffled },
    });
  }

  // --- addons and files ---
  executeAddon(addonid: string, params: readonly string[]): Promise<unknown> {
    return this.#rpc.call('Addons.ExecuteAddon', { addonid, params });
  }

  async getMusicSources(): Promise<KodiSource[]> {
    const result = await this.#rpc.call<{ sources?: KodiSource[] }>('Files.GetSources', {
      media: 'music',
    });
    return result.sources ?? [];
  }

  /** All song file paths currently indexed in Kodi's music library. */
  async getSongFiles(): Promise<string[]> {
    const result = await this.#rpc.call<{ songs?: { file: string }[] }>('AudioLibrary.GetSongs', {
      properties: ['file'],
    });
    return (result.songs ?? []).map((song) => song.file);
  }

  async getDirectory(directory: string): Promise<KodiDirectoryEntry[]> {
    const result = await this.#rpc.call<{ files?: KodiDirectoryEntry[] }>('Files.GetDirectory', {
      directory,
      media: 'music',
      properties: [...FOLDER_FILE_PROPERTIES],
    });
    return result.files ?? [];
  }

  /** The playlist files in Kodi's music playlist folder; an absent folder counts as empty. */
  async getPlaylistFiles(): Promise<KodiFileEntry[]> {
    try {
      const result = await this.#rpc.call<{ files?: KodiFileEntry[] }>('Files.GetDirectory', {
        directory: MUSIC_PLAYLIST_DIR,
        media: 'music',
      });
      return (result.files ?? []).filter((entry) => entry.file.toLowerCase().endsWith('.m3u'));
    } catch (error) {
      // Kodi answers a missing folder with "Invalid params".
      if (error instanceof KodiRpcError && error.code === -32602) return [];
      throw error;
    }
  }

  // --- volume ---
  setVolume(volume: 'increment' | 'decrement' | number): Promise<unknown> {
    return this.#rpc.call('Application.SetVolume', { volume });
  }

  setMute(mute: 'toggle'): Promise<unknown> {
    return this.#rpc.call('Application.SetMute', { mute });
  }

  executeAction(action: 'volumeup' | 'volumedown' | 'mute'): Promise<unknown> {
    return this.#rpc.call('Input.ExecuteAction', { action });
  }
}
