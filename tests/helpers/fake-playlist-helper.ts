import {
  MUSICCONTROL_ADDON_ID,
  MUSIC_PLAYLIST_DIR,
  type HelperEntry,
  type HelperErrorCode,
  type HelperProgress,
  type HelperReply,
  type KodiSong,
} from '../../src/lib/kodi/api/types';
import { kodiAlbumId, kodiTrackId } from '../../src/lib/library/ids';
import type { Track } from '../../src/lib/library/types';
import type { FakeRpc } from './fake-rpc';

export function song(songid: number): KodiSong {
  return {
    songid,
    label: `T${songid}`,
    title: `T${songid}`,
    displayartist: 'X',
    albumid: 1,
    album: 'A',
    track: songid,
    disc: 1,
    duration: 60,
    thumbnail: '',
  };
}

export function track(songid: number): Track {
  return {
    id: kodiTrackId(songid),
    title: `T${songid}`,
    displayArtist: 'X',
    albumId: kodiAlbumId(1),
    albumTitle: 'A',
    disc: 1,
    trackNumber: songid,
    duration: 60,
  };
}

export function songEntry(songid: number): HelperEntry {
  return { file: `/m/${songid}.mp3`, song: song(songid) };
}

export function byFile(tracks: readonly Track[] = []): Map<string, Track> {
  return new Map(tracks.map((t) => [`/m/${t.trackNumber}.mp3`, t]));
}

export type Failure = { command: string; error: HelperErrorCode };

export type ServeOptions = {
  /** Never reply. */
  silent?: boolean;
  /** Send progress messages before `read` and `look_up` replies. */
  progress?: boolean;
};

export type Hold = { release(): void };

/**
 * In-memory stand-in for addon/playlists.py. A request changes the playlists when it arrives.
 * Replies are not ordered, because nothing in the helper orders them: a held request answers
 * after later requests that are not held.
 */
export class FakeHelper {
  readonly playlists = new Map<string, HelperEntry[]>();
  failure: Failure | null = null;
  readonly #holds = new Map<string, Promise<void>[]>();

  /**
   * Delays the next request to `command` until `release()`. Its progress and reply then go out
   * together, in order. The request still takes effect at once, so a held `read` returns the
   * playlist as it was when asked.
   */
  hold(command: string): Hold {
    let release = () => {};
    const released = new Promise<void>((resolve) => (release = resolve));
    this.#holds.set(command, [...(this.#holds.get(command) ?? []), released]);
    return { release };
  }

  /** Answers `Addons.ExecuteAddon` and `Files.GetDirectory` on `rpc`, replying through `emit`. */
  serve(rpc: FakeRpc, options: ServeOptions = {}): void {
    const emit = (data: HelperReply | HelperProgress) =>
      rpc.emit('Other.playlists', data, MUSICCONTROL_ADDON_ID);
    rpc.respond('Addons.ExecuteAddon', (params: Record<string, unknown> | undefined) => {
      const args = params?.['params'] as string[];
      if (!options.silent) {
        const command = args[0] ?? '';
        const reply = this.reply(args);
        const progress = options.progress ? progressOf(command, reply) : [];
        this.#send(command, () => [...progress, reply].forEach(emit));
      }
      return 'OK';
    });
    rpc.respond('Files.GetDirectory', () => ({
      files: [...this.playlists.keys()].map((name) => ({
        file: `${MUSIC_PLAYLIST_DIR}${name}.m3u`,
        filetype: 'directory',
        label: `${name}.m3u`,
      })),
    }));
  }

  #send(command: string, send: () => void): void {
    const released = this.#holds.get(command)?.shift();
    if (released) void released.then(send);
    else queueMicrotask(send);
  }

  reply(params: readonly string[]): HelperReply {
    const [command = '', request = '', ...encoded] = params;
    const args = encoded.map(decodeURIComponent);
    if (this.failure?.command === command) return { request, ok: false, error: this.failure.error };
    const ok = (changed: string[], entries?: HelperEntry[]): HelperReply =>
      entries ? { request, ok: true, changed, entries } : { request, ok: true, changed };
    const fail = (error: HelperErrorCode): HelperReply => ({ request, ok: false, error });
    const [name = '', ...rest] = args;
    switch (command) {
      case 'read': {
        const entries = this.playlists.get(name);
        return entries ? ok([], [...entries]) : fail('not_found');
      }
      case 'paths': {
        const entries = this.playlists.get(name);
        if (!entries) return fail('not_found');
        return { request, ok: true, changed: [], files: entries.map((entry) => entry.file) };
      }
      case 'look_up':
        return ok(
          [],
          args.map((file) => this.#lookUp(file)),
        );
      case 'create':
        if (this.playlists.has(name)) return fail('exists');
        return this.#save(name, rest, ok);
      case 'save':
        return this.#save(name, rest, ok);
      case 'rename': {
        const [to = ''] = rest;
        const entries = this.playlists.get(name);
        if (!entries) return fail('not_found');
        if (this.playlists.has(to)) return fail('exists');
        this.playlists.delete(name);
        this.playlists.set(to, entries);
        return ok([name, to]);
      }
      case 'delete':
        this.playlists.delete(name);
        return ok([name]);
      case 'remove':
      case 'move': {
        const entries = this.playlists.get(name);
        if (!entries) return fail('not_found');
        const positions = rest.map(Number);
        if (positions.some((position) => position >= entries.length)) return fail('bad_position');
        const [from = 0, to = from] = positions;
        const [entry] = entries.splice(from, 1);
        if (command === 'move' && entry) entries.splice(to, 0, entry);
        return ok([name]);
      }
      default:
        return fail('failed');
    }
  }

  /** Finds the file in any playlist, as Files.GetFileDetails finds it in the library. */
  #lookUp(file: string): HelperEntry {
    for (const entries of this.playlists.values()) {
      const found = entries.find((entry) => entry.file === file);
      if (found) return found;
    }
    return { file, song: null };
  }

  #save(
    name: string,
    entries: readonly string[],
    ok: (changed: string[]) => HelperReply,
  ): HelperReply {
    const written = entries.map((entry): HelperEntry => {
      if (entry.startsWith('song:')) return songEntry(Number(entry.slice('song:'.length)));
      return { file: entry.slice('file:'.length), song: null };
    });
    this.playlists.set(name, written);
    return ok([name]);
  }
}

/**
 * What addon/playlists.py sends before its reply: `read` sends the paths, then batches of 25;
 * `look_up` sends only the batches.
 */
export function progressOf(command: string, reply: HelperReply): HelperProgress[] {
  if (!reply.ok || !reply.entries || !['read', 'look_up'].includes(command)) return [];
  const { request, entries } = reply;
  const progress: Omit<HelperProgress, 'files' | 'offset' | 'entries'> = {
    request,
    ok: true,
    partial: true,
    changed: [],
  };
  const batches: HelperProgress[] = [];
  for (let offset = 0; offset < entries.length; offset += 25) {
    batches.push({ ...progress, offset, entries: entries.slice(offset, offset + 25) });
  }
  if (command === 'look_up') return batches;
  return [{ ...progress, files: entries.map((entry) => entry.file) }, ...batches];
}
