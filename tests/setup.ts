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
