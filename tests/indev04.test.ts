import { describe, expect, it } from 'vitest';
import { cellKey } from '../src/sim/grid';
import { createDefaultShip } from '../src/sim/defaultShip';
import { Ship, type ShipData } from '../src/sim/ship';
import {
  breachRandom, createSim, cutRandomCable, DAY_SECONDS, DT, grabChunkAt, repairBreachAt, type SimState, stepSim,
  CHUNK_LITERS, START_WATER,
} from '../src/sim/world';

const K = (i: number, j: number, d: number) => cellKey(i, j, d);

/** Strip of floor (cols × rows squares) with cables, pipes on all triangles. No walls: one room. */
function patch(cols = 60, rows = 3): Ship {
  const s = new Ship();
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      for (let d = 0; d < 4; d++) {
        s.setFloor(K(i, j, d), true);
        s.setCable(K(i, j, d), true);
        s.setPipe(K(i, j, d), true);
      }
    }
  }
  return s;
}

/** Cuts (or repairs) every triangle of one square. */
function cutSquare(s: Ship, i: number, j: number, cut: boolean): void {
  for (let d = 0; d < 4; d++) s.setCableBroken(K(i, j, d), cut);
}

/** Lcg: deterministic random numbers for the tests */
/** Nine bunks in row j: the crew lives on the ship and uses air, water and food (crew only exists on bunks). */
function crewBunks(s: Ship, j: number): void {
  // Bunks are 1 × 2 squares, two squares apart, from x = 20 so they stay clear of the reactor (x = 10) and the kuehler
  for (let i = 0; i < 9; i++) expect(s.placeMachine(K(20 + 2 * i, j, 0), 'koje')).toBe(true);
}

function lcg(seed: number): () => number {
  let x = seed;
  return () => {
    x = (x * 16807) % 2147483647;
    return x / 2147483647;
  };
}

function run(ship: Ship, sim: SimState, n: number) {
  let rep = stepSim(ship, sim, DT);
  for (let i = 1; i < n; i++) rep = stepSim(ship, sim, DT);
  return rep;
}

describe('cable repair and ring circuits', () => {
  /** Reactor with cooler at the left, one console at the right, a corridor of three rows in between. */
  function grid(): Ship {
    const s = patch(60, 3);
    expect(s.placeMachine(K(10, 1, 0), 'reaktor')).toBe(true);
    expect(s.placeMachine(K(14, 1, 0), 'kuehler')).toBe(true);
    expect(s.placeMachine(K(50, 1, 0), 'konsole')).toBe(true);
    return s;
  }

  it('a ring keeps the power on when one part of the ring is cut', () => {
    const s = grid();
    cutSquare(s, 30, 1, true);
    const rep = run(s, createSim(s), 5);
    expect(rep.powered.has(K(50, 1, 0))).toBe(true);
    expect(rep.issues.has(K(50, 1, 0))).toBe(false);
  });

  it('a cut that separates the console from the reactor switches it off and explains why', () => {
    const s = grid();
    for (let j = 0; j < 3; j++) cutSquare(s, 30, j, true);
    const rep = run(s, createSim(s), 5);
    expect(rep.unpowered.has(K(50, 1, 0))).toBe(true);
    expect(rep.issues.get(K(50, 1, 0))?.text).toContain('cut off from every reactor');
  });

  it('repairing the cable restores the power', () => {
    const s = grid();
    for (let j = 0; j < 3; j++) cutSquare(s, 30, j, true);
    const sim = createSim(s);
    run(s, sim, 3);
    for (let j = 0; j < 3; j++) cutSquare(s, 30, j, false);
    const rep = run(s, sim, 3);
    expect(rep.powered.has(K(50, 1, 0))).toBe(true);
  });

  it('a cut cable is only possible where a cable exists', () => {
    const s = new Ship();
    s.setFloor(K(0, 0, 0), true);
    expect(s.setCableBroken(K(0, 0, 0), true)).toBe(false);
  });

  it('cutRandomCable cuts an intact cable and never cuts the same one twice', () => {
    const s = grid();
    const rng = lcg(3);
    const first = cutRandomCable(s, rng);
    expect(first).not.toBeNull();
    expect(s.brokenCables.has(first!)).toBe(true);
    const second = cutRandomCable(s, rng);
    expect(second).not.toBe(first);
  });
});

describe('oxygen outlets and pipes', () => {
  it('outlets are only placed on floor and are removed with the floor', () => {
    const s = patch(10, 1);
    expect(s.placeMachine(K(99, 0, 0), 'o2auslass')).toBe(false);
    expect(s.placeMachine(K(3, 0, 0), 'o2auslass')).toBe(true);
    s.setFloor(K(3, 0, 0), false);
    expect(s.machines.size).toBe(0);
  });
});

describe('biomass, food and wastewater', () => {
  it('a hydroponic bed without biomass reports why', () => {
    const s = patch(60, 3);
    s.placeMachine(K(10, 1, 0), 'reaktor');
    s.placeMachine(K(14, 1, 0), 'kuehler');
    s.placeMachine(K(40, 1, 0), 'hydro');
    const rep = run(s, createSim(s), 3);
    expect(rep.issues.get(K(40, 1, 0))?.text).toContain('no biomass');
  });

  it('algae tanks produce biomass that hydroponic beds use', () => {
    const s = patch(60, 3);
    s.placeMachine(K(10, 1, 0), 'reaktor');
    s.placeMachine(K(14, 1, 0), 'kuehler');
    s.placeMachine(K(40, 1, 0), 'algentank');
    s.placeMachine(K(50, 1, 0), 'hydro');
    const sim = createSim(s);
    const rep = run(s, sim, 100);
    expect(rep.biomass).toBeGreaterThan(0);
  });

  it('without a recycler the wastewater piles up; with one it is processed', () => {
    const none = patch(60, 3);
    crewBunks(none, 0);
    expect(none.placeMachine(K(10, 1, 0), 'reaktor')).toBe(true);
    expect(none.placeMachine(K(14, 1, 0), 'kuehler')).toBe(true);
    const simNone = createSim(none);
    // two game days: the crew drinks when thirsty, so the wastewater builds up over time
    const repNone = run(none, simNone, Math.round((2 * DAY_SECONDS) / DT));

    const with_ = patch(60, 3);
    crewBunks(with_, 0);
    expect(with_.placeMachine(K(10, 1, 0), 'reaktor')).toBe(true);
    expect(with_.placeMachine(K(14, 1, 0), 'kuehler')).toBe(true);
    expect(with_.placeMachine(K(40, 1, 0), 'aufbereiter')).toBe(true);
    const simWith = createSim(with_);
    const repWith = run(with_, simWith, Math.round((2 * DAY_SECONDS) / DT));

    expect(repNone.wastewater).toBeGreaterThan(20);
    expect(repWith.wastewater).toBeLessThan(repNone.wastewater);
  });
});

describe('ice chunks', () => {
  it('the first chunk arrives early, within reach of the hull', () => {
    const s = patch(10, 3);
    const sim = createSim(s, lcg(11));
    expect(sim.ice).toBe(0);
    run(s, sim, 300); // 30 s
    expect(sim.chunks.length).toBeGreaterThan(0);
    const c = sim.chunks[0];
    // Outside the hull, but not far away
    expect(c.x < 0 || c.x > 10 || c.y < 0 || c.y > 3).toBe(true);
  });

  it('grabbing a chunk puts its ice into the hangar; a far away chunk is not grabbable', () => {
    const s = patch(10, 3);
    const sim = createSim(s, lcg(11));
    run(s, sim, 300);
    const c = sim.chunks[0];
    expect(grabChunkAt(sim, [c.x, c.y])).toBe(CHUNK_LITERS);
    expect(sim.ice).toBe(CHUNK_LITERS);
    expect(grabChunkAt(sim, [1000, 1000])).toBe(0);
  });

  it('chunks drift out of reach and disappear', () => {
    const s = patch(10, 3);
    const sim = createSim(s, lcg(11));
    sim.nextChunkAt = Infinity;
    sim.chunks.push({ id: 99, x: 40, y: 40, vx: 0, vy: 0, liters: CHUNK_LITERS, ttl: 100 });
    run(s, sim, 2);
    expect(sim.chunks.find((c) => c.id === 99)).toBeUndefined();
  });

  it('without ice the melter reports why', () => {
    const s = patch(10, 3);
    s.placeMachine(K(1, 1, 0), 'reaktor');
    s.placeMachine(K(5, 1, 0), 'kuehler');
    s.placeMachine(K(8, 1, 0), 'schmelzer');
    const sim = createSim(s, lcg(1));
    sim.nextChunkAt = Infinity;
    const rep = run(s, sim, 3);
    expect(rep.issues.get(K(8, 1, 0))?.text).toContain('no ice');
  });
});

describe('breaches', () => {
  it('a breach can be repaired by pointing at it', () => {
    const s = patch(10, 3);
    const sim = createSim(s, lcg(5));
    const e = breachRandom(s, sim, lcg(9))!;
    expect(sim.breaches).toEqual([e]);
    const mid = (() => {
      // midpoint of the breach edge
      const [p, q] = e.split(';').map((x) => x.split(',').map(Number));
      return [(p[0] + q[0]) / 4, (p[1] + q[1]) / 4] as const;
    })();
    expect(repairBreachAt(sim, [mid[0], mid[1]])).toBe(e);
    expect(sim.breaches).toEqual([]);
  });

  it('pointing away from a breach repairs nothing', () => {
    const s = patch(10, 3);
    const sim = createSim(s, lcg(5));
    breachRandom(s, sim, lcg(9));
    expect(repairBreachAt(sim, [500, 500])).toBeNull();
    expect(sim.breaches.length).toBe(1);
  });
});

describe('save format 7', () => {
  it('saves outlets and cut cables, and loads version 4 and 5 files', () => {
    const s = patch(10, 1);
    expect(s.placeMachine(K(2, 0, 0), 'o2auslass')).toBe(true);
    s.setCableBroken(K(3, 0, 1), true);
    const data = JSON.parse(JSON.stringify(s.toJSON())) as ShipData;
    expect(data.version).toBe(21);
    const back = Ship.fromJSON(data);
    expect(back.machineAt(K(2, 0, 0))?.type).toBe('o2auslass');
    expect(back.brokenCables.has(K(3, 0, 1))).toBe(true);

    const v4 = { format: 'raumschiff-dreieck', version: 4, floor: [K(0, 0, 0)], walls: [], doors: [], cables: [K(0, 0, 0)], pipes: [] };
    const old = Ship.fromJSON(v4);
    expect(old.floor.size).toBe(1);
    expect(old.brokenCables.size).toBe(0);

    // A version 5 vent becomes an outlet
    const v5 = { format: 'raumschiff-dreieck', version: 5, floor: [K(1, 0, 0), K(1, 0, 1), K(1, 0, 2), K(1, 0, 3)], walls: [], doors: [], cables: [], pipes: [], vents: [K(1, 0, 0)] };
    const conv = Ship.fromJSON(v5);
    expect(conv.machineAt(K(1, 0, 0))?.type).toBe('o2auslass');
  });
});

describe('example ship over 30 days', () => {
  /** Collects every chunk that is in reach, like a player with the grab tool. */
  function playDays(days: number, grab: boolean) {
    const ship = createDefaultShip();
    const sim = createSim(ship, lcg(7));
    let rep = stepSim(ship, sim, DT);
    let lowestWater = Infinity;
    const steps = Math.round((days * DAY_SECONDS) / DT);
    for (let s = 1; s < steps; s++) {
      if (grab) for (const c of [...sim.chunks]) grabChunkAt(sim, [c.x, c.y], 2);
      rep = stepSim(ship, sim, DT);
      lowestWater = Math.min(lowestWater, sim.water);
    }
    return { rep, sim, lowestWater };
  }

  it('with the ice chunks collected, crew, air and food stay alive for 30 days', () => {
    const { rep, sim } = playDays(30, true);
    expect(sim.water).toBeGreaterThan(0);
    expect(rep.foodDays).toBeGreaterThan(5);
    expect(rep.avgO2).toBeGreaterThan(15);
    expect(sim.food).toBeGreaterThan(0);
  }, 1_500_000);

  it('without ice the water runs out within a few weeks', () => {
    const { rep, lowestWater } = playDays(30, false);
    expect(lowestWater).toBe(0);
    expect(rep.warnings.some((w) => w.includes('drinking water'))).toBe(true);
    expect(START_WATER).toBeGreaterThan(0);
  }, 1_500_000);
});
