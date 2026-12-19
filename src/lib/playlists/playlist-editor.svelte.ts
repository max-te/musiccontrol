import type { Connection } from '../connection/connection.svelte';
import type { Track } from '../library/types';
import { canEditPlaylists, playlistsUnsupported } from './availability';
import { editFailureOf, PlaylistHelperError, type EditFailure } from './errors';
import { withKnown } from './mappers';
import type { PlaylistService } from './playlist-service';
import type { PlaylistEntry } from './types';

export type PlaylistStatus = 'unsupported' | 'loading' | 'ready' | 'gone' | 'failed';

type Options = {
  service: PlaylistService;
  connection: Pick<Connection, 'status' | 'mode'>;
};

const NO_ENTRIES: readonly PlaylistEntry[] = [];

/**
 * One playlist as the page shows it. Edits show at once and save in the background; a read
 * that may lack an edit is dropped and repeated.
 */
export class PlaylistEditor {
  readonly name: string;
  readonly tracks = $derived(
    this.entries.flatMap((entry): Track[] => (entry.kind === 'track' ? [entry.track] : [])),
  );
  readonly totalDuration = $derived(this.tracks.reduce((sum, track) => sum + track.duration, 0));

  readonly #service: PlaylistService;
  readonly #connection: Pick<Connection, 'status' | 'mode'>;
  #entries = $state.raw<readonly PlaylistEntry[] | null>(null);
  #error = $state.raw<unknown>(null);
  /** Bumped by each optimistic edit, so a read started before it is dropped. */
  #epoch = 0;
  /** Saves not finished yet; a read ending meanwhile may lack them. */
  #saving = 0;
  #idle = Promise.resolve();
  #markIdle = () => {};
  #running: Promise<void> | null = null;
  /** Set when a reload is asked for after the current read started. */
  #again = false;
  /** Set once a rename or delete succeeded; the name no longer exists. */
  #over = false;

  constructor(name: string, { service, connection }: Options) {
    this.name = name;
    this.#service = service;
    this.#connection = connection;
  }

  get status(): PlaylistStatus {
    if (playlistsUnsupported(this.#connection)) return 'unsupported';
    if (this.#error !== null) {
      const gone = this.#error instanceof PlaylistHelperError && this.#error.code === 'not_found';
      return gone ? 'gone' : 'failed';
    }
    return this.#entries === null ? 'loading' : 'ready';
  }

  get entries(): readonly PlaylistEntry[] {
    return this.#entries ?? NO_ENTRIES;
  }

  /** No entry waits for its song lookup. */
  get complete(): boolean {
    return this.entries.every((entry) => entry.kind !== 'pending');
  }

  /** Reloads when a broadcast names this playlist; returns the unsubscribe function. */
  start(): () => void {
    return this.#service.onChange((names) => {
      if (names.includes(this.name)) void this.reload();
    });
  }

  /** A reload asked for during a read runs once more after it. */
  reload(): Promise<void> {
    if (this.#over || !canEditPlaylists(this.#connection)) return Promise.resolve();
    if (this.#running) {
      this.#again = true;
      return this.#running;
    }
    const running = this.#readWhileAsked().finally(() => (this.#running = null));
    this.#running = running;
    return running;
  }

  move(from: number, to: number): Promise<EditFailure | null> {
    const next = [...this.entries];
    const [entry] = next.splice(from, 1);
    if (entry) next.splice(to, 0, entry);
    return this.#editOptimistically(next, () => this.#service.move(this.name, from, to));
  }

  remove(position: number): Promise<EditFailure | null> {
    return this.#editOptimistically(
      this.entries.filter((_, index) => index !== position),
      () => this.#service.remove(this.name, position),
    );
  }

  rename(to: string): Promise<EditFailure | null> {
    return this.#save(async () => {
      await this.#service.rename(this.name, to);
      this.#over = true;
    });
  }

  delete(): Promise<EditFailure | null> {
    return this.#save(async () => {
      await this.#service.delete(this.name);
      this.#over = true;
    });
  }

  async #readWhileAsked(): Promise<void> {
    do {
      this.#error = null;
      try {
        const entries = await this.#readSettled();
        if (entries) this.#entries = entries;
      } catch (error) {
        this.#error = error;
      }
    } while (this.#again);
  }

  /**
   * Reads once no save is pending, and again if an edit came during the read. Progress is shown
   * only while no edit has come, with songs from the shown list filled in at once. Resolves
   * null when a rename or delete made the name obsolete.
   */
  async #readSettled(): Promise<readonly PlaylistEntry[] | null> {
    for (;;) {
      await this.#idle;
      if (this.#over) return null;
      // This read covers every reload asked for until now.
      this.#again = false;
      const epoch = this.#epoch;
      const shown = this.entries;
      // A save may start between the idle wait and the read.
      const unedited = () => epoch === this.#epoch && this.#saving === 0;
      const read = await this.#service.get(this.name, (snapshot) => {
        if (unedited()) this.#entries = withKnown(snapshot.entries, shown);
      });
      if (unedited()) return read.entries;
    }
  }

  #editOptimistically(
    next: readonly PlaylistEntry[],
    edit: () => Promise<void>,
  ): Promise<EditFailure | null> {
    this.#epoch++;
    this.#entries = next;
    return this.#save(edit);
  }

  /** Runs an edit; a failure reloads, so the editor shows what Kodi stored. */
  async #save(edit: () => Promise<void>): Promise<EditFailure | null> {
    if (this.#saving++ === 0) this.#idle = new Promise((resolve) => (this.#markIdle = resolve));
    try {
      await edit();
      return null;
    } catch (error) {
      console.error('Playlist edit failed', error);
      void this.reload();
      return editFailureOf(error);
    } finally {
      if (--this.#saving === 0) this.#markIdle();
    }
  }
}
