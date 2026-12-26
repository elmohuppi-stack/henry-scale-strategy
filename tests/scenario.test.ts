// Scenario (SM6 phase 11, spec §9 checks 1–4): the win at day 31, the loss with no crew, the tie, old saves, and the example ship.
import { describe, expect, it } from 'vitest';
import { createDefaultShip } from './helpers/exampleShip';
import { DAY_SECONDS } from '../src/sim/constants';
import { createSim, DT, stepSim, syncSim } from '../src/sim/world';
import { seeded } from '../src/sim/rng';
import { freshDirector } from '../src/sim/events';
import { freshScenario, GOAL_DAYS, loadScenario } from '../src/sim/scenario';
import { Ship } from '../src/sim/ship';
import { airlockRooms } from '../src/sim/airlock';
import { cellKey } from '../src/sim/grid';
import { machineCells } from '../src/sim/machines';

/** A new survive (or build) game on the example ship, with the crew on `seed`. */
function game(mode: 'survive' | 'build' = 'survive') {
  const ship = createDefaultShip();
  const rng = seeded(5);
  const sim = createSim(ship, rng);
  const roster = ship.crewState!;
  roster.director = freshDirector('normal', mode === 'survive');
  roster.scenario = freshScenario(mode, 5, 'normal');
  syncSim(ship, sim);
  stepSim(ship, sim, DT);
  return { ship, sim };
}

describe('scenario (SM6 phase 11)', () => {
  it('a survive run is won once, at the start of day 31', () => {
    const { ship, sim } = game();
    sim.time = GOAL_DAYS * DAY_SECONDS - DT / 2;
    stepSim(ship, sim, DT);
    const r = ship.crewState!.scenario!.result;
    expect(r).not.toBeNull();
    expect(r!.kind).toBe('won');
    expect(r!.day).toBe(GOAL_DAYS + 1);
    // Later steps change nothing: the result is set once
    const before = { ...r! };
    stepSim(ship, sim, DT);
    expect(ship.crewState!.scenario!.result).toEqual(before);
  });

  it('losing every crew member loses the run', () => {
    const { ship, sim } = game();
    for (const c of sim.crew) c.state = 'dead';
    stepSim(ship, sim, DT);
    expect(ship.crewState!.scenario!.result?.kind).toBe('lost');
  });

  it('when the loss and the goal come in the same step, the loss is checked first', () => {
    const { ship, sim } = game();
    sim.time = GOAL_DAYS * DAY_SECONDS - DT / 2;
    for (const c of sim.crew) c.state = 'dead';
    stepSim(ship, sim, DT);
    expect(ship.crewState!.scenario!.result?.kind).toBe('lost');
  });

  it('a build game has no goal and no end', () => {
    const { ship, sim } = game('build');
    sim.time = GOAL_DAYS * DAY_SECONDS + DAY_SECONDS;
    stepSim(ship, sim, DT);
    expect(ship.crewState!.scenario!.result).toBeNull();
  });

  it('a save without a scenario (older saves) loads as build mode', () => {
    const { ship } = game();
    const data = ship.toJSON() as unknown as Record<string, unknown>;
    delete data.scenario;
    const loaded = Ship.fromJSON(data as never);
    expect(loaded.crewState!.scenario).toBeNull();
    expect(loadScenario(undefined)).toBeNull();
  });

  it('the scenario survives a save and load', () => {
    const { ship } = game();
    ship.crewState!.scenario!.stats.firesOut = 2;
    const loaded = Ship.fromJSON(ship.toJSON());
    expect(loaded.crewState!.scenario!.stats.firesOut).toBe(2);
    expect(loaded.crewState!.scenario!.mode).toBe('survive');
  });
});

describe('example ship with the full kit (SM6 phase 11)', () => {
  it('has a hangar airlock: two airlock doors and a pressure pump in its room', () => {
    const ship = createDefaultShip();
    const airlocks = airlockRooms(ship);
    expect(airlocks).toHaveLength(1);
    expect(airlocks[0].doors).toHaveLength(2);
    expect(airlocks[0].pumps).toHaveLength(1);
  });

  it('has a suit locker in the hangar, an electrolyser, and an emergency vent against the hull', () => {
    const ship = createDefaultShip();
    const types = [...ship.machines.values()];
    expect(types).toContain('anzugspind');
    expect(types).toContain('elektrolyse');
    const vent = [...ship.machines].find(([, t]) => t === 'notventil');
    expect(vent).toBeDefined();
    // Its footprint stands against the outer hull (the placement rule); its own cell is occupied by itself
    const touchesHull = machineCells('notventil', vent![0]).some((k) => ship.touchesHull(k));
    expect(touchesHull).toBe(true);
    expect(ship.roomAt(vent![0])?.type).toBe('Laboratory');
  });

  it('every room has a door, and every room can be reached from the corridor through doors', () => {
    const ship = createDefaultShip();
    const rooms = ship.rooms();
    // Every room touches a door group (a door or an airlock door)
    const roomOfDoorSide = (k: string) => ship.roomAt(k)?.anchor;
    const doorRooms = new Set<string>();
    for (const g of ship.doorGroups.values()) {
      for (const sq of g.squares) {
        const [i, j] = sq.split(',').map(Number);
        for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const r = roomOfDoorSide(cellKey(i + di, j + dj, 0));
          if (r) doorRooms.add(r);
        }
      }
    }
    expect(rooms.every((r) => doorRooms.has(r.anchor))).toBe(true);
    // Room graph: a door group joins every room that touches one of its squares
    const graph = new Map<string, Set<string>>();
    for (const r of rooms) graph.set(r.anchor, new Set());
    for (const g of ship.doorGroups.values()) {
      const touching = new Set<string>();
      for (const sq of g.squares) {
        const [i, j] = sq.split(',').map(Number);
        for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const r = roomOfDoorSide(cellKey(i + di, j + dj, 0));
          if (r) touching.add(r);
        }
      }
      for (const a of touching) for (const b of touching) if (a !== b) graph.get(a)!.add(b);
    }
    const start = ship.roomAt([...ship.floor][0]!)!.anchor;
    const seen = new Set([start]);
    const stack = [start];
    while (stack.length) {
      const x = stack.pop()!;
      for (const y of graph.get(x) ?? []) if (!seen.has(y)) { seen.add(y); stack.push(y); }
    }
    expect(seen.size).toBe(rooms.length);
  });

  it('the director is off in a build game', () => {
    const { ship } = game('build');
    expect(ship.crewState!.director?.enabled).toBe(false);
  });
});

