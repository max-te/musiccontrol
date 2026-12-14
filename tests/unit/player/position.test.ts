import { describe, expect, it } from 'vite-plus/test';
import { positionAt } from '../../../src/lib/player/position';

describe('positionAt', () => {
  it('advances with wall-clock time while playing', () => {
    expect(positionAt({ base: 10, at: 1000, playing: true, duration: 100 }, 3500)).toBe(12.5);
  });

  it('stays put while paused', () => {
    expect(positionAt({ base: 10, at: 1000, playing: false, duration: 100 }, 9000)).toBe(10);
  });

  it('clamps to [0, duration]', () => {
    expect(positionAt({ base: 99, at: 0, playing: true, duration: 100 }, 5000)).toBe(100);
    expect(positionAt({ base: -1, at: 0, playing: false, duration: 100 }, 0)).toBe(0);
  });

  it('does not clamp when the duration is unknown', () => {
    expect(positionAt({ base: 5, at: 0, playing: true, duration: 0 }, 2000)).toBe(7);
  });
});
