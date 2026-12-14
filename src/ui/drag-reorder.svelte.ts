import { dropIndex, moved } from './queue-list';

type Drag = {
  /** Key of the dragged row: identity, not list position. */
  key: string;
  startY: number;
  dy: number;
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
            this.#drag.dy,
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
      window.addEventListener('pointermove', this.#move);
      window.addEventListener('pointerup', this.#end);
      window.addEventListener('pointercancel', this.#cancel);
      return () => {
        window.removeEventListener('pointermove', this.#move);
        window.removeEventListener('pointerup', this.#end);
        window.removeEventListener('pointercancel', this.#cancel);
      };
    });
  }

  start(event: PointerEvent, key: string): void {
    if (this.#options.disabled() || event.button > 0) return;
    const handle = event.currentTarget as HTMLElement;
    const item = handle.closest('li');
    if (!item) return;
    event.preventDefault();
    handle.setPointerCapture?.(event.pointerId);
    this.#drag = {
      key,
      startY: event.clientY,
      dy: 0,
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
    if (!drag || drag.key !== key) return undefined;
    return `translateY(${drag.dy - (this.#to - this.#from) * drag.rowHeight}px)`;
  }

  #positionOf(key: string): number {
    return this.#options.rows().findIndex((row) => row.key === key);
  }

  #move = (event: PointerEvent) => {
    if (!this.#drag || event.pointerId !== this.#drag.pointerId) return;
    this.#drag = { ...this.#drag, dy: event.clientY - this.#drag.startY };
  };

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
