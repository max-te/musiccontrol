/**
 * Runs Kodi commands one after another, so overlapping taps (a double tap, a play during a queue
 * edit) can't interleave their JSON-RPC calls. A failed command does not block the next one.
 */
export class CommandQueue {
  #tail: Promise<unknown> = Promise.resolve();

  run<T>(command: () => Promise<T>): Promise<T> {
    const result = this.#tail.then(command);
    this.#tail = result.catch(() => {});
    return result;
  }
}
