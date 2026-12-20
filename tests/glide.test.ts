import { describe, expect, it } from 'vitest';
import { cellKey, neighbor, EDGE_INDICES, edgeKey, edgeWorld } from '../src/sim/grid';
import { chainEdges } from '../src/view/outlines';
import { crewPoint, extrapolate, glideSegment, sharedEdgeMid } from '../src/view/glide';

describe('smooth crew movement (M5.6 phase 1)', () => {
  it('a glide starts at the first centre and ends at the second', () => {
    expect(glideSegment([0, 0], [1, 0], [2, 0], 0)).toEqual([0, 0]);
    expect(glideSegment([0, 0], [1, 0], [2, 0], 1)).toEqual([2, 0]);
  });

  it('the glide bends through the edge midpoint instead of going straight', () => {
    const mid = glideSegment([0, 0], [1, 1], [2, 0], 0.5);
    expect(mid[0]).toBeCloseTo(1);
    expect(mid[1]).toBeCloseTo(0.5);
  });

  it('two neighbouring triangles share an edge; distant ones do not', () => {
    const a = cellKey(0, 0, 0);
    const b = cellKey(...neighbor(0, 0, 0, EDGE_INDICES[0]));
    expect(sharedEdgeMid(a, b)).not.toBeNull();
    expect(sharedEdgeMid(a, cellKey(5, 5, 2))).toBeNull();
  });

  it('crewPoint stands still without a next triangle', () => {
    const p = crewPoint(cellKey(0, 0, 0), null, 0.7);
    expect(p).toEqual(crewPoint(cellKey(0, 0, 0), null, 0));
  });

  it('extrapolation moves on from the last step by the share of the next step', () => {
    expect(extrapolate([2, 0], [1, 0], 0)).toEqual([2, 0]);
    expect(extrapolate([2, 0], [1, 0], 0.5)).toEqual([2.5, 0]);
  });
});

describe('outlines (M5.6 phase 4)', () => {
  it('a closed loop of edges becomes one chain that returns to its start', () => {
    const edges = [0, 1, 2].map((d) => edgeKey(0, 0, d, EDGE_INDICES[0]));
    const all = [...new Set(edges)];
    const chains = chainEdges(all);
    const total = chains.reduce((n, c) => n + c.length - 1, 0);
    expect(total).toBe(all.length);
    for (const c of chains) expect(c.length).toBeGreaterThanOrEqual(2);
    // Every edge's end points appear in a chain
    const first = edgeWorld(all[0])[0];
    expect(chains.some((c) => c.some((p) => Math.abs(p[0] - first[0]) < 1e-9 && Math.abs(p[1] - first[1]) < 1e-9))).toBe(true);
  });

  it('separate edges make separate chains', () => {
    const chains = chainEdges([edgeKey(0, 0, 0, 0), edgeKey(9, 9, 1, 1)]);
    expect(chains.length).toBe(2);
  });
});
