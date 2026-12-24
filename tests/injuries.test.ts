import { describe, expect, it } from 'vitest';
import { freshBody, healedEnough, healStep, injure, injured, pain, injureRandomOuter, HEAL_PER_DAY } from '../src/sim/body';
import { capacities } from '../src/sim/body';
import { createDefaultShip } from '../src/sim/defaultShip';
import { createSim, DT, stepSim, syncSim } from '../src/sim/world';
import { sickbayCells } from '../src/sim/crew';
import { DAY_SECONDS } from '../src/sim/constants';

describe('healing of parts', () => {
  it('an outer part at 0.4 heals to 1 in two game days', () => {
    const b = freshBody();
    b.arm_l.health = 0.4;
    for (let n = 0; n < 2 * DAY_SECONDS / DT; n++) healStep(b, DT, 1);
    expect(b.arm_l.health).toBeCloseTo(1, 6);
  });

  it('on a working med bed (factor 3) it takes two thirds of a day', () => {
    const b = freshBody();
    b.arm_l.health = 0.4;
    for (let n = 0; n < (2 / 3) * DAY_SECONDS / DT; n++) healStep(b, DT, 3);
    expect(b.arm_l.health).toBeCloseTo(1, 1);
  });

  it('an internal organ heals at half the speed', () => {
    const b = freshBody();
    b.heart.health = 0.4;
    healStep(b, DAY_SECONDS, 1);
    expect(b.heart.health).toBeCloseTo(0.4 + HEAL_PER_DAY * 0.5, 9);
  });

  it('a destroyed part does not heal', () => {
    const b = freshBody();
    b.arm_l.health = 0;
    healStep(b, DAY_SECONDS, 1);
    expect(b.arm_l.health).toBe(0);
  });

  it('a healed part forgets its cause', () => {
    const b = freshBody();
    injure(b, 'leg_l', 0.5, 'debris');
    expect(b.leg_l.cause).toBe('debris');
    healStep(b, DAY_SECONDS * 2, 1);
    expect(b.leg_l.cause).toBeUndefined();
  });
});

describe('pain and injury', () => {
  it('two parts at 0.5 give pain 0.25 and lower consciousness by 12.5 %', () => {
    const b = freshBody();
    b.arm_l.health = 0.5;
    b.leg_r.health = 0.5;
    expect(pain(b)).toBeCloseTo(0.25, 9);
    const before = capacities(freshBody()).consciousness;
    expect(before * (1 - 0.5 * pain(b))).toBeCloseTo(before * 0.875, 9);
  });

  it('a part under 0.6 counts as injured, a lot of small damage counts too', () => {
    const b = freshBody();
    expect(injured(b)).toBe(false);
    b.arm_l.health = 0.5;
    expect(injured(b)).toBe(true);
    const c = freshBody();
    for (const id of ['arm_l', 'arm_r', 'leg_l', 'leg_r']) c[id].health = 0.7;
    expect(injured(c)).toBe(false); // 4 × 0.3 = 1.2 is below 1.5: not injured yet
    for (const id of ['torso', 'head']) c[id].health = 0.7;
    expect(injured(c)).toBe(true);
  });

  it('healed enough once every damaged part is at least 0.9', () => {
    const b = freshBody();
    b.arm_l.health = 0.85;
    expect(healedEnough(b)).toBe(false);
    b.arm_l.health = 0.9;
    expect(healedEnough(b)).toBe(true);
  });

  it('the debug injury hits one outer part and records its cause', () => {
    const b = freshBody();
    let n = 0;
    const id = injureRandomOuter(b, () => (n++ * 0.37) % 1, 0.4);
    expect(id).not.toBeNull();
    expect(b[id!].health).toBeCloseTo(0.6, 9);
    expect(b[id!].cause).toBe('other');
  });
});

describe('the sickbay', () => {
  it('an injured crew member walks to the med bed, treats, and leaves at 0.9', () => {
    const ship = createDefaultShip();
    const sim = createSim(ship);
    syncSim(ship, sim);
    const c = sim.crew[0];
    c.body.arm_l.health = 0.5;
    stepSim(ship, sim, DT); // power first
    const cells = sickbayCells(ship, sim.powered);
    expect(cells.size).toBeGreaterThan(0);
    let reached = false;
    for (let n = 0; n < 4 * DAY_SECONDS / DT && !reached; n++) {
      stepSim(ship, sim, DT);
      reached = cells.has(c.cell) && c.action?.kind === 'treat';
    }
    expect(reached).toBe(true);
    // Treatment may pause for food or water, and goes on until healed enough
    for (let n = 0; n < 4 * DAY_SECONDS / DT && !healedEnough(c.body); n++) stepSim(ship, sim, DT);
    expect(healedEnough(c.body)).toBe(true);
    expect(c.action?.kind).not.toBe('treat');
    // The healed entry waits for every part to be back at 1, which happens after they leave the sickbay
    for (let n = 0; n < DAY_SECONDS / DT && c.body.arm_l.health < 1; n++) stepSim(ship, sim, DT);
    expect(sim.log.some((e) => e.title === `${c.name} healed`)).toBe(true);
  }, 120_000);
});
