import { tick } from 'svelte';
import { afterEach, describe, expect, it } from 'vitest';
import { startScrollMemory } from '../../../src/lib/router/scroll-memory';
import { ENTRY_CHANGE_EVENT } from '../../../src/lib/router/router.svelte';

/** A window with a history stack, a page height that limits scrolling, and manually run frames. */
class FakeWindow extends EventTarget {
  scrollY = 0;
  pageHeight = 10_000;
  frames = new Map<number, FrameRequestCallback>();
  #nextFrame = 1;
  #entries: { state: unknown }[] = [{ state: null }];
  #index = 0;

  readonly history: Pick<History, 'scrollRestoration' | 'state' | 'replaceState'>;

  constructor() {
    super();
    const entries = () => this.#entries;
    const index = () => this.#index;
    this.history = {
      scrollRestoration: 'auto',
      get state() {
        return entries()[index()]!.state;
      },
      replaceState(state: unknown) {
        entries()[index()] = { state };
      },
    };
  }

  scrollTo(_x: number, y: number) {
    this.scrollY = Math.max(0, Math.min(y, this.pageHeight));
  }

  /** The user scrolls. */
  scroll(y: number) {
    this.scrollTo(0, y);
    this.dispatchEvent(new Event('scroll'));
  }

  requestAnimationFrame(callback: FrameRequestCallback): number {
    const id = this.#nextFrame++;
    this.frames.set(id, callback);
    return id;
  }

  cancelAnimationFrame(id: number) {
    this.frames.delete(id);
  }

  runFrames() {
    const pending = [...this.frames.values()];
    this.frames.clear();
    for (const callback of pending) callback(0);
  }

  /** Tapping a link: a new history entry. */
  open() {
    this.#entries = this.#entries.slice(0, this.#index + 1);
    this.#entries.push({ state: null });
    this.#index++;
    this.dispatchEvent(new Event(ENTRY_CHANGE_EVENT));
  }

  back() {
    this.#index--;
    this.dispatchEvent(new Event(ENTRY_CHANGE_EVENT));
  }

  forward() {
    this.#index++;
    this.dispatchEvent(new Event(ENTRY_CHANGE_EVENT));
  }
}

function setup() {
  const win = new FakeWindow();
  stop = startScrollMemory(win as unknown as Window);
  return win;
}

let stop: (() => void) | undefined;
afterEach(() => stop?.());

describe('startScrollMemory', () => {
  it('takes over scroll restoration from the browser', () => {
    expect(setup().history.scrollRestoration).toBe('manual');
  });

  it('opens a new page at the top once it has rendered, without waiting for a frame', async () => {
    const win = setup();
    win.scroll(2400);
    win.open();
    await tick();
    expect(win.scrollY).toBe(0);
  });

  it('returns to the position a page was left at when going back', async () => {
    const win = setup();
    win.scroll(2400);
    win.open();
    await tick();
    win.scroll(300);
    win.back();
    await tick();
    expect(win.scrollY).toBe(2400);
    win.forward();
    await tick();
    expect(win.scrollY).toBe(300);
  });

  it('keeps trying while the page is still too short to scroll that far', async () => {
    const win = setup();
    win.scroll(2400);
    win.open();
    await tick();
    win.pageHeight = 800;
    win.back();
    await tick();
    expect(win.scrollY).toBe(800);
    win.pageHeight = 10_000;
    win.runFrames();
    expect(win.scrollY).toBe(2400);
    expect(win.frames.size).toBe(0);
  });

  it('stops restoring when the user touches the page', async () => {
    const win = setup();
    win.scroll(2400);
    win.open();
    await tick();
    win.pageHeight = 800;
    win.back();
    await tick();
    win.dispatchEvent(new Event('touchstart'));
    win.pageHeight = 10_000;
    win.runFrames();
    expect(win.scrollY).toBe(800);
  });

  it('ignores the scrolls it causes itself', async () => {
    const win = setup();
    win.scroll(2400);
    win.open();
    // A clamp while the new page renders must not overwrite anything.
    win.dispatchEvent(new Event('scroll'));
    await tick();
    win.back();
    await tick();
    expect(win.scrollY).toBe(2400);
  });

  it('stops listening when stopped', async () => {
    const win = setup();
    stop!();
    win.scroll(2400);
    win.open();
    await tick();
    win.runFrames();
    expect(win.scrollY).toBe(2400);
  });
});
