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

/** A song as `Files.GetFileDetails` returns it. */
export type LibraryRecord = Omit<KodiSong, 'songid'> & { id: number; type: 'song'; file: string };

class Rejection extends Error {
  constructor(readonly code: HelperErrorCode) {
    super(code);
  }
}

/** Mirrors `check_name` in addon/playlists.py. */
function checkName(raw: string): string {
  const name = raw.trim();
  if (!name || name.includes('/') || name.includes('\\') || name.startsWith('.')) {
    throw new Rejection('invalid_name');
  }
  return name;
}

/** Mirrors `position_in` in addon/playlists.py. */
function positionIn(length: number, raw: string): number {
  if (!/^\d+$/.test(raw)) throw new Rejection('failed');
  const position = Number(raw);
  if (position >= length) throw new Rejection('bad_position');
  return position;
}

/**
 * In-memory stand-in for addon/playlists.py. A request changes the playlists when it arrives.
 * Replies are not ordered, because nothing in the helper orders them: a held request answers
 * after later requests that are not held.
 */
export class FakeHelper {
  readonly playlists = new Map<string, HelperEntry[]>();
  failure: Failure | null = null;
  readonly #library: readonly LibraryRecord[] | undefined;
  readonly #holds = new Map<string, Promise<void>[]>();

  /** Without a library, every `/m/N.mp3` is song N, as `song()` builds it. */
  constructor(library?: readonly LibraryRecord[]) {
    this.#library = library;
  }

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
    if (this.failure?.command === command) return { request, ok: false, error: this.failure.error };
    try {
      return { request, ok: true, ...this.#run(command, encoded.map(decodeURIComponent)) };
    } catch (error) {
      if (error instanceof Rejection) return { request, ok: false, error: error.code };
      throw error;
    }
  }

  #run(
    command: string,
    args: string[],
  ): { changed: string[]; entries?: HelperEntry[]; files?: string[]; added?: number } {
    const [first = '', second = '', third = ''] = args;
    switch (command) {
      case 'read':
        if (args.length !== 1) break;
        return {
          changed: [],
          entries: this.#playlist(checkName(first)).map((entry) => this.#lookUp(entry.file)),
        };
      case 'paths':
        if (args.length !== 1) break;
        return { changed: [], files: this.#playlist(checkName(first)).map((entry) => entry.file) };
      case 'look_up':
        return { changed: [], entries: args.map((file) => this.#lookUp(file)) };
      case 'create':
      case 'save': {
        if (args.length < 1) break;
        const name = checkName(first);
        if (command === 'create' && this.playlists.has(name)) throw new Rejection('exists');
        const files = args.slice(1).map((entry) => this.#resolve(entry));
        this.playlists.set(
          name,
          files.map((file) => this.#lookUp(file)),
        );
        return { changed: [name] };
      }
      case 'append': {
        if (args.length < 1) break;
        const name = checkName(first);
        const entries = this.#playlist(name);
        const known = new Set(entries.map((entry) => entry.file));
        const added: string[] = [];
        for (const file of args.slice(1).map((entry) => this.#resolve(entry))) {
          if (known.has(file)) continue;
          known.add(file);
          added.push(file);
        }
        entries.push(...added.map((file) => this.#lookUp(file)));
        return { changed: added.length > 0 ? [name] : [], added: added.length };
      }
      case 'rename': {
        if (args.length !== 2) break;
        const [from, to] = [checkName(first), checkName(second)];
        const entries = this.#playlist(from);
        if (this.playlists.has(to)) throw new Rejection('exists');
        this.playlists.delete(from);
        this.playlists.set(to, entries);
        return { changed: [from, to] };
      }
      case 'delete': {
        if (args.length !== 1) break;
        const name = checkName(first);
        this.playlists.delete(name);
        return { changed: [name] };
      }
      case 'remove': {
        if (args.length !== 2) break;
        const name = checkName(first);
        const entries = this.#playlist(name);
        entries.splice(positionIn(entries.length, second), 1);
        return { changed: [name] };
      }
      case 'move': {
        if (args.length !== 3) break;
        const name = checkName(first);
        const entries = this.#playlist(name);
        const from = positionIn(entries.length, second);
        const to = positionIn(entries.length, third);
        entries.splice(to, 0, ...entries.splice(from, 1));
        return { changed: [name] };
      }
    }
    throw new Rejection('failed');
  }

  #playlist(name: string): HelperEntry[] {
    const entries = this.playlists.get(name);
    if (!entries) throw new Rejection('not_found');
    return entries;
  }

  /** The file of a `song:N` or `file:PATH` entry, as `resolve_entry` finds it. */
  #resolve(entry: string): string {
    const [kind = '', ...rest] = entry.split(':');
    const value = rest.join(':');
    if (kind === 'file' && value) return value;
    if (kind === 'song' && /^\d+$/.test(value)) {
      const file = this.#fileOfSong(Number(value));
      if (file === undefined) throw new Rejection('unknown_song');
      return file;
    }
    throw new Rejection('failed');
  }

  #fileOfSong(songid: number): string | undefined {
    if (!this.#library) return `/m/${songid}.mp3`;
    return this.#library.find((record) => record.id === songid)?.file;
  }

  /** Finds the file in the library, as Files.GetFileDetails does. */
  #lookUp(file: string): HelperEntry {
    if (!this.#library) {
      const songid = /^\/m\/(\d+)\.mp3$/.exec(file)?.[1];
      return songid === undefined ? { file, song: null } : songEntry(Number(songid));
    }
    const record = this.#library.find((candidate) => candidate.file === file);
    if (!record) return { file, song: null };
    const { id, ...rest } = record;
    return { file, song: { ...rest, songid: id } };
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
