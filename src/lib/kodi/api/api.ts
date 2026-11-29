import type { RpcCaller } from '../rpc/types';
import {
  AUDIO_PLAYLIST_ID,
  toKodiTime,
  type KodiActivePlayer,
  type KodiAlbum,
  type KodiApplicationProperties,
  type KodiNotificationName,
  type KodiNotifications,
  type KodiPlayerItem,
  type KodiPlayerProperties,
  type KodiRepeat,
  type KodiSong,
} from './types';

const ALBUM_PROPERTIES = ['title', 'displayartist', 'year', 'thumbnail', 'compilation'];
const SONG_PROPERTIES = [
  'title',
  'displayartist',
  'albumid',
  'album',
  'track',
  'disc',
  'duration',
  'thumbnail',
];
const PLAYER_ITEM_PROPERTIES = [
  'title',
  'displayartist',
  'artist',
  'album',
  'albumid',
  'duration',
  'thumbnail',
];
const PLAYER_PROPERTIES = [
  'speed',
  'time',
  'totaltime',
  'position',
  'shuffled',
  'repeat',
  'playlistid',
];

export class KodiApi {
  readonly #rpc: RpcCaller;

  constructor(rpc: RpcCaller) {
    this.#rpc = rpc;
  }

  on<N extends KodiNotificationName>(
    name: N,
    handler: (data: KodiNotifications[N]) => void,
  ): () => void {
    return this.#rpc.on(name, handler as (data: unknown) => void);
  }

  // --- library ---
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
        properties: ALBUM_PROPERTIES,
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

  async isScanningMusic(): Promise<boolean> {
    const result = await this.#rpc.call<Record<string, boolean>>('XBMC.GetInfoBooleans', {
      booleans: ['Library.IsScanningMusic'],
    });
    return result['Library.IsScanningMusic'] === true;
  }

  /**
   * Scans each music source by path. A scan without `directory` only revisits paths already in
   * Kodi's database, so folders added since the last scan would never be found.
   * Kodi queues the scans and runs them one after another.
   */
  async scanAudioLibrary(): Promise<void> {
    const { sources = [] } = await this.#rpc.call<{ sources?: Array<{ file: string }> }>(
      'Files.GetSources',
      { media: 'music' },
    );
    if (sources.length === 0) {
      await this.#rpc.call('AudioLibrary.Scan', { showdialogs: false });
      return;
    }
    for (const { file } of sources) {
      await this.#rpc.call('AudioLibrary.Scan', { directory: file, showdialogs: false });
    }
  }

  cleanAudioLibrary(): Promise<unknown> {
    return this.#rpc.call('AudioLibrary.Clean', { showdialogs: false });
  }

  // --- player state ---
  getActivePlayers(): Promise<KodiActivePlayer[]> {
    return this.#rpc.call<KodiActivePlayer[]>('Player.GetActivePlayers');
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

  // --- playlist ---
  playlistClear(): Promise<unknown> {
    return this.#rpc.call('Playlist.Clear', { playlistid: AUDIO_PLAYLIST_ID });
  }

  playlistAddSongs(songids: readonly number[]): Promise<unknown> {
    return this.#rpc.call('Playlist.Add', {
      playlistid: AUDIO_PLAYLIST_ID,
      item: songids.map((songid) => ({ songid })),
    });
  }

  openPlaylist(position: number, shuffled: boolean): Promise<unknown> {
    const item = { playlistid: AUDIO_PLAYLIST_ID, position };
    return this.#rpc.call(
      'Player.Open',
      shuffled ? { item, options: { shuffled: true } } : { item },
    );
  }

  // --- volume ---
  setVolume(volume: 'increment' | 'decrement'): Promise<unknown> {
    return this.#rpc.call('Application.SetVolume', { volume });
  }

  setMute(mute: 'toggle'): Promise<unknown> {
    return this.#rpc.call('Application.SetMute', { mute });
  }

  executeAction(action: 'volumeup' | 'volumedown' | 'mute'): Promise<unknown> {
    return this.#rpc.call('Input.ExecuteAction', { action });
  }
}
