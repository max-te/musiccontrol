/** Player position anchored at a wall-clock timestamp; extrapolated locally between events. */
export type PositionClock = {
  /** position in seconds at `at` */
  base: number;
  /** Date.now() when base was measured */
  at: number;
  playing: boolean;
  /** seconds; 0 if unknown */
  duration: number;
};

export function positionAt(clock: PositionClock, nowMs: number): number {
  const raw = clock.playing ? clock.base + (nowMs - clock.at) / 1000 : clock.base;
  const clamped = clock.duration > 0 ? Math.min(raw, clock.duration) : raw;
  return Math.max(0, clamped);
}
