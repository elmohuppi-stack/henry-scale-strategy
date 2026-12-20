// Joins edges into continuous outlines (M5.6, phase 4): hull and walls are drawn as one line per outline,
// so the corners join cleanly and no seams show between neighbouring rooms. Pure functions.

import { edgeWorld, type Pt } from '../sim/grid';

/** Key of a corner point, rounded so that touching edges meet exactly. */
function pointKey(p: Pt): string {
  return `${Math.round(p[0] * 1000)},${Math.round(p[1] * 1000)}`;
}

/**
 * Chains edges into polylines. A chain runs from a corner along connected edges until it closes or
 * reaches a corner with no further edge. Every edge is used once.
 */
export function chainEdges(edges: Iterable<string>): Pt[][] {
  const byPoint = new Map<string, { edge: number; end: Pt; other: Pt }[]>();
  const segs: [Pt, Pt][] = [];
  for (const e of edges) {
    const [a, b] = edgeWorld(e);
    const n = segs.length;
    segs.push([a, b]);
    for (const [p, q] of [[a, b], [b, a]] as [Pt, Pt][]) {
      const k = pointKey(p);
      const list = byPoint.get(k) ?? [];
      list.push({ edge: n, end: p, other: q });
      byPoint.set(k, list);
    }
  }
  const used = new Set<number>();
  const chains: Pt[][] = [];
  for (let start = 0; start < segs.length; start++) {
    if (used.has(start)) continue;
    used.add(start);
    const [a, b] = segs[start];
    const chain: Pt[] = [a, b];
    // Extend forward from the end, then backward from the start
    for (let side = 0; side < 2; side++) {
      for (;;) {
        const tip = side === 0 ? chain[chain.length - 1] : chain[0];
        const next = (byPoint.get(pointKey(tip)) ?? []).find((c) => !used.has(c.edge));
        if (!next) break;
        used.add(next.edge);
        if (side === 0) chain.push(next.other);
        else chain.unshift(next.other);
      }
      if (side === 0) chain.reverse();
    }
    chains.push(chain);
  }
  return chains;
}
