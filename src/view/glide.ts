// Drawing helpers for smooth movement (M5.6, phase 1). Pure functions: they change nothing in the simulation.

import { cellKey, centroid, EDGE_INDICES, edgeKey, edgeWorld, neighbor, parseCell, type Pt } from '../sim/grid';

/**
 * Where a crew member is on the step from triangle `a` (centre) to the neighbouring triangle `b` (centre),
 * t = 0..1. The path bends through the middle of the edge they share, so the zigzag between triangle
 * centres is rounded off. Drawing only: the simulation still moves between centres.
 */
export function glideSegment(a: Pt, mid: Pt, b: Pt, t: number): Pt {
  const u = 1 - t;
  return [u * u * a[0] + 2 * u * t * mid[0] + t * t * b[0], u * u * a[1] + 2 * u * t * mid[1] + t * t * b[1]];
}

/** Midpoint of the edge that triangles `from` and `to` share, or null when they are not neighbours. */
export function sharedEdgeMid(from: string, to: string): Pt | null {
  const [i, j, d] = parseCell(from);
  for (const e of EDGE_INDICES) {
    if (cellKey(...neighbor(i, j, d, e)) !== to) continue;
    const [p, q] = edgeWorld(edgeKey(i, j, d, e));
    return [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
  }
  return null;
}

/** Position of a crew member on triangle `cell`, walking toward `next` (or standing still when next is null). */
export function crewPoint(cell: string, next: string | null, progress: number): Pt {
  const a = centroid(...parseCell(cell));
  if (next === null) return a;
  const b = centroid(...parseCell(next));
  const mid = sharedEdgeMid(cell, next);
  if (!mid) return a;
  return glideSegment(a, mid, b, Math.max(0, Math.min(1, progress)));
}

/**
 * Between two simulation steps the picture is extrapolated: `now` is the state after the last step,
 * `prev` the one before it, and f = 0..1 the share of the next step already elapsed on the clock.
 */
export function extrapolate(now: Pt, prev: Pt, f: number): Pt {
  return [now[0] + (now[0] - prev[0]) * f, now[1] + (now[1] - prev[1]) * f];
}

export type { Pt };
