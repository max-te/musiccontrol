import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { kodiAlbumId } from '../../../src/lib/library/ids';
import type { Route, RouteChange } from '../../../src/lib/router/router.svelte';
import { createCoverTransition } from '../../../src/ui/cover-transition';

const album: Route = { name: 'album', id: kodiAlbumId(1) };
const library: Route = { name: 'library' };

/** The library with album 1 on two shelves, so two links lead to it. */
function showLibrary() {
  document.body.innerHTML = `
    <main>
      <a href="#/album/k%3A1"><div class="cover"></div></a>
      <a href="#/album/k%3A2"><div class="cover"></div></a>
      <a href="#/album/k%3A1"><div class="cover"></div></a>
    </main>`;
}

function showAlbum({ loaded = true } = {}) {
  document.body.innerHTML = `
    <main><div class="cover" id="album-cover"><img class="${loaded ? 'loaded' : ''}"></div></main>`;
}

const albumLinks = () => [
  ...document.querySelectorAll<HTMLAnchorElement>('a[href="#/album/k%3A1"]'),
];
const morphing = () => [...document.querySelectorAll('.morphing-cover')];

type Snapshots = { old: Element[]; new: Element[] };

/** Records which elements carry the transition name when each page is captured. */
function stubViewTransitions(): Promise<Snapshots>[] {
  const transitions: Promise<Snapshots>[] = [];
  document.startViewTransition = ((update: () => Promise<void>) => {
    const old = morphing();
    const snapshots = Promise.resolve()
      .then(update)
      .then(() => ({ old, new: morphing() }));
    transitions.push(snapshots);
    const done = snapshots.then(() => undefined);
    return { ready: done, finished: done, updateCallbackDone: done, skipTransition() {} };
  }) as unknown as Document['startViewTransition'];
  return transitions;
}

function change(from: Route, to: Route, link: HTMLAnchorElement | null = null): RouteChange {
  return { from, to, link, browserAnimated: false };
}

describe('createCoverTransition', () => {
  let transitions: Promise<Snapshots>[];
  let layout: MockInstance<() => DOMRect>;
  beforeEach(() => {
    transitions = stubViewTransitions();
    // jsdom lays nothing out, so every element gets a box inside the window.
    layout = vi
      .spyOn(Element.prototype, 'getBoundingClientRect')
      .mockReturnValue(new DOMRect(16, 100, 120, 120));
  });
  afterEach(() => {
    // @ts-expect-error jsdom has no startViewTransition, so the stub goes away again.
    delete document.startViewTransition;
    document.body.replaceChildren();
    vi.restoreAllMocks();
  });

  it('morphs the tapped cover into the album cover', async () => {
    const transition = createCoverTransition();
    showLibrary();
    const tapped = albumLinks()[1]!;

    transition(showAlbum, change(library, album, tapped));
    const { old, new: next } = await transitions[0]!;

    expect(old).toEqual([tapped.querySelector('.cover')]);
    expect(next).toEqual([document.getElementById('album-cover')]);
    await vi.waitFor(() => expect(morphing()).toEqual([]));
  });

  it('morphs the album cover back into the tapped one of several links', async () => {
    const transition = createCoverTransition();
    showLibrary();
    transition(showAlbum, change(library, album, albumLinks()[1]!));
    await transitions[0];

    transition(showLibrary, change(album, library));
    const { old, new: next } = await transitions[1]!;

    expect(old.map((element) => element.id)).toEqual(['album-cover']);
    expect(next).toEqual([albumLinks()[1]!.querySelector('.cover')]);
  });

  it('lets the album cover fade out when the cover to go back to is outside the window', async () => {
    const transition = createCoverTransition();
    showLibrary();
    transition(showAlbum, change(library, album, albumLinks()[0]!));
    await transitions[0];
    layout.mockReturnValue(new DOMRect(window.innerWidth + 100, 100, 120, 120));

    transition(showLibrary, change(album, library));
    const { old, new: next } = await transitions[1]!;

    expect(old.map((element) => element.id)).toEqual(['album-cover']);
    expect(next).toEqual([]);
  });

  it('waits until the album cover shows its image', async () => {
    const transition = createCoverTransition();
    showLibrary();

    transition(
      () => {
        showAlbum({ loaded: false });
        setTimeout(() => document.querySelector('img')!.classList.add('loaded'), 20);
      },
      change(library, album, albumLinks()[0]!),
    );
    const { new: next } = await transitions[0]!;

    expect(next).toEqual([document.getElementById('album-cover')]);
    expect(document.querySelector('img')).toHaveClass('loaded');
  });

  it('changes other routes at once', () => {
    const transition = createCoverTransition();
    showLibrary();
    const apply = vi.fn();

    transition(apply, change(library, { name: 'settings' }));

    expect(apply).toHaveBeenCalledOnce();
    expect(transitions).toEqual([]);
  });

  it('leaves a traversal that the browser animates to the browser', () => {
    const transition = createCoverTransition();
    showAlbum();
    const apply = vi.fn();

    transition(apply, { ...change(album, library), browserAnimated: true });

    expect(apply).toHaveBeenCalledOnce();
    expect(transitions).toEqual([]);
  });

  it('changes pages at once when the visitor prefers reduced motion', () => {
    vi.spyOn(window, 'matchMedia').mockReturnValue({ matches: true } as MediaQueryList);
    const transition = createCoverTransition();
    showLibrary();
    const apply = vi.fn();

    transition(apply, change(library, album, albumLinks()[0]!));

    expect(apply).toHaveBeenCalledOnce();
    expect(transitions).toEqual([]);
  });
});
