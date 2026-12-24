import { describe, expect, it } from 'vitest';
import { cellKey } from '../src/sim/grid';
import { Ship } from '../src/sim/ship';
import { createSim, DT, stepSim, type SimState } from '../src/sim/world';
import { outputFactor } from '../src/sim/health';
import { stepCulture } from '../src/sim/condition';
import { restoreMachine } from '../src/sim/jobs';
import { createDefaultShip } from '../src/sim/defaultShip';
import { runShip } from './harness';
import { BROKEN_AT, CULTURE_START, DAY_SECONDS, MAINTAIN_AT } from '../src/sim/constants';

const K = (i: number, j: number, d: number) => cellKey(i, j, d);

/** A strip of floor with cables and both pipe networks, a reactor and its cooling loop (power for everything). */
function strip(): Ship {
  const s = new Ship();
  for (let j = 0; j < 3; j++) {
    for (let i = 0; i < 20; i++) {
      for (let d = 0; d < 4; d++) {
        s.setFloor(K(i, j, d), true);
        s.setCable(K(i, j, d), true);
        s.setPipe(K(i, j, d), true);
        s.setCo2Pipe(K(i, j, d), true);
      }
    }
  }
  expect(s.placeMachine(K(10, 1, 0), 'reaktor')).toBe(true);
  expect(s.placeMachine(K(14, 1, 0), 'kuehler')).toBe(true);
  return s;
}

/** The anchor of the machine that covers a cell. */
function anchorOf(s: Ship, cell: string): string {
  return s.machineAt(cell)!.anchor;
}

/** A simulation with no crew, so jobs stay open. */
function quiet(s: Ship): SimState {
  const sim = createSim(s);
  sim.crew.length = 0;
  return sim;
}

function run(s: Ship, sim: SimState, seconds: number): void {
  for (let n = 0; n < Math.round(seconds / DT); n++) stepSim(s, sim, DT);
}

describe('output factor', () => {
  it('is full above 0.5, nothing at or below 0.2, and linear between', () => {
    expect(outputFactor(1)).toBe(1);
    expect(outputFactor(0.5)).toBe(1);
    expect(outputFactor(0.35)).toBeCloseTo(0.5, 9);
    expect(outputFactor(0.2)).toBe(0);
    expect(outputFactor(0)).toBe(0);
  });
});

describe('wear and maintenance', () => {
  it('a recycler running for a week wears down and gets a maintenance job', () => {
    const s = strip();
    expect(s.placeMachine(K(3, 1, 0), 'aufbereiter')).toBe(true);
    const a = anchorOf(s, K(3, 1, 0));
    const sim = quiet(s);
    run(s, sim, 7 * DAY_SECONDS);
    expect(s.conditionOf(a)).toBeCloseTo(1 - 0.05 * 7, 2);
    expect(s.conditionOf(a)).toBeLessThan(MAINTAIN_AT);
    expect(sim.jobs.some((j) => j.kind === 'maintain' && j.cell === a)).toBe(true);
  });

  it('a broken recycler stops, draws no power and gets a repair job; it runs again once repaired', () => {
    const s = strip();
    expect(s.placeMachine(K(3, 1, 0), 'aufbereiter')).toBe(true);
    const a = anchorOf(s, K(3, 1, 0));
    s.setCondition(a, 0.1);
    const sim = quiet(s);
    sim.wastewater = 50;
    const rep = stepSim(s, sim, DT);
    expect(rep.powered.has(a)).toBe(false);
    expect(sim.wastewater).toBeCloseTo(50, 9);
    expect(sim.jobs.some((j) => j.kind === 'fix' && j.cell === a)).toBe(true);
    s.setCondition(a, 1); // the repair
    const again = stepSim(s, sim, DT);
    expect(again.powered.has(a)).toBe(true);
  });

  it('a relocated machine keeps its condition when it stands again', () => {
    const s = strip();
    expect(s.placeMachine(K(3, 1, 0), 'aufbereiter')).toBe(true);
    const a = anchorOf(s, K(3, 1, 0));
    restoreMachine(s, K(3, 1, 0), { condition: 0.6 });
    expect(s.conditionOf(a)).toBeCloseTo(0.6, 9);
  });
});

describe('culture of algae tanks', () => {
  it('a tank with no water keeps its culture for one game day, then loses it', () => {
    const s = strip();
    expect(s.placeMachine(K(3, 1, 0), 'algentank')).toBe(true);
    const a = anchorOf(s, K(3, 1, 0));
    const sim = quiet(s);
    sim.water = 0;
    run(s, sim, 0.9 * DAY_SECONDS);
    expect(s.cultureOf(a)).toBe(1);
    run(s, sim, 0.3 * DAY_SECONDS);
    expect(s.cultureOf(a)).toBeGreaterThan(0);
    expect(s.cultureOf(a)).toBeLessThan(1);
    run(s, sim, 1.0 * DAY_SECONDS);
    expect(s.cultureOf(a)).toBe(0);
    expect(sim.log.some((e) => e.title === 'Culture lost')).toBe(true);
  });

  it('a reseeded tank regrows to full in one game day', () => {
    const s = strip();
    expect(s.placeMachine(K(3, 1, 0), 'algentank')).toBe(true);
    const a = anchorOf(s, K(3, 1, 0));
    s.setCulture(a, CULTURE_START);
    const sim = quiet(s);
    run(s, sim, DAY_SECONDS);
    expect(s.cultureOf(a)).toBeGreaterThan(0.99);
  });

  it('a tank in a vacuum room loses its culture in five seconds', () => {
    const s = strip();
    expect(s.placeMachine(K(3, 1, 0), 'algentank')).toBe(true);
    const a = anchorOf(s, K(3, 1, 0));
    const sim = quiet(s);
    sim.vacuum = [s.roomAt(a)!.anchor];
    const powered = new Set([a]);
    for (let n = 0; n < 25; n++) stepCulture(s, sim, powered, DT);
    expect(s.cultureOf(a)).toBeCloseTo(0.5, 2);
    for (let n = 0; n < 25; n++) stepCulture(s, sim, powered, DT);
    expect(s.cultureOf(a)).toBe(0);
  });
});

describe('saving condition and culture', () => {
  it('keeps values below 1 across a save, and a version 12 save loads everything at 1', () => {
    const s = strip();
    expect(s.placeMachine(K(3, 1, 0), 'algentank')).toBe(true);
    const a = anchorOf(s, K(3, 1, 0));
    s.setCondition(a, 0.4);
    s.setCulture(a, 0.3);
    const loaded = Ship.fromJSON(JSON.parse(JSON.stringify(s.toJSON())));
    expect(loaded.conditionOf(a)).toBeCloseTo(0.4, 3);
    expect(loaded.cultureOf(a)).toBeCloseTo(0.3, 3);
    const old = JSON.parse(JSON.stringify(s.toJSON()));
    old.version = 12;
    delete old.condition;
    delete old.culture;
    const fromOld = Ship.fromJSON(old);
    expect(fromOld.conditionOf(a)).toBe(1);
    expect(fromOld.cultureOf(a)).toBe(1);
  });
});

describe('the example ship over 30 game days', () => {
  it('nobody dies, no machine is left broken, and the crew maintains and repairs', () => {
    const s = createDefaultShip();
    const stats = runShip({ ship: s });
    expect(stats.deaths).toEqual([]);
    expect(s.machineList().filter((m) => s.conditionOf(m.anchor) <= BROKEN_AT)).toEqual([]);
    expect(stats.log.some((l) => /maintained|repaired/.test(l))).toBe(true);
  }, 1_500_000);
});
