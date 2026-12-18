import '@testing-library/jest-dom/vitest';

// Tests assert German UI strings; jsdom's navigator.language is en-US.
localStorage.setItem('mc.locale', 'de');

// jsdom lacks PointerEvent; testing-library falls back to a plain Event without clientY otherwise.
if (!('PointerEvent' in window)) {
  class PointerEventPolyfill extends MouseEvent {
    readonly pointerId: number;
    constructor(type: string, init: PointerEventInit = {}) {
      super(type, init);
      this.pointerId = init.pointerId ?? 1;
    }
  }
  Object.defineProperty(window, 'PointerEvent', { value: PointerEventPolyfill });
}

// jsdom lacks the Web Animations API, which Svelte transitions use. Each animation finishes at
// once, after Svelte has set onfinish, so transitioned elements behave as if motion were off.
if (!Element.prototype.animate) {
  Element.prototype.animate = function () {
    const animation = {
      playState: 'running',
      effect: null,
      onfinish: null as (() => void) | null,
      cancel() {
        animation.playState = 'idle';
      },
    };
    queueMicrotask(() => {
      animation.playState = 'finished';
      animation.onfinish?.();
    });
    return animation as unknown as Animation;
  };
}

// jsdom lacks matchMedia. No media query matches, which a test can override per call.
if (typeof window.matchMedia !== 'function') {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: (query: string) =>
      ({
        matches: false,
        media: query,
        addEventListener() {},
        removeEventListener() {},
      }) as unknown as MediaQueryList,
  });
}

// jsdom has <dialog> but not its modal API.
if (!HTMLDialogElement.prototype.showModal) {
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
    if (!this.hasAttribute('open')) return;
    this.removeAttribute('open');
    this.dispatchEvent(new Event('close'));
  };
}
