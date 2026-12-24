// Equipment framework (docs/Equipment_framework_plan.md §10, acceptance checks 1–9).
import { describe, expect, it } from 'vitest';
import { PARTS } from '../src/sim/body';
import { createDefaultShip } from '../src/sim/defaultShip';
import { createSim, DT, stepSim, syncSim, type SimState } from '../src/sim/world';
import { seeded } from '../src/sim/rng';
import { condition } from '../src/sim/crew';
import { DECOMP_PER_S, EVA_O2, VACUUM_SHARE, VACUUM_SURFACE_PER_S, EVA_SEAL_MIN } from '../src/sim/constants';
import {
  ALL_SLOTS, EVA_SET, ITEMS, gearStats, injureWorn, isSurface, itemProblems, registryProblems, sectionOf, sectionTable, spawnItem,
  equip, type ItemDef, SECTIONS, surfaceParts,
} from '../src/sim/items';
import { wearEva, torsoAir } from './helpers/eva';
import type { Ship } from '../src/sim/ship';

function setup() {
  const ship = createDefaultShip();
  const sim = createSim(ship, seeded(11));
  syncSim(ship, sim);
  stepSim(ship, sim, DT);
  return { ship, sim };
}

function setVacuum(ship: Ship, sim: SimState, cell: string): void {
  const room = ship.roomAt(cell)!;
  sim.o2[room.anchor] = 0;
  sim.co2[room.anchor] = 0;
}

describe('body sections (E1, check 3)', () => {
  it('every body part is in exactly one section, and marked surface or inner', () => {
    const table = sectionTable();
    const ids = table.map(([id]) => id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const p of PARTS) expect(ids).toContain(p.id);
    expect(ids.length).toBe(PARTS.length);
    expect(SECTIONS.length).toBe(4);
    for (const p of PARTS) expect(() => sectionOf(p.id)).not.toThrow();
    expect(isSurface('eye_l')).toBe(true);
    expect(isSurface('heart')).toBe(false);
  });
});

describe('item registry (E1, E5)', () => {
  it('every def is valid', () => {
    expect(registryProblems()).toEqual([]);
  });

  it('a def with an invalid range is reported', () => {
    const bad: ItemDef = { id: 'bad', name: 'Bad', short: 'Bad', layer: 'vest', covers: ['head', 'head'], color: '#fff', walk: 3, tags: [] };
    expect(itemProblems(bad).length).toBeGreaterThan(0);
  });

  it('the four EVA pieces are the only items in the game', () => {
    expect(Object.values(ITEMS).filter((d) => !d.hidden).map((d) => d.id).sort()).toEqual([...EVA_SET].sort());
  });
});

describe('what worn gear does (E1, check 1)', () => {
  it('a full EVA set walks at 0.85 and works at 0.7, sealed, with air in the torso', () => {
    const { sim } = setup();
    const c = sim.crew[0];
    wearEva(sim, c, EVA_O2);
    const g = gearStats(c.equipment, sim.items);
    expect(g.walk).toBeCloseTo(0.85, 2);
    expect(g.work).toBeCloseTo(0.7, 2);
    expect(g.fullySealed).toBe(true);
    expect(g.airItem).not.toBeNull();
    expect(g.airMax).toBe(EVA_O2);
  });

  it('a helmet without the torso pack gives no air', () => {
    const { sim } = setup();
    const c = sim.crew[0];
    equip(c.equipment, ITEMS.eva_helmet, spawnItem(sim, 'eva_helmet'));
    const g = gearStats(c.equipment, sim.items);
    expect(g.sealed.head).toBe(true);
    expect(g.airItem).toBeNull();
  });

  it('a piece below the seal minimum does not seal its section', () => {
    const { sim } = setup();
    const c = sim.crew[0];
    wearEva(sim, c, EVA_O2);
    sim.items[c.equipment['feet.vest']!].condition = EVA_SEAL_MIN - 0.05;
    const g = gearStats(c.equipment, sim.items);
    expect(g.sealed.feet).toBe(false);
    expect(g.fullySealed).toBe(false);
  });
});

describe('damage through the layers (E2, check 4)', () => {
  it('debris of 0.3 on the torso in the EVA torso: 0.24 reaches the body, the item loses 0.12', () => {
    const { sim } = setup();
    const c = sim.crew[0];
    wearEva(sim, c, EVA_O2);
    const uid = c.equipment['torso.vest']!;
    const before = c.body.torso.health;
    injureWorn(sim, c, 'torso', 0.3, 'debris');
    expect(before - c.body.torso.health).toBeCloseTo(0.24, 5);
    expect(sim.items[uid].condition).toBeCloseTo(0.88, 5);
  });

  it('an item that is worn out is destroyed and its slots are freed', () => {
    const { sim } = setup();
    const c = sim.crew[0];
    wearEva(sim, c, EVA_O2);
    const uid = c.equipment['torso.vest']!;
    sim.items[uid].condition = 0.001;
    injureWorn(sim, c, 'torso', 100, 'debris');
    expect(sim.items[uid]).toBeUndefined();
    expect(c.equipment['torso.vest']).toBeUndefined();
  });
});

describe('partial EVA in vacuum (E2, check 5)', () => {
  it('without boots, decompression rises at 0.0125 per s and only the feet are open', () => {
    const { ship, sim } = setup();
    const c = sim.crew[0];
    wearEva(sim, c, EVA_O2);
    delete c.equipment['feet.vest'];
    setVacuum(ship, sim, c.cell);
    const healthBefore = Object.fromEntries(PARTS.map((p) => [p.id, c.body[p.id].health]));
    stepSim(ship, sim, DT);
    expect(condition(c, 'decompression')).toBeCloseTo(DECOMP_PER_S * VACUUM_SHARE.feet * DT, 6);
    expect(VACUUM_SHARE.feet * DECOMP_PER_S).toBeCloseTo(0.0125, 6);
    const hurt = PARTS.filter((p) => c.body[p.id].health < healthBefore[p.id]).map((p) => p.id);
    expect(hurt.sort()).toEqual(['bigtoe_l', 'bigtoe_r', 'fourthtoe_l', 'fourthtoe_r', 'foot_l', 'foot_r', 'littletoe_l', 'littletoe_r', 'secondtoe_l', 'secondtoe_r', 'thirdtoe_l', 'thirdtoe_r'].sort());
    expect(c.body.foot_l.health).toBeLessThan(1);
    expect(VACUUM_SURFACE_PER_S * DT).toBeGreaterThan(0);
  });

  it('with nothing on, every surface part is injured and no inner part is', () => {
    const { ship, sim } = setup();
    const c = sim.crew[0];
    c.equipment = {};
    setVacuum(ship, sim, c.cell);
    stepSim(ship, sim, DT);
    for (const s of SECTIONS) for (const id of surfaceParts(s)) {
      expect(c.body[id].health, id).toBeLessThan(1);
    }
    for (const p of PARTS) {
      if (isSurface(p.id) || p.id === 'lung_l' || p.id === 'lung_r') continue;
      expect(c.body[p.id].health, p.id).toBe(1);
    }
  });
});

describe('item wear (E2)', () => {
  it('a worn item loses condition per day while worn', () => {
    const { ship, sim } = setup();
    const c = sim.crew[0];
    ITEMS.test_wear = { ...ITEMS.eva_legs, id: 'test_wear', name: 'Wear test', seals: false, wearPerDay: 0.5, hidden: true };
    try {
      const uid = spawnItem(sim, 'test_wear');
      equip(c.equipment, ITEMS.test_wear, uid);
      for (let n = 0; n < 100; n++) stepSim(ship, sim, DT);
      expect(sim.items[uid].condition).toBeLessThan(1);
    } finally {
      delete ITEMS.test_wear;
    }
  });
});

describe('adding an item needs only a def (E5, check 8)', () => {
  const plate: ItemDef = { id: 'test_plate', name: 'Test plate', short: 'Plate', layer: 'shell', covers: ['torso'], color: '#888', walk: 0.7, protect: { debris: 0.6 }, tags: ['armor'], hidden: true };
  const trousers: ItemDef = { id: 'test_snow_trousers', name: 'Test snow trousers', short: 'Snow', layer: 'shell', covers: ['legs'], color: '#eee', walk: 0.85, insulation: 1, tags: ['warm'], hidden: true };
  const cloak: ItemDef = { id: 'test_cloak', name: 'Test cloak', short: 'Cloak', layer: 'shell', covers: ['torso'], color: '#533', tags: ['decorative'], hidden: true };

  function withDefs<T>(defs: ItemDef[], fn: () => T): T {
    for (const d of defs) ITEMS[d.id] = d;
    try { return fn(); } finally { for (const d of defs) delete ITEMS[d.id]; }
  }

  it('a plate in the shell layer slows and protects against debris', () => {
    withDefs([plate], () => {
      const { sim } = setup();
      const c = sim.crew[0];
      equip(c.equipment, plate, spawnItem(sim, plate.id));
      expect(gearStats(c.equipment, sim.items).walk).toBeCloseTo(0.7, 6);
      const before = c.body.torso.health;
      injureWorn(sim, c, 'torso', 0.5, 'debris');
      expect(before - c.body.torso.health).toBeCloseTo(0.5 * (1 - 0.6), 6);
    });
  });

  it('snow trousers and a cloak use their slots with their effects', () => {
    withDefs([trousers, cloak], () => {
      const { sim } = setup();
      const c = sim.crew[0];
      equip(c.equipment, trousers, spawnItem(sim, trousers.id));
      equip(c.equipment, cloak, spawnItem(sim, cloak.id));
      const g = gearStats(c.equipment, sim.items);
      expect(g.walk).toBeCloseTo(0.85, 6);
      expect(g.insulation.legs).toBe(1);
      expect(g.sealed.torso).toBe(false);
      expect(ALL_SLOTS).toContain('legs.shell');
    });
  });
});

describe('the invariant: every item is in exactly one place (check 9)', () => {
  it('after a step, each uid is worn once, stored once, or nowhere it should not be', () => {
    const { ship, sim } = setup();
    const c = sim.crew[0];
    wearEva(sim, c, EVA_O2);
    for (let n = 0; n < 50; n++) stepSim(ship, sim, DT);
    const seen = new Map<number, string>();
    for (const cm of sim.crew) for (const u of Object.values(cm.equipment)) {
      if (u === undefined) continue;
      expect(seen.has(u), `uid ${u} worn twice`).toBe(false);
      seen.set(u, 'worn');
    }
    for (const [a, list] of Object.entries(sim.storage)) for (const u of list) {
      expect(seen.has(u), `uid ${u} in ${a} and ${seen.get(u)}`).toBe(false);
      seen.set(u, 'stored');
    }
    for (const u of Object.keys(sim.items)) expect(seen.has(Number(u)), `item ${u} is nowhere`).toBe(true);
    expect(torsoAir(sim, c)).toBeLessThanOrEqual(EVA_O2);
  });
});
