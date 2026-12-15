import type { KodiApi } from '../kodi/api/api';
import { MUSICCONTROL_ADDON_ID, type HelperProgress, type HelperReply } from '../kodi/api/types';
import { compareKeys } from '../library/sort';
import type { Track } from '../library/types';
import { CommandQueue } from '../playback/command-queue';
import { songIdsOf } from '../playback/start-tracks';
import { PlaylistHelperError, PlaylistTimeoutError, PlaylistTooLargeError } from './errors';
import { detailOf, fillEntries, mapHelperEntries, pendingEntries, toDetail } from './mappers';
import { nameFromFile } from './names';
import type { RecentPlaylists } from './recent-playlists.svelte';
import type { PlaylistDetail, PlaylistEntry } from './types';

export const REPLY_TIMEOUT_MS = 10_000;
/** Kodi closes the WebSocket on requests above roughly 64 KB. */
export const MAX_REQUEST_BYTES = 60_000;

type Options = { recent: RecentPlaylists; timeoutMs?: number; requestId?: () => string };
type OkReply = Extract<HelperReply, { ok: true }>;

/** Talks to the playlist helper script in the addon; the only module that does. */
export class PlaylistService {
  readonly #api: KodiApi;
  readonly #recent: RecentPlaylists;
  readonly #timeoutMs: number;
  readonly #requestId: () => string;
  readonly #edits = new CommandQueue();
  readonly #listeners = new Set<(names: readonly string[]) => void>();

  constructor(api: KodiApi, options: Options) {
    this.#api = api;
    this.#recent = options.recent;
    this.#timeoutMs = options.timeoutMs ?? REPLY_TIMEOUT_MS;
    this.#requestId = options.requestId ?? randomRequestId;
  }

  /** Subscribes to helper broadcasts; returns the unsubscribe function. */
  start(): () => void {
    return this.#api.on('Other.playlists', (reply, sender) => {
      if (sender !== MUSICCONTROL_ADDON_ID || !reply.ok || reply.changed.length === 0) return;
      for (const listener of this.#listeners) listener(reply.changed);
    });
  }

  /** Listener for names changed by any device; returns the unsubscribe function. */
  onChange(listener: (names: readonly string[]) => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  async list(): Promise<string[]> {
    const files = await this.#api.getPlaylistFiles();
    return files.map((entry) => nameFromFile(entry.file)).sort(compareKeys);
  }

  /** `onProgress` receives the playlist so far while the helper looks up its songs. */
  async get(name: string, onProgress?: (detail: PlaylistDetail) => void): Promise<PlaylistDetail> {
    // Null until the paths arrive, so a lost paths message never shows an empty playlist.
    let entries: PlaylistEntry[] | null = null;
    const reply = await this.#call('read', [name], (progress) => {
      if (progress.files) entries = pendingEntries(progress.files);
      if (!entries) return;
      if (progress.entries) entries = fillEntries(entries, progress.offset ?? 0, progress.entries);
      onProgress?.(detailOf(name, entries));
    });
    return toDetail(name, reply.entries ?? []);
  }

  create(name: string, tracks: readonly Track[]): Promise<void> {
    return this.#edits.run(async () => {
      await this.#call('create', [name, ...songArgs(tracks)]);
      this.#recent.touch(name);
    });
  }

  /** Appends the songs not yet in the playlist; resolves with how many it added. */
  add(name: string, tracks: readonly Track[]): Promise<number> {
    return this.#edits.run(async () => {
      const current = await this.#readArgs(name);
      const present = new Set(current);
      const added = [...new Set(songArgs(tracks))].filter((arg) => !present.has(arg));
      if (added.length === 0) return 0;
      await this.#call('save', [name, ...current, ...added]);
      this.#recent.touch(name);
      return added.length;
    });
  }

  /** @throws PlaylistHelperError `bad_position` when the playlist no longer has that position. */
  remove(name: string, position: number): Promise<void> {
    return this.#edits.run(async () => {
      await this.#call('remove', [name, String(position)]);
      this.#recent.touch(name);
    });
  }

  /** @throws PlaylistHelperError `bad_position` when the playlist no longer has both positions. */
  move(name: string, from: number, to: number): Promise<void> {
    return this.#edits.run(async () => {
      await this.#call('move', [name, String(from), String(to)]);
      this.#recent.touch(name);
    });
  }

  rename(from: string, to: string): Promise<void> {
    return this.#edits.run(async () => {
      await this.#call('rename', [from, to]);
      this.#recent.rename(from, to);
    });
  }

  delete(name: string): Promise<void> {
    return this.#edits.run(async () => {
      await this.#call('delete', [name]);
      this.#recent.forget(name);
    });
  }

  /** The playlist's entries as `save` arguments, in file order. */
  async #readArgs(name: string): Promise<string[]> {
    const reply = await this.#call('read', [name]);
    return mapHelperEntries(reply.entries ?? []).map((entry) =>
      entry.kind === 'track' ? songArg(entry.track) : `file:${entry.file}`,
    );
  }

  /**
   * Runs a helper command and waits for the broadcast reply carrying its request id. The timeout
   * restarts with every message for that id, so it measures how long the helper stays silent.
   */
  async #call(
    command: string,
    args: readonly string[],
    onProgress?: (progress: HelperProgress) => void,
  ): Promise<OkReply> {
    const request = this.#requestId();
    const params = [command, request, ...args.map(encodeArgument)];
    if (new TextEncoder().encode(JSON.stringify(params)).length > MAX_REQUEST_BYTES) {
      throw new PlaylistTooLargeError();
    }
    return new Promise<OkReply>((resolve, reject) => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const restartTimer = () => {
        clearTimeout(timer);
        timer = setTimeout(() => {
          settle();
          reject(new PlaylistTimeoutError());
        }, this.#timeoutMs);
      };
      const settle = () => {
        clearTimeout(timer);
        unsubscribe();
      };
      // Subscribe before sending, so a fast reply is not missed.
      const unsubscribe = this.#api.on('Other.playlists', (reply, sender) => {
        if (sender !== MUSICCONTROL_ADDON_ID || reply.request !== request) return;
        if ('partial' in reply) {
          restartTimer();
          onProgress?.(reply);
          return;
        }
        settle();
        if (reply.ok) resolve(reply);
        else reject(new PlaylistHelperError(reply.error));
      });
      restartTimer();
      this.#api.executeAddon(MUSICCONTROL_ADDON_ID, params).catch((error: unknown) => {
        settle();
        reject(error);
      });
    });
  }
}

function songArgs(tracks: readonly Track[]): string[] {
  return songIdsOf(tracks).map((songid) => `song:${songid}`);
}

function songArg(track: Track): string {
  return `song:${songIdsOf([track])[0]}`;
}

/** Percent-encodes a helper argument, because Kodi splits ExecuteAddon arguments at commas. */
function encodeArgument(argument: string): string {
  return encodeURIComponent(argument).replaceAll('%3A', ':').replaceAll('%2F', '/');
}

/** 16 hex characters; `crypto.randomUUID` needs a secure context, which the LAN origin is not. */
function randomRequestId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}
