import { tick } from 'svelte';
import { ENTRY_CHANGE_EVENT } from './router.svelte';

/** How long a restore keeps retrying while the restored page is still too short (lists still rendering). */
const RESTORE_TIMEOUT_MS = 1000;

type EntryState = { scrollKey?: string } | null;

const keyOf = (state: unknown) => (state as EntryState)?.scrollKey;

/** Horizontal positions of named rows, per history entry. */
const rowPositions = new Map<string, number>();

/** Remembers how far the named row is scrolled on the current history entry. */
export function rememberRowScroll(row: string, left: number, win: Window = window): void {
  const key = keyOf(win.history.state);
  if (key) rowPositions.set(`${key}\n${row}`, left);
}

/** Where the named row was left on the current history entry; 0 when it was not scrolled. */
export function rememberedRowScroll(row: string, win: Window = window): number {
  const key = keyOf(win.history.state);
  return (key && rowPositions.get(`${key}\n${row}`)) || 0;
}

function newKey(): string {
  // Not crypto.randomUUID(): it needs a secure context, and Kodi serves the app over plain HTTP.
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Scroll position per history entry: a new entry (tapping a link) starts at the top, going back or
 * forward returns to where that entry was left. Browsers do this unreliably for hash routes whose
 * content is replaced on each route change, so restoration is switched to manual.
 *
 * Each entry is tagged with a key in history.state; an entry without one is new. Router.replace()
 * keeps the state, so typing a search query stays on the same entry.
 */
export function startScrollMemory(win: Window = window): () => void {
  const positions = new Map<string, number>();
  let restoring: { cancel: () => void } | null = null;

  function tagCurrentEntry(): { key: string; isNew: boolean } {
    const existing = keyOf(win.history.state);
    if (existing) return { key: existing, isNew: false };
    const key = newKey();
    try {
      win.history.replaceState({ ...win.history.state, scrollKey: key }, '');
    } catch {
      // WebKit throttles replaceState; this entry just won't be restorable.
    }
    return { key, isNew: true };
  }

  let current = tagCurrentEntry().key;
  win.history.scrollRestoration = 'manual';

  function onScroll() {
    if (!restoring) positions.set(current, win.scrollY);
  }

  /** Scrolls to `top`, retrying each frame until the page is tall enough or the user takes over. */
  function scrollTo(top: number) {
    restoring?.cancel();
    const started = Date.now();
    let frame = 0;
    const finish = () => {
      win.cancelAnimationFrame(frame);
      win.removeEventListener('touchstart', finish);
      win.removeEventListener('wheel', finish);
      win.removeEventListener('keydown', finish);
      if (restoring === handle) restoring = null;
      positions.set(current, win.scrollY);
    };
    const handle = { cancel: finish };
    const step = () => {
      win.scrollTo(0, top);
      if (Math.abs(win.scrollY - top) < 1 || Date.now() - started > RESTORE_TIMEOUT_MS) finish();
      else frame = win.requestAnimationFrame(step);
    };
    restoring = handle;
    win.addEventListener('touchstart', finish, { passive: true });
    win.addEventListener('wheel', finish, { passive: true });
    win.addEventListener('keydown', finish);
    // Wait until Svelte has rendered the new route, but not for a frame. A view transition captures
    // the new page before that frame, so the position must be right by then.
    void tick().then(() => {
      if (restoring === handle) step();
    });
  }

  function onEntryChange() {
    const { key, isNew } = tagCurrentEntry();
    current = key;
    scrollTo(isNew ? 0 : (positions.get(key) ?? 0));
  }

  win.addEventListener('scroll', onScroll, { passive: true });
  win.addEventListener(ENTRY_CHANGE_EVENT, onEntryChange);
  return () => {
    restoring?.cancel();
    win.removeEventListener('scroll', onScroll);
    win.removeEventListener(ENTRY_CHANGE_EVENT, onEntryChange);
  };
}
