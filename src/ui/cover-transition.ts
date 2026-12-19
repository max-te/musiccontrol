import { tick } from 'svelte';
import { hrefFor, type RouteChange, type RouteTransition } from '../lib/router/router.svelte';
import { motionMs } from './motion';

/** The DOM id of the cover on the album page. */
export const ALBUM_COVER_ID = 'album-cover';

/** tokens.css gives elements with this class the view-transition-name of the album cover. */
const MORPHING_CLASS = 'morphing-cover';

/**
 * How long a change waits for the album page to show its cover. The browser stops rendering while
 * it waits, so the page looks frozen for at most this long.
 */
const TARGET_TIMEOUT_MS = 300;

/** Whether a Cover shows its final content: the loaded image, or the initials. */
function isCoverSettled(cover: Element): boolean {
  const img = cover.querySelector('img');
  return img === null || img.classList.contains('loaded');
}

type Morph = {
  source: HTMLElement;
  /** Whether the new page shows its cover yet. */
  targetReady: () => boolean;
  findTarget: () => HTMLElement | null;
};

/**
 * Morphs the album cover between a link to the album and the album page, with the View Transitions
 * API. Other route changes, reduced motion and browsers without the API change pages at once.
 */
export function createCoverTransition(win: Window = window): RouteTransition {
  const doc = win.document;
  /** Which of several links to one album was tapped, so that going back returns to the same one. */
  let tapped = { href: '', index: 0 };

  function coversLinkingTo(href: string): HTMLElement[] {
    return [...doc.querySelectorAll<HTMLElement>('a[href] .cover')].filter(
      (cover) => cover.closest('a')?.getAttribute('href') === href,
    );
  }

  const albumCover = () => doc.getElementById(ALBUM_COVER_ID);

  function planMorph({ from, to, link }: RouteChange): Morph | null {
    if (to.name === 'album') {
      const href = hrefFor(to);
      const covers = coversLinkingTo(href);
      const tappedCover = link?.getAttribute('href') === href ? link.querySelector('.cover') : null;
      const source = covers.find((cover) => cover === tappedCover) ?? covers[0];
      if (!source) return null;
      tapped = { href, index: covers.indexOf(source) };
      return {
        source,
        targetReady: () => {
          const cover = albumCover();
          return cover !== null && isCoverSettled(cover);
        },
        findTarget: albumCover,
      };
    }
    if (from.name === 'album') {
      const source = albumCover();
      if (!source) return null;
      const href = hrefFor(from);
      const findTarget = () => {
        const covers = coversLinkingTo(href);
        return (tapped.href === href ? covers[tapped.index] : undefined) ?? covers[0] ?? null;
      };
      return { source, targetReady: () => findTarget() !== null, findTarget };
    }
    return null;
  }

  function isInViewport(element: Element): boolean {
    const box = element.getBoundingClientRect();
    return (
      box.right > 0 && box.bottom > 0 && box.left < win.innerWidth && box.top < win.innerHeight
    );
  }

  /** Resolves once `ready` holds after a DOM change, or after `timeoutMs`. */
  function until(ready: () => boolean, timeoutMs: number): Promise<void> {
    if (ready()) return Promise.resolve();
    return new Promise((resolve) => {
      const finish = () => {
        observer.disconnect();
        win.clearTimeout(timer);
        resolve();
      };
      const observer = new MutationObserver(() => {
        if (ready()) finish();
      });
      observer.observe(doc.body, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['class'],
      });
      const timer = win.setTimeout(finish, timeoutMs);
    });
  }

  return (apply, change) => {
    if (!doc.startViewTransition || change.browserAnimated || motionMs(1) === 0) return apply();
    const morph = planMorph(change);
    if (!morph) return apply();

    let target: HTMLElement | null = null;
    morph.source.classList.add(MORPHING_CLASS);
    const transition = doc.startViewTransition(async () => {
      // The old page is captured by now. Two elements with the name would cancel the transition.
      morph.source.classList.remove(MORPHING_CLASS);
      apply();
      await tick();
      await until(morph.targetReady, TARGET_TIMEOUT_MS);
      // A cover flying out of the window looks broken. Such a cover fades out with its page.
      target = morph.findTarget();
      if (target && isInViewport(target)) target.classList.add(MORPHING_CLASS);
    });
    // A newer navigation skips this transition, which rejects `ready`. The pages still change.
    transition.ready.catch(() => {});
    void transition.finished.finally(() => target?.classList.remove(MORPHING_CLASS));
  };
}
