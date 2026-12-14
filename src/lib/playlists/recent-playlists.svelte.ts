export const RECENT_LIMIT = 3;

/** Playlists edited on this device in this session. Not persisted. */
export class RecentPlaylists {
  names = $state.raw<readonly string[]>([]);

  touch(name: string): void {
    this.names = [name, ...this.names.filter((n) => n !== name)].slice(0, RECENT_LIMIT);
  }

  rename(from: string, to: string): void {
    this.names = this.names.map((n) => (n === from ? to : n));
  }

  forget(name: string): void {
    this.names = this.names.filter((n) => n !== name);
  }
}

export function splitRecent(
  all: readonly string[],
  recent: readonly string[],
): { recent: string[]; rest: string[] } {
  const shown = recent.filter((n) => all.includes(n));
  return { recent: shown, rest: all.filter((n) => !shown.includes(n)) };
}
