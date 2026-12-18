/**
 * Returns `ms`, or 0 when the visitor prefers reduced motion. Use it for every Svelte transition
 * duration and delay, because Svelte runs transitions with the Web Animations API and the
 * reduced-motion rule in tokens.css does not reach those. Svelte reads the options when a
 * transition starts, so a changed system setting applies to the next transition.
 */
export function motionMs(ms: number): number {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : ms;
}
