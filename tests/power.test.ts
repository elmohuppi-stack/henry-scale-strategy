import { describe, expect, it } from 'vitest';
import { cellKey } from '../src/sim/grid';
import { Ship } from '../src/sim/ship';
import { createSim, DT, stepSim } from '../src/sim/world';
import { seeded } from '../src/sim/rng';

const K = (i: number, j: number, d: number) => cellKey(i, j, d);
const COLS = 20;
const ROWS = 5;
const REACTOR = K(8, 2, 0); // 3 × 3 squares, rows 1–3: touches the top and the bottom row
const COOLER = K(4, 1, 0); // on the top row, left of the reactor
const STATION = K(16, 1, 0); // research station, touches the top row

/**
 * A block of floor with a reactor, a cooling loop and a research station.
 * Cables run along the top row. With `ring`, they also run along the bottom row, and a spoke joins the
 * station to it: the station then has a second way to the reactor.
 */
function block(ring: boolean): Ship {
  const s = new Ship();
  for (let j = 0; j < ROWS; j++) {
    for (let i = 0; i < COLS; i++) for (let d = 0; d < 4; d++) s.setFloor(K(i, j, d), true);
  }
  const cable = (i: number, j: number) => { for (let d = 0; d < 4; d++) s.setCable(K(i, j, d), true); };
  for (let i = 0; i < COLS; i++) cable(i, 0);
  if (ring) {
    for (let i = 0; i < COLS; i++) cable(i, ROWS - 1);
    for (let j = 2; j < ROWS - 1; j++) cable(16, j);
  }
  expect(s.placeMachine(REACTOR, 'reaktor')).toBe(true);
  expect(s.placeMachine(COOLER, 'kuehler')).toBe(true);
  expect(s.placeMachine(STATION, 'labor')).toBe(true);
  expect(s.setState(STATION, 'aktiv')).toBe(true);
  return s;
}

/** Cuts the top row at column 12 (all four triangles), between the reactor and the station. */
function cutTop(s: Ship): void {
  for (let d = 0; d < 4; d++) s.setCableBroken(K(12, 0, d), true);
}

describe('power on a cable ring', () => {
  it('a ring of cables keeps the station powered when one cable is cut', () => {
    const s = block(true);
    const sim = createSim(s, seeded(1));
    sim.crew.length = 0;
    expect(stepSim(s, sim, DT).powered.has(STATION)).toBe(true);
    cutTop(s);
    expect(stepSim(s, sim, DT).powered.has(STATION)).toBe(true);
  });

  it('a single line of cables does not: cutting it leaves the station unpowered', () => {
    const s = block(false);
    const sim = createSim(s, seeded(1));
    sim.crew.length = 0;
    expect(stepSim(s, sim, DT).powered.has(STATION)).toBe(true);
    cutTop(s);
    expect(stepSim(s, sim, DT).powered.has(STATION)).toBe(false);
  });
});
