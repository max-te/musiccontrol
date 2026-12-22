export const QUEUE_PANEL_STORAGE_KEY = 'mc.queuePanel';

/**
 * Whether the queue panel shows. The docked panel takes its own column, so it starts open and this
 * device remembers when it was closed. The drawer covers the page, so it always starts closed.
 */
export class QueuePanelState {
  readonly #storage: Storage;
  readonly #isDocked: () => boolean;
  #dockedOpen = $state(true);
  #drawerOpen = $state(false);

  constructor(storage: Storage, isDocked: () => boolean) {
    this.#storage = storage;
    this.#isDocked = isDocked;
    this.#dockedOpen = storage.getItem(QUEUE_PANEL_STORAGE_KEY) !== 'closed';
  }

  get open(): boolean {
    return this.#isDocked() ? this.#dockedOpen : this.#drawerOpen;
  }

  toggle(): void {
    this.#setOpen(!this.open);
  }

  close(): void {
    this.#setOpen(false);
  }

  closeDrawer(): void {
    this.#drawerOpen = false;
  }

  #setOpen(open: boolean): void {
    if (!this.#isDocked()) {
      this.#drawerOpen = open;
      return;
    }
    this.#dockedOpen = open;
    if (open) this.#storage.removeItem(QUEUE_PANEL_STORAGE_KEY);
    else this.#storage.setItem(QUEUE_PANEL_STORAGE_KEY, 'closed');
  }
}
