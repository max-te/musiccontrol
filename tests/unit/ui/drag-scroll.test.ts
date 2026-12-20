import { describe, expect, it } from 'vitest';
import {
  EDGE_SCROLL_MAX_PX_PER_S,
  EDGE_SCROLL_ZONE_PX,
  EDGE_UNLOCK_DELTA_PX,
  edgeScrollSpeed,
  edgeZoneSize,
  initialEdgeAllowance,
  updateEdgeAllowance,
} from '../../../src/ui/drag-scroll';

describe('edgeZoneSize', () => {
  it('uses the full edge zone on tall scrollports', () => {
    expect(edgeZoneSize(800)).toBe(EDGE_SCROLL_ZONE_PX);
  });

  it('caps the edge zone to a third of short scrollports', () => {
    expect(edgeZoneSize(120)).toBe(40);
  });

  it('returns zero for non-positive heights', () => {
    expect(edgeZoneSize(0)).toBe(0);
    expect(edgeZoneSize(-50)).toBe(0);
  });
});

describe('edgeScrollSpeed', () => {
  it('returns zero inside the middle dead zone', () => {
    expect(edgeScrollSpeed(300, 0, 600)).toBe(0);
    expect(edgeScrollSpeed(EDGE_SCROLL_ZONE_PX, 0, 600)).toBe(0);
    expect(edgeScrollSpeed(600 - EDGE_SCROLL_ZONE_PX, 0, 600)).toBe(0);
  });

  it('ramps quadratically toward the top and bottom edges', () => {
    const midTop = edgeScrollSpeed(EDGE_SCROLL_ZONE_PX / 2, 0, 600);
    expect(midTop).toBeCloseTo(-EDGE_SCROLL_MAX_PX_PER_S * 0.25);

    const midBottom = edgeScrollSpeed(600 - EDGE_SCROLL_ZONE_PX / 2, 0, 600);
    expect(midBottom).toBeCloseTo(EDGE_SCROLL_MAX_PX_PER_S * 0.25);
  });

  it('clamps speed at and beyond the outer edges', () => {
    expect(edgeScrollSpeed(0, 0, 600)).toBe(-EDGE_SCROLL_MAX_PX_PER_S);
    expect(edgeScrollSpeed(-40, 0, 600)).toBe(-EDGE_SCROLL_MAX_PX_PER_S);
    expect(edgeScrollSpeed(600, 0, 600)).toBe(EDGE_SCROLL_MAX_PX_PER_S);
    expect(edgeScrollSpeed(650, 0, 600)).toBe(EDGE_SCROLL_MAX_PX_PER_S);
  });

  it('returns zero when scrollport height is zero or negative', () => {
    expect(edgeScrollSpeed(0, 100, 100)).toBe(0);
    expect(edgeScrollSpeed(50, 100, 80)).toBe(0);
  });

  it('respects edge allowance flags', () => {
    expect(edgeScrollSpeed(0, 0, 600, { up: false, down: true })).toBe(0);
    expect(edgeScrollSpeed(600, 0, 600, { up: true, down: false })).toBe(0);
  });
});

describe('edge allowance', () => {
  it('allows both edges when dragging starts in the middle', () => {
    expect(initialEdgeAllowance(300, 0, 600)).toEqual({ up: true, down: true });
  });

  it('suppresses the top edge when starting near the top', () => {
    const startY = 20;
    const initial = initialEdgeAllowance(startY, 0, 600);
    expect(initial).toEqual({ up: false, down: true });

    // Moving down inside the top edge does not unlock upward scrolling.
    const movedDown = updateEdgeAllowance(initial, startY + 20, startY, 0, 600);
    expect(movedDown).toEqual({ up: false, down: true });

    // Moving further up unlocks upward scrolling.
    const movedUp = updateEdgeAllowance(initial, startY - EDGE_UNLOCK_DELTA_PX, startY, 0, 600);
    expect(movedUp).toEqual({ up: true, down: true });

    // Leaving the top edge also unlocks upward scrolling.
    const leftEdge = updateEdgeAllowance(initial, EDGE_SCROLL_ZONE_PX, startY, 0, 600);
    expect(leftEdge).toEqual({ up: true, down: true });
  });

  it('suppresses the bottom edge when starting near the bottom', () => {
    const startY = 580;
    const initial = initialEdgeAllowance(startY, 0, 600);
    expect(initial).toEqual({ up: true, down: false });

    // Moving up inside the bottom edge does not unlock downward scrolling.
    const movedUp = updateEdgeAllowance(initial, startY - 20, startY, 0, 600);
    expect(movedUp).toEqual({ up: true, down: false });

    // Moving further down unlocks downward scrolling.
    const movedDown = updateEdgeAllowance(initial, startY + EDGE_UNLOCK_DELTA_PX, startY, 0, 600);
    expect(movedDown).toEqual({ up: true, down: true });

    // Leaving the bottom edge also unlocks downward scrolling.
    const leftEdge = updateEdgeAllowance(initial, 600 - EDGE_SCROLL_ZONE_PX, startY, 0, 600);
    expect(leftEdge).toEqual({ up: true, down: true });
  });
});
