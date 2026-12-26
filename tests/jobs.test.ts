import { describe, expect, it } from 'vitest';
import { cellKey, EDGE_INDICES, edgeKey, neighbor } from '../src/sim/grid';
import { Ship } from '../src/sim/ship';
import { emptyAir } from '../src/sim/air';
import { keepAir } from './helpers/air';
import { addCorpseJobs, addJob, addRepairJobs, type Job, skillLevel, skillSpeed, SOFT_MAX, xpToNext } from '../src/sim/jobs';
import { type Corpse, type CrewMember, newMember, sickbayCells, stepCrew, type CrewWorld, condition } from '../src/sim/crew';
import { stepContamination } from '../src/sim/contam';
import { DAY_SECONDS } from '../src/sim/constants';
import { DT } from '../src/sim/world';
import { wallRing } from './helpers/walls';

const K = (i: number, j: number, d: number) => cellKey(i, j, d);

/** A room of cols × rows squares with floor (no walls, no doors) and the given bunks (anchor squares, triangle 0). */
function room(cols: number, rows: number, bunks: [number, number][] = []): Ship {
  const s = new Ship();
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) for (let d = 0; d < 4; d++) s.setFloor(K(i, j, d), true);
  for (const [i, j] of bunks) expect(s.placeMachine(K(i, j, 0), 'koje')).toBe(true);
  return s;
}

/** Contamination pairs of a ship's floor (each neighbor pair once, with its edge key). */
function pairsOf(ship: Ship): [string, string, string, boolean][] {
  const out: [string, string, string, boolean][] = [];
  for (const k of ship.floor) {
    const [i, j, d] = k.split(',').map(Number);
    for (const e of EDGE_INDICES) {
      const n = cellKey(...neighbor(i, j, d, e));
      if (ship.floor.has(n) && k < n) out.push([k, n, edgeKey(i, j, d, e), false]);
    }
  }
  return out;
}

/** A crew world on a ship, as the simulation would build it (no power, no food or water shortage). */
function worldOf(
  ship: Ship,
  crew: CrewMember[],
  opts: { corpses?: Corpse[]; jobs?: Job[]; powered?: string[]; rng?: () => number } = {},
): CrewWorld {
  const air = emptyAir(ship);
  return {
    crew,
    corpses: opts.corpses ?? [],
    jobs: opts.jobs ?? [],
    contamination: {},
    stats: { buried: 0, jettisoned: 0 },
    ...air,
    food: 100,
    water: 100,
    wastewater: 0,
    rng: opts.rng ?? (() => 0.99),
    notes: [],
    breaches: [],
    powered: new Set(opts.powered ?? []), items: {}, storage: {},
  };
}

/** Runs the crew for `seconds` with the given action each step. Returns the action kinds seen. */
function runCrew(ship: Ship, world: CrewWorld, seconds: number, onStep?: () => void): Set<string> {
  const seen = new Set<string>();
  for (let t = 0; t < seconds / DT; t++) {
    addRepairJobs(ship, world, world.jobs);
    addCorpseJobs(ship, world.corpses, world.jobs);
    keepAir(ship, world);
    stepCrew(ship, world, DT, new Set());
    for (const c of world.crew) if (c.action) seen.add(c.action.kind);
    onStep?.();
  }
  return seen;
}

describe('skills (M5b)', () => {
  it('levels start at 0, rise linearly to the soft maximum of 30, then need exponentially more experience', () => {
    expect(skillLevel(0)).toBe(0);
    expect(skillSpeed(0)).toBe(1);
    let xp = 0;
    for (let l = 0; l < SOFT_MAX; l++) xp += xpToNext(l);
    expect(skillLevel(xp - 0.001)).toBe(SOFT_MAX - 1);
    expect(skillLevel(xp)).toBe(SOFT_MAX);
    expect(skillSpeed(xp)).toBe(2);
    expect(xpToNext(SOFT_MAX + 1) / xpToNext(SOFT_MAX)).toBeCloseTo(1.25);
  });
});

describe('jobs (M5b)', () => {
  it('a broken cable becomes a repair job, and a crew member fixes it', () => {
    const ship = room(4, 1, [[0, 0]]);
    const cable = K(2, 0, 1);
    expect(ship.setCable(cable, true)).toBe(true);
    expect(ship.setCableBroken(cable, true)).toBe(true);
    const crew = [newMember(1, 'Ada', K(0, 0, 0), K(0, 0, 0))];
    const world = worldOf(ship, crew);
    runCrew(ship, world, 120);
    expect(ship.brokenCables.has(cable)).toBe(false);
    expect(world.jobs.length).toBe(0);
  });

  it('a build job places the machine when the work is done', () => {
    const ship = room(4, 1, [[0, 0]]);
    const spot = K(2, 0, 0);
    const crew = [newMember(1, 'Ada', K(0, 0, 0), K(0, 0, 0))];
    const jobs: Job[] = [];
    addJob(jobs, { kind: 'build', cell: spot, to: null, machine: 'batterie', facing: 0 });
    const world = worldOf(ship, crew, { jobs });
    expect(ship.machines.get(spot)).toBeUndefined();
    runCrew(ship, world, 60);
    expect(ship.machines.get(spot)).toBe('batterie');
    expect(world.jobs.length).toBe(0);
    expect(crew[0].skills.construction).toBeGreaterThan(0);
  });

  it('a crew member with priority 0 for a job kind does not take that job', () => {
    const ship = room(4, 1, [[0, 0]]);
    const crew = [newMember(1, 'Ada', K(0, 0, 0), K(0, 0, 0))];
    crew[0].priority.build = 0;
    const jobs: Job[] = [];
    addJob(jobs, { kind: 'build', cell: K(2, 0, 0), to: null, machine: 'batterie', facing: 0 });
    const world = worldOf(ship, crew, { jobs });
    runCrew(ship, world, 60);
    expect(world.jobs.length).toBe(1);
    expect(ship.machines.get(K(2, 0, 0))).toBeUndefined();
  });

  it('done-when: a relocated algae tank is dismantled, carried and rebuilt; the crew eats and sleeps in between', () => {
    const ship = room(9, 3, [[0, 0]]);
    const from = K(4, 1, 0);
    const to = K(7, 1, 0);
    expect(ship.placeMachine(from, 'algentank', 0)).toBe(true);
    const crew = [newMember(1, 'Ada', K(0, 0, 0), K(0, 0, 0))];
    crew[0].food = 0.25;
    crew[0].rest = 0.25;
    const jobs: Job[] = [];
    addJob(jobs, { kind: 'relocate', cell: from, to, machine: 'algentank', facing: 0, from });
    const world = worldOf(ship, crew, { jobs });
    const seen = runCrew(ship, world, 400, () => {
      // The tank is in hand while it is carried
      if (crew[0].carrying) expect(ship.machines.get(from)).toBeUndefined();
    });
    expect(world.jobs.length).toBe(0);
    expect(ship.machines.get(from)).toBeUndefined();
    expect(ship.machines.get(to)).toBe('algentank');
    expect(crew[0].carrying).toBeNull();
    expect(crew[0].state).not.toBe('dead');
    expect(seen.has('eat')).toBe(true);
    expect(seen.has('sleep')).toBe(true);
    expect(seen.has('job')).toBe(true);
    expect(crew[0].food).toBeGreaterThan(0.25);
  });

  it('a relocation waits with the machine in hand when the new spot is not free', () => {
    const ship = room(9, 3, [[0, 0]]);
    const from = K(4, 1, 0);
    const to = K(7, 1, 0);
    expect(ship.placeMachine(from, 'algentank', 0)).toBe(true);
    expect(ship.placeMachine(to, 'koje', 0)).toBe(true); // blocks the target
    const crew = [newMember(1, 'Ada', K(0, 0, 0), K(0, 0, 0))];
    const jobs: Job[] = [];
    addJob(jobs, { kind: 'relocate', cell: from, to, machine: 'algentank', facing: 0, from });
    const world = worldOf(ship, crew, { jobs });
    runCrew(ship, world, 60);
    expect(world.jobs.length).toBe(1);
    expect(world.notes.some((n) => n.includes('waits'))).toBe(true);
    expect(crew[0].carrying?.kind).toBe('machine');
  });
});

describe('breach repair jobs (triangle-tiles §3.6)', () => {
  it('each breached wall square gets its own repair job, and a repeat call adds none', () => {
    const s = room(3, 1);
    wallRing(s, 3, 1);
    const world = worldOf(s, [], { jobs: [] });
    world.breaches = [s.breachCandidates()[0], s.breachCandidates()[1]];
    addRepairJobs(s, world, world.jobs);
    addRepairJobs(s, world, world.jobs);
    const targets = world.jobs.filter((j) => j.kind === 'repair').map((j) => j.target);
    expect(targets.sort()).toEqual([...world.breaches].sort());
  });
});

describe('corpses, burial and the sarcophagus (M5b)', () => {
  it('a corpse is buried in a powered sarcophagus and counted', () => {
    const ship = room(4, 1, [[0, 0]]);
    expect(ship.placeMachine(K(3, 0, 0), 'sarkophag', 0)).toBe(true);
    const corpses: Corpse[] = [{ id: 1, name: 'Ada', cell: K(1, 0, 0), age: 0 }];
    const crew = [newMember(2, 'Bruno', K(0, 0, 0), K(0, 0, 0))];
    const jobs: Job[] = [];
    const world = worldOf(ship, crew, { corpses, jobs, powered: [K(3, 0, 0)] });
    runCrew(ship, world, 90);
    expect(world.corpses.length).toBe(0);
    expect(world.stats.buried).toBe(1);
    expect(world.jobs.length).toBe(0);
  });

  it('without power the sarcophagus does nothing: the crew waits with the corpse', () => {
    const ship = room(4, 1, [[0, 0]]);
    expect(ship.placeMachine(K(3, 0, 0), 'sarkophag', 0)).toBe(true);
    const corpses: Corpse[] = [{ id: 1, name: 'Ada', cell: K(1, 0, 0), age: 0 }];
    const crew = [newMember(2, 'Bruno', K(0, 0, 0), K(0, 0, 0))];
    const world = worldOf(ship, crew, { corpses, jobs: [] });
    runCrew(ship, world, 90);
    expect(world.stats.buried).toBe(0);
    expect(world.jobs.length).toBe(1);
    expect(crew[0].carrying?.kind).toBe('corpse');
    expect(world.notes.some((n) => n.includes('no power'))).toBe(true);
  });
});

describe('contamination, fever and the sickbay (M5c)', () => {
  it('done-when: a corpse left in a room gives a crew member fever, and the sickbay cures it', () => {
    // One room: a bunk, two med beds (so the room is a sickbay), and a corpse that has aged one day (stage 1)
    // Beds are 1 × 2 squares: the bunk covers squares 0 and 1, the two med beds squares 2–3 and 4–5
    const ship = room(6, 1, [[0, 0]]);
    expect(ship.placeMachine(K(2, 0, 0), 'med', 0)).toBe(true);
    expect(ship.placeMachine(K(4, 0, 0), 'med', 0)).toBe(true);
    const corpses: Corpse[] = [{ id: 1, name: 'Ada', cell: K(1, 0, 0), age: DAY_SECONDS }];
    const crew = [newMember(2, 'Bruno', K(0, 0, 0), K(0, 0, 0))];
    const powered = new Set([K(2, 0, 0), K(4, 0, 0)]);
    const world = worldOf(ship, crew, { corpses, powered: [...powered] });
    const pairs = pairsOf(ship);
    const sick = sickbayCells(ship, powered);
    expect(sick.has(K(0, 0, 0))).toBe(true);

    // Phase 1: the contamination reaches the crew member and the fever is caught
    let caught = false;
    let guard = 0;
    world.rng = () => 0; // always below the catch chance
    while (!caught && guard++ < 4000) {
      stepContamination(world.contamination, world.corpses, pairs, new Set(), DT);
      stepCrew(ship, world, DT, new Set());
      if (condition(crew[0], 'fever') > 0) caught = true;
    }
    expect(caught).toBe(true);
    expect(crew[0].state).not.toBe('dead');

    // Phase 2: no more catching (the chance is turned off); the sickbay treats the fever until it is gone
    world.rng = () => 0.99;
    const seen = new Set<string>();
    let cured = false;
    for (let t = 0; t < 200 / DT && !cured; t++) {
      stepContamination(world.contamination, world.corpses, pairs, new Set(), DT);
      stepCrew(ship, world, DT, new Set());
      if (crew[0].action) seen.add(crew[0].action.kind);
      if (condition(crew[0], 'fever') === 0) cured = true;
    }
    expect(cured).toBe(true);
    expect(seen.has('treat')).toBe(true);
    expect(crew[0].state).not.toBe('dead');
  });
});
