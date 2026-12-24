import { describe, expect, it } from 'vitest';
import { cellKey } from '../src/sim/grid';
import { ELECTRO_FILL_TARGET, ELECTRO_O2_PER_L, ELECTRO_WATER_RESERVE, TANK_CAPACITY } from '../src/sim/constants';
import { electrolysisStep } from '../src/sim/electrolysis';
import { Ship } from '../src/sim/ship';
import { createSim, DT, type SimState } from '../src/sim/world';

/** A plus of five squares (the electrolyser's footprint) with the electrolyser in the middle, all on one network. */
function build() {
  const s = new Ship();
  const squares: [number, number][] = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]];
  const cells: string[] = [];
  for (const [i, j] of squares) for (let d = 0; d < 4; d++) cells.push(cellKey(i, j, d));
  for (const k of cells) s.setFloor(k, true);
  const anchor = cellKey(0, 0, 0);
  if (!s.placeMachine(anchor, 'elektrolyse', 0)) throw new Error('electrolyser did not fit the plus');
  const net = new Map<string, number>();
  for (const k of cells) net.set(k, 1);
  const sim: SimState = createSim(s);
  sim.water = 200;
  sim.tanks = { [anchor]: 0 };
  sim.tankGas = { [anchor]: 'o2' };
  return { s, anchor, net, sim };
}

describe('electrolyser (SM6 phase 8)', () => {
  it('splits water into O2 in the tanks of its own network', () => {
    const { s, anchor, net, sim } = build();
    const powered = new Set([anchor]);
    electrolysisStep(s, sim, net, powered, DT);
    expect(sim.electroOn[anchor]).toBe(true);
    expect(sim.water).toBeLessThan(200);
    const made = 200 - sim.water;
    expect(sim.tanks[anchor]).toBeCloseTo(made * ELECTRO_O2_PER_L, 6);
  });

  it('does nothing without power', () => {
    const { s, anchor, net, sim } = build();
    electrolysisStep(s, sim, net, new Set(), DT);
    expect(sim.electroOn[anchor]).toBe(false);
    expect(sim.water).toBe(200);
    expect(sim.tanks[anchor]).toBe(0);
  });

  it('stops at the fill target and does not restart until well below it', () => {
    const { s, anchor, net, sim } = build();
    const powered = new Set([anchor]);
    const target = ELECTRO_FILL_TARGET * TANK_CAPACITY;
    sim.tanks[anchor] = target + 1;
    electrolysisStep(s, sim, net, powered, DT);
    expect(sim.electroOn[anchor]).toBe(false);
    expect(sim.water).toBe(200);
    // Just under the target: within the hysteresis band it still waits
    sim.tanks[anchor] = target - 0.01 * TANK_CAPACITY;
    electrolysisStep(s, sim, net, powered, DT);
    expect(sim.electroOn[anchor]).toBe(false);
    // Well below the target: it starts
    sim.tanks[anchor] = 0;
    electrolysisStep(s, sim, net, powered, DT);
    expect(sim.electroOn[anchor]).toBe(true);
  });

  it('keeps the water reserve for drinking', () => {
    const { s, anchor, net, sim } = build();
    sim.water = ELECTRO_WATER_RESERVE + 0.001;
    electrolysisStep(s, sim, net, new Set([anchor]), DT);
    expect(sim.water).toBeGreaterThanOrEqual(ELECTRO_WATER_RESERVE);
    expect(sim.electroOn[anchor]).toBe(true);
    sim.water = ELECTRO_WATER_RESERVE;
    electrolysisStep(s, sim, net, new Set([anchor]), DT);
    expect(sim.electroOn[anchor]).toBe(false);
    expect(sim.water).toBe(ELECTRO_WATER_RESERVE);
  });

  it('with no tank on its network it does not run', () => {
    const { s, anchor, net, sim } = build();
    sim.tanks = {};
    sim.tankGas = {};
    electrolysisStep(s, sim, net, new Set([anchor]), DT);
    expect(sim.electroOn[anchor]).toBe(false);
    expect(sim.water).toBe(200);
  });

  it('a lower fill target stops it sooner', () => {
    const { s, anchor, net, sim } = build();
    s.setElectroTarget(anchor, 0.2);
    sim.tanks[anchor] = 0.3 * TANK_CAPACITY;
    electrolysisStep(s, sim, net, new Set([anchor]), DT);
    expect(sim.electroOn[anchor]).toBe(false);
  });

  it('the fill target is saved and loaded', () => {
    const { s, anchor } = build();
    s.setElectroTarget(anchor, 0.4);
    const back = Ship.fromJSON(JSON.parse(JSON.stringify(s.toJSON())));
    expect(back.electroTarget.get(anchor)).toBeCloseTo(0.4, 6);
  });

  it('the fill target is only set on an electrolyser', () => {
    const { s } = build();
    expect(s.setElectroTarget('nowhere', 0.5)).toBe(false);
  });
});
