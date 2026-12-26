import { describe, expect, it } from 'vitest';
import { cellKey } from '../src/sim/grid';
import { Ship } from '../src/sim/ship';
import { addJob } from '../src/sim/jobs';
import { createSim, DT, stepSim } from '../src/sim/world';
import { wallRing } from './helpers/walls';

const K = (i: number, j: number, d: number) => cellKey(i, j, d);

function lcg(seed: number): () => number {
  let x = seed;
  return () => {
    x = (x * 16807) % 2147483647;
    return x / 2147483647;
  };
}

/** Three squares of floor with one bunk: enough for a crew member to walk to a chunk. */
function room(): Ship {
  const s = new Ship();
  for (let i = 0; i < 3; i++) for (let d = 0; d < 4; d++) s.setFloor(K(i, 0, d), true);
  wallRing(s, 3, 1);
  expect(s.placeMachine(K(0, 0, 0), 'koje')).toBe(true);
  return s;
}

describe('ice haul (M5.5, section 2)', () => {
  it('a crew member hauls a chunk: its ice reaches the hangar and the chunk is gone', () => {
    const ship = room();
    const sim = createSim(ship, lcg(3));
    sim.chunks.push({ id: 99, x: 2.5, y: 0.5, vx: 0, vy: 0, liters: 40, ttl: 1e6 });
    addJob(ship.crewState!.jobs, { kind: 'haul', cell: K(2, 0, 0), to: null, chunk: 99 });
    const before = sim.ice;
    for (let t = 0; t < 120 / DT; t++) stepSim(ship, sim, DT);
    expect(sim.chunks.find((c) => c.id === 99)).toBeUndefined();
    expect(sim.ice - before).toBeCloseTo(40);
    expect(ship.crewState!.jobs.some((j) => j.kind === 'haul')).toBe(false);
  });

  it('a haul job whose chunk has drifted away finishes without adding ice', () => {
    const ship = room();
    const sim = createSim(ship, lcg(5));
    addJob(ship.crewState!.jobs, { kind: 'haul', cell: K(2, 0, 0), to: null, chunk: 1234 });
    const before = sim.ice;
    for (let t = 0; t < 120 / DT; t++) stepSim(ship, sim, DT);
    expect(sim.ice).toBe(before);
    expect(ship.crewState!.jobs.some((j) => j.kind === 'haul')).toBe(false);
  });
});
