export type Toast = { id: number; message: string; kind: 'error' | 'info' };

const DURATION_MS = 4000;

class ToastQueue {
  items = $state<Toast[]>([]);
  #nextId = 1;

  show(message: string, kind: Toast['kind'] = 'error'): void {
    const toast = { id: this.#nextId++, message, kind };
    this.items = [...this.items, toast];
    setTimeout(() => this.dismiss(toast.id), DURATION_MS);
  }

  dismiss(id: number): void {
    this.items = this.items.filter((toast) => toast.id !== id);
  }
}

export const toasts = new ToastQueue();

/** Run a user-triggered action; on failure log it and show `message`. Never rejects. */
export async function withErrorToast<T>(
  action: () => Promise<T>,
  message: string,
): Promise<T | undefined> {
  try {
    return await action();
  } catch (error) {
    console.error(message, error);
    toasts.show(message);
    return undefined;
  }
}
