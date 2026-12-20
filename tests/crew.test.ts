import { describe, expect, it } from 'vitest';
import { cellKey } from '../src/sim/grid';
import { createDefaultShip } from '../src/sim/defaultShip';
import { Ship } from '../src/sim/ship';
import { CREW_SIZE, decayName, decayStage, isAlive } from '../src/sim/crew';
import { AIR_PER_PERSON_DAY, DAY_SECONDS } from '../src/sim/constants';
import { createSim, DT, START_FOOD, stepSim, type SimState } from '../src/sim/world';

const K = (i: number, j: number, d: number) => cellKey(i, j, d);

/** A room of cols × rows squares with floor (no walls, no doors) and the given bunks. */
function room(cols: number, rows: number, bunks: [number, number][] = []): Ship {
  const s = new Ship();
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) for (let d = 0; d < 4; d++) s.setFloor(K(i, j, d), true);
  for (const [i, j] of bunks) expect(s.placeMachine(K(i, j, 0), 'koje')).toBe(true);
  return s;
}

function lcg(seed: number): () => number {
  let x = seed;
  return () => {
    x = (x * 16807) % 2147483647;
    return x / 2147483647;
  };
}

function run(ship: Ship, sim: SimState, seconds: number): void {
  for (let t = 0; t < seconds / DT; t++) stepSim(ship, sim, DT);
}

describe('crew (M5a)', () => {
  it('the example ship starts with 9 crew members, one on each bunk, all at full needs', () => {
    const ship = createDefaultShip();
    const sim = createSim(ship, lcg(3));
    expect(sim.crew.length).toBe(CREW_SIZE);
    expect(CREW_SIZE).toBe(9);
    for (const c of sim.crew) {
      expect(isAlive(c)).toBe(true);
      expect(c.state).toBe('awake');
      expect(c.food).toBe(1);
      expect(c.water).toBe(1);
      expect(c.rest).toBe(1);
      expect(c.cell).toBe(c.bunk);
    }
    expect(new Set(sim.crew.map((c) => c.name)).size).toBe(sim.crew.length);
  });

  it('a ship with fewer bunks gets fewer crew', () => {
    const ship = room(4, 1, [[0, 0], [2, 0]]);
    const sim = createSim(ship, lcg(5));
    expect(sim.crew.length).toBe(2);
  });

  it('breathing: the ship average falls by about AIR_PER_PERSON_DAY per person and day', () => {
    const ship = room(4, 1, [[0, 0], [2, 0]]);
    const sim = createSim(ship, lcg(7));
    const avg = () => Object.values(sim.air).reduce((s, x) => s + x, 0) / Object.keys(sim.air).length;
    const before = avg();
    run(ship, sim, DAY_SECONDS);
    const drop = before - avg();
    expect(drop).toBeGreaterThan(2 * AIR_PER_PERSON_DAY * 0.8);
    expect(drop).toBeLessThan(2 * AIR_PER_PERSON_DAY * 1.2);
  });

  it('without food a crew member starves and dies, leaving a corpse', () => {
    const ship = room(4, 1, [[0, 0]]);
    const sim = createSim(ship, lcg(9));
    sim.food = 0;
    sim.water = 1e9;
    run(ship, sim, 7 * DAY_SECONDS);
    const c = sim.crew[0];
    expect(isAlive(c)).toBe(false);
    expect(sim.corpses.length).toBe(1);
    expect(sim.corpses[0].name).toBe(c.name);
    expect(sim.corpses[0].cell).toBeTruthy();
  });

  it('without water a crew member dies of thirst, and it is faster than starving', () => {
    const ship = room(4, 1, [[0, 0]]);
    const sim = createSim(ship, lcg(11));
    sim.water = 0;
    sim.food = 1e9;
    // water empties after one day, then dehydration takes 2.5 days: death within 4 days
    run(ship, sim, 4 * DAY_SECONDS);
    expect(isAlive(sim.crew[0])).toBe(false);
  });

  it('a crew member eats and drinks when the need is low and the ship has stock', () => {
    const ship = room(4, 1, [[0, 0]]);
    const sim = createSim(ship, lcg(13));
    run(ship, sim, 1.5 * DAY_SECONDS);
    expect(sim.crew[0].food).toBeGreaterThan(0.3);
    expect(sim.crew[0].water).toBeGreaterThan(0.3);
    expect(sim.food).toBeLessThan(START_FOOD);
    expect(sim.wastewater).toBeGreaterThan(0);
  });

  it('sleep deprived, a crew member walks to the bunk and sleeps there', () => {
    const ship = room(8, 1, [[6, 0]]);
    const sim = createSim(ship, lcg(15));
    const c = sim.crew[0];
    c.cell = K(0, 0, 0);
    c.rest = 0.2;
    // about 3 seconds to walk, then asleep on the bunk (a bunk restores about 3 rest per day)
    run(ship, sim, 10);
    expect(c.state).toBe('asleep');
    expect(c.cell).toBe(c.bunk);
    expect(c.rest).toBeGreaterThan(0.2);
  });

  it('in hypoxia a crew member moves to air that is breathable', () => {
    const ship = room(4, 1, [[0, 0]]);
    const sim = createSim(ship, lcg(17));
    const c = sim.crew[0];
    c.cell = K(2, 0, 0);
    // the air on the crew member's triangle is almost gone, the rest of the ship is fine
    for (const k of Object.keys(sim.air)) sim.air[k] = 100;
    sim.air[c.cell] = 0;
    run(ship, sim, 3);
    expect(c.cell).not.toBe(K(2, 0, 0));
    expect(sim.air[c.cell]).toBeGreaterThan(40);
  });

  it('losing the brain kills at the next step and leaves a corpse on the spot', () => {
    const ship = room(4, 1, [[0, 0]]);
    const sim = createSim(ship, lcg(19));
    const c = sim.crew[0];
    c.body.brain.missing = true;
    stepSim(ship, sim, DT);
    expect(isAlive(c)).toBe(false);
    expect(sim.corpses.length).toBe(1);
    expect(sim.corpses[0].age).toBeGreaterThanOrEqual(0);
  });

  it('corpses age and decay over four game days', () => {
    expect(decayStage(0)).toBe(0);
    expect(decayName(0)).toBe('fresh');
    expect(decayStage(DAY_SECONDS)).toBe(1);
    expect(decayName(3 * DAY_SECONDS)).toBe('skeletal');
    expect(decayStage(10 * DAY_SECONDS)).toBe(3);
  });

  it('the crew and corpses survive saving and loading (format 7)', () => {
    const ship = room(4, 1, [[0, 0], [2, 0]]);
    const sim = createSim(ship, lcg(21));
    sim.crew[1].body.brain.missing = true;
    stepSim(ship, sim, DT);
    const data = JSON.parse(JSON.stringify(ship.toJSON()));
    expect(data.version).toBe(8);
    const loaded = Ship.fromJSON(data);
    const sim2 = createSim(loaded, lcg(22));
    expect(sim2.crew.map((c) => c.name)).toEqual(sim.crew.map((c) => c.name));
    expect(sim2.crew.filter(isAlive).length).toBe(1);
    expect(sim2.corpses.length).toBe(1);
  });

  it('a save from before version 7 gets a new crew on its bunks', () => {
    const ship = room(4, 1, [[0, 0], [2, 0]]);
    const data = JSON.parse(JSON.stringify(ship.toJSON()));
    delete data.crew;
    delete data.corpses;
    data.version = 6;
    const loaded = Ship.fromJSON(data);
    const sim = createSim(loaded, lcg(23));
    expect(sim.crew.length).toBe(2);
    expect(sim.corpses.length).toBe(0);
  });
});
