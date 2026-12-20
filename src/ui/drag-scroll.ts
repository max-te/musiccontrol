/** Edge trigger zone thickness in pixels. */
export const EDGE_SCROLL_ZONE_PX = 72;
/** Maximum auto-scroll velocity in pixels per second. */
export const EDGE_SCROLL_MAX_PX_PER_S = 900;
/** Movement toward a starting edge required before auto-scroll unlocks there. */
export const EDGE_UNLOCK_DELTA_PX = 4;

export type EdgeAllowance = { up: boolean; down: boolean };

/** Effective edge zone height, capped to a third of short scrollports. */
export function edgeZoneSize(height: number): number {
  return Math.max(0, Math.min(EDGE_SCROLL_ZONE_PX, height / 3));
}

/** Suppresses auto-scroll in whichever edge zone the drag started inside. */
export function initialEdgeAllowance(clientY: number, top: number, bottom: number): EdgeAllowance {
  const edge = edgeZoneSize(bottom - top);
  return {
    up: clientY >= top + edge,
    down: clientY <= bottom - edge,
  };
}

/** Unlocks a suppressed edge once the pointer leaves it or moves further into it. */
export function updateEdgeAllowance(
  allowance: EdgeAllowance,
  clientY: number,
  startY: number,
  top: number,
  bottom: number,
): EdgeAllowance {
  if (allowance.up && allowance.down) return allowance;
  const edge = edgeZoneSize(bottom - top);
  return {
    up: allowance.up || clientY >= top + edge || clientY <= startY - EDGE_UNLOCK_DELTA_PX,
    down: allowance.down || clientY <= bottom - edge || clientY >= startY + EDGE_UNLOCK_DELTA_PX,
  };
}

/** Signed scroll velocity in pixels per second; negative scrolls up, positive down. */
export function edgeScrollSpeed(
  clientY: number,
  top: number,
  bottom: number,
  allowance: EdgeAllowance = { up: true, down: true },
): number {
  const edge = edgeZoneSize(bottom - top);
  if (edge <= 0) return 0;
  if (allowance.up && clientY < top + edge) {
    const depth = Math.min(1, (top + edge - clientY) / edge);
    return -EDGE_SCROLL_MAX_PX_PER_S * depth * depth;
  }
  if (allowance.down && clientY > bottom - edge) {
    const depth = Math.min(1, (clientY - (bottom - edge)) / edge);
    return EDGE_SCROLL_MAX_PX_PER_S * depth * depth;
  }
  return 0;
}
