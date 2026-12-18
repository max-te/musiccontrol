import { afterEach, describe, expect, it, vi } from 'vitest';
import { motionMs } from '../../../src/ui/motion';

function preferReducedMotion(reduce: boolean) {
  vi.spyOn(window, 'matchMedia').mockImplementation(
    (query) =>
      ({ matches: reduce && query === '(prefers-reduced-motion: reduce)' }) as MediaQueryList,
  );
}

describe('motionMs', () => {
  afterEach(() => vi.restoreAllMocks());

  it('keeps the duration by default', () => {
    preferReducedMotion(false);
    expect(motionMs(300)).toBe(300);
  });

  it('drops the duration when the visitor prefers reduced motion', () => {
    preferReducedMotion(true);
    expect(motionMs(300)).toBe(0);
  });
});
