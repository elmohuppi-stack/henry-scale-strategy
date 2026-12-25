import { describe, expect, it } from 'vitest';
import { createDefaultShip } from '../src/sim/defaultShip';
import { DAY_SECONDS } from '../src/sim/constants';
import { Ship } from '../src/sim/ship';
import { createSim, DT, stepSim, type SimState } from '../src/sim/world';
import { fireEvent, freshDirector, reactorFactor, stabilizeReactor } from '../src/sim/events';
import { runShip } from './harness';
import { seeded } from '../src/sim/rng';

/** Runs `days` game days with the director on (normal unless given). Returns the sim. */
function runWithEvents(seed: number, days: number, difficulty: 'calm' | 'normal' | 'hard' = 'normal') {
  const ship = createDefaultShip();
  const sim = createSim(ship, seeded(seed));
  sim.director.enabled = true;
  sim.director.difficulty = difficulty;
  const steps = Math.round((days * DAY_SECONDS) / DT);
  for (let n = 0; n < steps; n++) stepSim(ship, sim, DT);
  return { ship, sim };
}

describe('event director (SM6 phase 9)', () => {
  it('is off by default: a new director does nothing', () => {
    const ship = createDefaultShip();
    const sim = createSim(ship, seeded(1));
    expect(sim.director.enabled).toBe(false);
    for (let n = 0; n < Math.round(180 / DT); n++) stepSim(ship, sim, DT); // three minutes of sim time
    expect(sim.director.history).toEqual([]);
  });

  it('a save without a director loads with events off', () => {
    const ship0 = createDefaultShip();
    createSim(ship0, seeded(1));
    const data = JSON.parse(JSON.stringify(ship0.toJSON()));
    delete data.director;
    const back = Ship.fromJSON(data);
    expect(back.crewState).not.toBeNull();
    const sim = createSim(back, seeded(1));
    expect(sim.director.enabled).toBe(false);
    expect(sim.director.difficulty).toBe('normal');
  });

  it('the first game day is quiet', () => {
    for (const seed of [1, 2, 3]) {
      const { sim } = runWithEvents(seed, 1);
      expect(sim.director.history).toEqual([]);
    }
  }, 300_000);

  it('on the small days after the quiet one only cost-1 events happen (Normal: days 2 to 4)', () => {
    for (const seed of [1, 2, 3]) {
      const { sim } = runWithEvents(seed, 4);
      for (const h of sim.director.history) {
        expect(['cable', 'filter']).toContain(h.id);
        expect(h.t).toBeGreaterThanOrEqual(DAY_SECONDS);
      }
    }
  }, 120_000);

  it('two events are never closer than the minimum gap (Normal: 20 sim s)', () => {
    const { sim } = runWithEvents(1, 10);
    const h = sim.director.history;
    expect(h.length).toBeGreaterThan(0);
    for (let i = 1; i < h.length; i++) expect(h[i].t - h[i - 1].t).toBeGreaterThanOrEqual(20 - 0.5);
  }, 300_000);

  it('the calm setting has its own quiet days (two)', () => {
    const { sim } = runWithEvents(1, 2, 'calm');
    expect(sim.director.history).toEqual([]);
  });
});

describe('the five events (SM6 phase 9)', () => {
  /** A fresh example ship, one step done so the change logger has seen its start state. */
  function start(): { ship: Ship; sim: SimState } {
    const ship = createDefaultShip();
    const sim = createSim(ship, seeded(7));
    stepSim(ship, sim, DT);
    return { ship, sim };
  }

  it('meteor: one to three new breaches on plated edges, one summary log entry, no per-breach entries', () => {
    const { ship, sim } = start();
    const before = sim.breaches.length;
    expect(fireEvent(ship, sim, 'meteor')).toBe(true);
    const added = sim.breaches.length - before;
    expect(added).toBeGreaterThanOrEqual(1);
    expect(added).toBeLessThanOrEqual(3);
    for (const e of sim.breaches) expect(ship.platedEdges()).toContain(e);
    stepSim(ship, sim, DT);
    const titles = sim.log.map((e) => e.title);
    expect(titles.filter((t) => t === 'Micrometeorite strike').length).toBe(1);
    expect(titles).not.toContain('Hull breach');
  });

  it('cable: one to four cables cut, one summary entry, no per-cable entries', () => {
    const { ship, sim } = start();
    const before = ship.brokenCables.size;
    expect(fireEvent(ship, sim, 'cable')).toBe(true);
    const cut = ship.brokenCables.size - before;
    expect(cut).toBeGreaterThanOrEqual(1);
    expect(cut).toBeLessThanOrEqual(4);
    stepSim(ship, sim, DT);
    const titles = sim.log.map((e) => e.title);
    expect(titles.filter((t) => t === 'Cable damage').length).toBe(1);
    expect(titles).not.toContain('Cable cut');
  });

  it('dieoff: the algae culture of one tank goes to 0', () => {
    const { ship, sim } = start();
    expect(fireEvent(ship, sim, 'dieoff')).toBe(true);
    const dead = ship.machineList().filter((m) => m.type === 'algentank' && ship.cultureOf(m.anchor) === 0);
    expect(dead.length).toBe(1);
  });

  it('filter: one recycler drops to the broken condition 0.15', () => {
    const { ship, sim } = start();
    expect(fireEvent(ship, sim, 'filter')).toBe(true);
    const low = ship.machineList().filter((m) => m.type === 'aufbereiter' && ship.conditionOf(m.anchor) === 0.15);
    expect(low.length).toBe(1);
  });

  it('reactor: output drops by its factor, a stabilize job is added, and the fluctuation ends', () => {
    const { ship, sim } = start();
    expect(fireEvent(ship, sim, 'reactor')).toBe(true);
    const a = sim.director.active[0];
    expect(a).toBeDefined();
    expect(a.factor).toBeGreaterThanOrEqual(0.4);
    expect(a.factor).toBeLessThanOrEqual(0.7);
    expect(reactorFactor(sim.director, a.anchor)).toBeCloseTo(a.factor, 6);
    expect(sim.jobs.some((j) => j.kind === 'stabilize' && j.cell === a.anchor)).toBe(true);
    // Time passes beyond the end: the fluctuation is over and its unassigned stabilize job goes
    sim.time = a.until + 1;
    stepSim(ship, sim, DT);
    expect(sim.director.active.length).toBe(0);
    expect(sim.jobs.some((j) => j.kind === 'stabilize')).toBe(false);
    expect(sim.log.map((e) => e.title)).toContain('Reactor stable');
  });

  it('a stabilize job removes half of the remaining fluctuation', () => {
    const d = freshDirector('normal', true);
    d.clock = 100;
    d.active.push({ id: 'reactor', anchor: 'r', until: 110, factor: 0.5 });
    expect(stabilizeReactor(d, 'r')).toBe(true);
    expect(d.active[0].until).toBeCloseTo(105, 6);
    expect(stabilizeReactor(d, 'nowhere')).toBe(false);
  });

  it('an event with no valid target does not fire', () => {
    const ship = new Ship();
    const sim = createSim(ship, seeded(1));
    for (const id of ['meteor', 'cable', 'reactor', 'dieoff', 'filter'] as const) expect(fireEvent(ship, sim, id)).toBe(false);
  });
});

describe('director on the example ship (balance check, SM6 phase 9)', () => {
  it('a 30-day Normal run has between 10 and 25 events', () => {
    // The same 30 real minutes as the 30 tuned 60-second days: 2.5 game days of 12 minutes
    const stats = runShip({ events: true, difficulty: 'normal', seed: 1, days: (30 * 60) / DAY_SECONDS });
    const total = Object.values(stats.events).reduce((s, n) => s + n, 0);
    expect(total).toBeGreaterThanOrEqual(10);
    expect(total).toBeLessThanOrEqual(25);
  }, 1_500_000);
});
