/** Holds a committed value until `source()` changes or `ms` pass. */
export class HeldValue<T> {
  readonly #source: () => unknown;
  readonly #ms: number;
  #held = $state.raw<{ value: T; snapshot: unknown } | null>(null);
  #timer: ReturnType<typeof setTimeout> | undefined;

  constructor(source: () => unknown, ms = 1500) {
    this.#source = source;
    this.#ms = ms;
  }

  get value(): T | null {
    const held = this.#held;
    return held && Object.is(this.#source(), held.snapshot) ? held.value : null;
  }

  hold(value: T): void {
    clearTimeout(this.#timer);
    this.#held = { value, snapshot: this.#source() };
    this.#timer = setTimeout(() => (this.#held = null), this.#ms);
  }

  release(): void {
    clearTimeout(this.#timer);
    this.#held = null;
  }
}
