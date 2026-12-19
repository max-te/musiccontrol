/** Reactive stand-in for a live resource, so a test can change its state. */
export class FakeResource<T> {
  value = $state.raw<T | null>(null);
  error = $state<Error | null>(null);
  loading = $state(false);
  retries = 0;

  retry(): void {
    this.retries += 1;
  }
}
