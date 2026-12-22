import {
  edgeScrollSpeed,
  initialEdgeAllowance,
  updateEdgeAllowance,
  type EdgeAllowance,
} from './drag-scroll';
import { dropIndex, moved } from './queue-list';

/** Caps frame delta after stalls or background tab switches. */
const MAX_FRAME_DT_S = 0.05;

type Scroller = {
  readTop(): number;
  scrollBy(delta: number): void;
  bounds(): { top: number; bottom: number };
  target: EventTarget;
};

function scrollPadding(el: Element): { top: number; bottom: number } {
  const style = getComputedStyle(el);
  return {
    top: parseFloat(style.scrollPaddingTop) || 0,
    bottom: parseFloat(style.scrollPaddingBottom) || 0,
  };
}

function windowScroller(): Scroller {
  return {
    readTop: () => window.scrollY,
    scrollBy: (delta) => window.scrollTo(window.scrollX, window.scrollY + delta),
    bounds: () => {
      const pad = scrollPadding(document.documentElement);
      return { top: pad.top, bottom: window.innerHeight - pad.bottom };
    },
    target: window,
  };
}

function elementScroller(el: HTMLElement): Scroller {
  return {
    readTop: () => el.scrollTop,
    scrollBy: (delta) => {
      el.scrollTop += delta;
    },
    bounds: () => {
      const rect = el.getBoundingClientRect();
      const pad = scrollPadding(el);
      return { top: rect.top + pad.top, bottom: rect.bottom - pad.bottom };
    },
    target: el,
  };
}

/** Takes the nearest container even when its rows fit, because the page behind it must not scroll. */
function findScrollContainer(element: HTMLElement): Scroller {
  let node = element.parentElement;
  while (node && node !== document.body && node !== document.documentElement) {
    if (/(auto|scroll|overlay)/.test(getComputedStyle(node).overflowY)) {
      return elementScroller(node);
    }
    node = node.parentElement;
  }
  return windowScroller();
}

type Drag = {
  /** Key of the dragged row: identity, not list position. */
  key: string;
  startY: number;
  startScrollTop: number;
  clientY: number;
  scrollTop: number;
  rowHeight: number;
  pointerId: number;
};

type Options<Row extends { key: string }> = {
  rows: () => readonly Row[];
  /** Lowest list position that can be dragged or dropped on. */
  first: number;
  disabled: () => boolean;
  /** Called with list positions when a drag ends on a different row. */
  onmove: (from: number, to: number) => void;
};

/** Touch drag-to-reorder for a vertical list; the drag follows the row key, not its position. */
export class DragReorder<Row extends { key: string }> {
  #options: Options<Row>;
  #drag = $state<Drag | null>(null);
  #scroller: Scroller | null = null;
  #allowance: EdgeAllowance = { up: true, down: true };
  #frame = 0;
  #lastFrameAt: number | null = null;
  #scrollRemainder = 0;
  readonly #from: number;
  readonly #to: number;
  readonly #active: boolean;
  /** Rows in display order, with the dragged row at its drop position. */
  readonly shown: readonly Row[];

  /** Must be constructed during component initialisation (installs window listeners via $effect). */
  constructor(options: Options<Row>) {
    this.#options = options;
    this.#from = $derived(this.#drag ? this.#positionOf(this.#drag.key) : -1);
    this.#to = $derived(
      this.#drag && this.#from >= options.first
        ? dropIndex(
            this.#from,
            this.#dy(this.#drag),
            this.#drag.rowHeight,
            options.first,
            options.rows().length - 1,
          )
        : this.#from,
    );
    this.#active = $derived(this.#drag !== null);
    this.shown = $derived(
      this.#drag && this.#from >= options.first
        ? moved(options.rows(), this.#from, this.#to)
        : options.rows(),
    );

    // The dragged row vanished or moved above `first`, or the list got disabled.
    $effect(() => {
      if (this.#drag && (this.#from < options.first || options.disabled())) this.#drag = null;
    });

    // Window listeners carry the drag even if the handle loses (or never gets) pointer capture.
    $effect(() => {
      if (!this.#active) return;
      const scrollTarget = this.#scroller?.target ?? null;
      scrollTarget?.addEventListener('scroll', this.#onScroll, { passive: true });
      window.addEventListener('pointermove', this.#move);
      window.addEventListener('pointerup', this.#end);
      window.addEventListener('pointercancel', this.#cancel);
      return () => {
        this.#stopAutoScroll();
        this.#scroller = null;
        scrollTarget?.removeEventListener('scroll', this.#onScroll);
        window.removeEventListener('pointermove', this.#move);
        window.removeEventListener('pointerup', this.#end);
        window.removeEventListener('pointercancel', this.#cancel);
      };
    });
  }

  start(event: PointerEvent, key: string): void {
    if (this.#drag !== null || this.#options.disabled() || event.button > 0) return;
    const handle = event.currentTarget as HTMLElement;
    const item = handle.closest('li');
    if (!item) return;
    event.preventDefault();
    handle.setPointerCapture?.(event.pointerId);
    const scroller = findScrollContainer(item);
    const { top, bottom } = scroller.bounds();
    const scrollTop = scroller.readTop();
    this.#scroller = scroller;
    this.#allowance = initialEdgeAllowance(event.clientY, top, bottom);
    this.#scrollRemainder = 0;
    this.#stopAutoScroll();
    this.#drag = {
      key,
      startY: event.clientY,
      startScrollTop: scrollTop,
      clientY: event.clientY,
      scrollTop,
      rowHeight: item.getBoundingClientRect().height,
      pointerId: event.pointerId,
    };
  }

  isDragging(key: string): boolean {
    return this.#drag !== null && this.#drag.key === key;
  }

  /** CSS transform for the dragged row, undefined for every other row. */
  offset(key: string): string | undefined {
    const drag = this.#drag;
    if (!drag || drag.key !== key || this.#from < this.#options.first) return undefined;
    // Clamp to valid slots so the dragged row never expands scrollHeight past the list end.
    const minDy = (this.#options.first - this.#from) * drag.rowHeight;
    const maxDy = (this.#options.rows().length - 1 - this.#from) * drag.rowHeight;
    const dy = Math.min(maxDy, Math.max(minDy, this.#dy(drag)));
    return `translateY(${dy - (this.#to - this.#from) * drag.rowHeight}px)`;
  }

  #dy(drag: Drag): number {
    return drag.clientY - drag.startY + (drag.scrollTop - drag.startScrollTop);
  }

  #positionOf(key: string): number {
    return this.#options.rows().findIndex((row) => row.key === key);
  }

  #onScroll = () => {
    const drag = this.#drag;
    const scroller = this.#scroller;
    if (!drag || !scroller) return;
    const scrollTop = scroller.readTop();
    if (scrollTop !== drag.scrollTop) this.#drag = { ...drag, scrollTop };
  };

  #move = (event: PointerEvent) => {
    const drag = this.#drag;
    if (!drag || event.pointerId !== drag.pointerId) return;
    const scroller = this.#scroller;
    const scrollTop = scroller ? scroller.readTop() : drag.scrollTop;
    this.#drag = { ...drag, clientY: event.clientY, scrollTop };
    if (!scroller) return;
    const { top, bottom } = scroller.bounds();
    this.#allowance = updateEdgeAllowance(this.#allowance, event.clientY, drag.startY, top, bottom);
    this.#syncAutoScroll(top, bottom);
  };

  #syncAutoScroll(top: number, bottom: number): void {
    const drag = this.#drag;
    if (!drag) return;
    const speed = edgeScrollSpeed(drag.clientY, top, bottom, this.#allowance);
    if (speed === 0) {
      this.#stopAutoScroll();
      return;
    }
    if (this.#frame === 0) {
      this.#lastFrameAt = null;
      this.#frame = requestAnimationFrame(this.#tick);
    }
  }

  #tick = (now: number) => {
    this.#frame = 0;
    const drag = this.#drag;
    const scroller = this.#scroller;
    if (!drag || !scroller) return;
    const { top, bottom } = scroller.bounds();
    const speed = edgeScrollSpeed(drag.clientY, top, bottom, this.#allowance);
    if (speed === 0) {
      this.#scrollRemainder = 0;
      return;
    }
    if (this.#lastFrameAt !== null) {
      const dt = Math.min(Math.max(0, (now - this.#lastFrameAt) / 1000), MAX_FRAME_DT_S);
      if (Math.sign(speed) !== Math.sign(this.#scrollRemainder)) this.#scrollRemainder = 0;
      // Keep fractional pixels so slow edge speeds do not stall on integer scrollTop.
      this.#scrollRemainder += speed * dt;
      const whole = Math.trunc(this.#scrollRemainder);
      if (whole !== 0) {
        this.#scrollRemainder -= whole;
        const before = scroller.readTop();
        scroller.scrollBy(whole);
        const after = scroller.readTop();
        if (after !== before) this.#drag = { ...drag, scrollTop: after };
        else this.#scrollRemainder = 0;
      }
    }
    this.#lastFrameAt = now;
    this.#frame = requestAnimationFrame(this.#tick);
  };

  #stopAutoScroll(): void {
    if (this.#frame !== 0) {
      cancelAnimationFrame(this.#frame);
      this.#frame = 0;
    }
    this.#lastFrameAt = null;
    this.#scrollRemainder = 0;
  }

  #end = (event: PointerEvent) => {
    if (!this.#drag || event.pointerId !== this.#drag.pointerId) return;
    const from = this.#from;
    const to = this.#to;
    this.#drag = null;
    if (from >= this.#options.first && from !== to) this.#options.onmove(from, to);
  };

  #cancel = (event: PointerEvent) => {
    if (this.#drag && event.pointerId === this.#drag.pointerId) this.#drag = null;
  };
}
