// Equipment (docs/Equipment_framework_plan.md): body sections and layers, item definitions and item instances,
// what worn gear does (gearStats), damage through the worn layers (injureWorn) and the storage rules.
// The registry ITEMS holds the item definitions; nothing outside this file switches on item ids.
// Numbers are placeholders chosen in the plan's "Defaults chosen" list.

import { EVA_O2, EVA_SEAL_MIN } from './constants';
import { injure, type Body, type InjuryCause } from './body';
import { writeLog, type LogEntry } from './log';

/** Body sections, top to bottom; also the display order */
export const SECTIONS = ['head', 'torso', 'legs', 'feet'] as const;
export type Section = (typeof SECTIONS)[number];
/** Layers, inside to outside. Damage passes through them from the outermost to the innermost. */
export const LAYERS = ['skin', 'vest', 'shell'] as const;
export type Layer = (typeof LAYERS)[number];
/** One slot of a crew member: a section and a layer, e.g. 'torso.vest' */
export type SlotKey = `${Section}.${Layer}`;
/** Damage kinds: the injury causes (protection is given per kind) */
export type DamageKind = InjuryCause;

/** Condition an item loses per unit of damage it absorbs */
export const ITEM_WEAR_PER_DAMAGE = 2;
/** Condition per game day for items in a storage that repairs (suit locker, powered) */
export const ITEM_REPAIR_PER_DAY = 0.2;
/** Sim s to put on or take off one item when its definition gives none */
export const DRESS_S_DEFAULT = 0.5;
/** Tags of the items a corpse keeps and a recover job takes back (plan §4.9) */
export const RECOVER_TAGS = ['eva'];

export const ALL_SLOTS: SlotKey[] = SECTIONS.flatMap((s) => LAYERS.map((l) => `${s}.${l}` as SlotKey));

// ---------- Body parts and sections (plan §4.1) ----------

const FINGERS = ['thumb', 'index', 'middle', 'ring', 'pinky'];
const TOES = ['bigtoe', 'secondtoe', 'thirdtoe', 'fourthtoe', 'littletoe'];
const fingerIds = (): string[] => FINGERS.flatMap((f) => [`${f}_l`, `${f}_r`]);
const toeIds = (): string[] => TOES.flatMap((t) => [`${t}_l`, `${t}_r`]);

/** Surface parts: hurt by vacuum when their section is open */
const SURFACE: Record<Section, string[]> = {
  head: ['head', 'neck', 'eye_l', 'eye_r', 'ear_l', 'ear_r', 'nose', 'jaw'],
  torso: ['torso', 'shoulder_l', 'arm_l', 'hand_l', 'shoulder_r', 'arm_r', 'hand_r', ...fingerIds()],
  legs: ['leg_l', 'leg_r'],
  feet: ['foot_l', 'foot_r', ...toeIds()],
};
/** Inner parts: protected by the body around them; vacuum does not hurt them */
const INNER: Record<Section, string[]> = {
  head: ['skull', 'brain', 'tongue'],
  torso: ['ribcage', 'spine', 'heart', 'liver', 'stomach', 'lung_l', 'lung_r', 'kidney_l', 'kidney_r'],
  legs: [],
  feet: [],
};

const SECTION_OF = new Map<string, Section>();
const SURFACE_SET = new Set<string>();
for (const s of SECTIONS) {
  for (const id of SURFACE[s]) { SECTION_OF.set(id, s); SURFACE_SET.add(id); }
  for (const id of INNER[s]) SECTION_OF.set(id, s);
}

/** The section a body part belongs to. Throws for a part that has none (a test checks every part has one). */
export function sectionOf(part: string): Section {
  const s = SECTION_OF.get(part);
  if (!s) throw new Error(`body part ${part} has no section`);
  return s;
}
/** Surface parts (hurt by vacuum when their section is open), of one section */
export function surfaceParts(section: Section): readonly string[] {
  return SURFACE[section];
}
export function isSurface(part: string): boolean {
  return SURFACE_SET.has(part);
}
/** Every part with its section, for the test that checks the table covers PARTS */
export function sectionTable(): [string, Section][] {
  return [...SECTION_OF];
}

// ---------- Item definitions (plan §4.2) ----------

export interface ItemDef {
  id: string;
  name: string;
  /** Short name for the 72 px slot cell */
  short: string;
  layer: Layer;
  /** Sections the item covers; usually one */
  covers: Section[];
  /** Map and slot swatch colour */
  color: string;
  // Effects while worn (each defaults to neutral)
  /** × walking speed (1 = none) */
  walk?: number;
  /** × work speed */
  work?: number;
  /** 0..1 share of that damage it absorbs, per covered section (scaled by condition) */
  protect?: Partial<Record<DamageKind, number>>;
  /** Vacuum seal for the covered sections (EVA) */
  seals?: boolean;
  /** Per covered section; inert until a temperature system exists */
  insulation?: number;
  /** O2 capacity (only the EVA torso today) */
  air?: number;
  // Handling
  /** Sim s to put on or take off */
  dressS?: number;
  /** Condition lost per game day worn */
  wearPerDay?: number;
  /** 'eva', 'armor', 'warm', 'decorative' ... used by kits and storage filters */
  tags: string[];
  /** Kit id: worn only while that kit is needed (EVA: 'vacuum') */
  situational?: string;
  /** Test-only items: never offered in the interface */
  hidden?: boolean;
}

const EVA_COLOR = '#f2c14e';

/** The item registry. Adding an item means adding one def here (plan §4.10). */
export const ITEMS: Record<string, ItemDef> = {
  eva_helmet: {
    id: 'eva_helmet', name: 'EVA helmet', short: 'Helmet', layer: 'vest', covers: ['head'], color: EVA_COLOR,
    walk: 1, work: 0.875, protect: { burn: 0.3, debris: 0.3 }, seals: true, dressS: 0.5, tags: ['eva'], situational: 'vacuum',
  },
  eva_torso: {
    id: 'eva_torso', name: 'EVA torso (life support)', short: 'Torso', layer: 'vest', covers: ['torso'], color: EVA_COLOR,
    walk: 1, work: 0.8, protect: { burn: 0.3, debris: 0.2 }, seals: true, air: EVA_O2, dressS: 0.5, tags: ['eva'], situational: 'vacuum',
  },
  eva_legs: {
    id: 'eva_legs', name: 'EVA leggings', short: 'Legs', layer: 'vest', covers: ['legs'], color: EVA_COLOR,
    walk: 0.92, work: 1, protect: { burn: 0.3, debris: 0.2 }, seals: true, dressS: 0.5, tags: ['eva'], situational: 'vacuum',
  },
  eva_boots: {
    id: 'eva_boots', name: 'EVA boots', short: 'Boots', layer: 'vest', covers: ['feet'], color: EVA_COLOR,
    walk: 0.925, work: 1, protect: { burn: 0.3, debris: 0.2 }, seals: true, dressS: 0.5, tags: ['eva'], situational: 'vacuum',
  },
};

/** The EVA set: the four pieces a full set is made of, in the order they are worn */
export const EVA_SET = ['eva_helmet', 'eva_torso', 'eva_legs', 'eva_boots'];

/** Problems with one item definition (empty when valid). Run at load and in a test. */
export function itemProblems(d: ItemDef): string[] {
  const out: string[] = [];
  if (!d.covers.length) out.push(`${d.id}: covers no section`);
  if (new Set(d.covers).size !== d.covers.length) out.push(`${d.id}: a section is repeated`);
  if (!LAYERS.includes(d.layer)) out.push(`${d.id}: unknown layer ${d.layer}`);
  const inRange = (name: string, v: number | undefined, lo: number, hi: number) => {
    if (v !== undefined && !(v >= lo && v <= hi)) out.push(`${d.id}: ${name} ${v} out of range`);
  };
  inRange('walk', d.walk, 0, 1.5);
  inRange('work', d.work, 0, 1.5);
  inRange('insulation', d.insulation, 0, 10);
  inRange('dressS', d.dressS, 0, 60);
  inRange('wearPerDay', d.wearPerDay, 0, 10);
  inRange('air', d.air, 0, Number.MAX_SAFE_INTEGER);
  for (const [k, v] of Object.entries(d.protect ?? {})) inRange(`protect.${k}`, v, 0, 1);
  if (d.air !== undefined && !d.covers.includes('torso')) out.push(`${d.id}: has air but does not cover the torso`);
  if (!Array.isArray(d.tags)) out.push(`${d.id}: tags is not a list`);
  return out;
}

/** Problems across the whole registry (empty when all defs are valid) */
export function registryProblems(): string[] {
  return Object.values(ITEMS).flatMap(itemProblems);
}

/** The slots an item occupies: one per covered section, all in its layer */
export function slotsOf(def: ItemDef): SlotKey[] {
  return def.covers.map((s) => `${s}.${def.layer}` as SlotKey);
}

// ---------- Item instances, slots and storage (plan §4.3) ----------

export interface Item {
  uid: number;
  def: string;
  /** 0 (broken) to 1 (new) */
  condition: number;
  /** O2 left, for an item with air */
  air?: number;
  /** Crew member id this item was taken off for (a kit displaced it), while it waits in storage */
  heldFor?: number;
}

/** The item store: every item in the game, by uid */
export interface ItemStore {
  items: Record<number, Item>;
}

/** What the item code reads and writes of the simulation: the items, and the ship log */
export interface GearWorld extends ItemStore {
  log?: LogEntry[];
  logRev?: number;
  time?: number;
}

/** A crew member as far as the gear code needs them */
export interface Wearer {
  id: number;
  name: string;
  equipment: Partial<Record<SlotKey, number>>;
  body: Body;
}

/** The next free uid (uids are never reused while the item is alive) */
function nextUid(items: Record<number, Item>): number {
  let max = 0;
  for (const k of Object.keys(items)) max = Math.max(max, Number(k));
  return max + 1;
}

/** Creates an item of a def in the store and returns its uid. Air items start full. */
export function spawnItem(store: ItemStore, defId: string, condition = 1): number {
  const def = ITEMS[defId];
  if (!def) throw new Error(`no item def ${defId}`);
  const uid = nextUid(store.items);
  store.items[uid] = { uid, def: defId, condition, ...(def.air !== undefined ? { air: def.air } : {}) };
  return uid;
}

/** Removes items from the store (the ones nothing holds any more) */
export function deleteItems(store: ItemStore, uids: number[]): void {
  for (const u of uids) delete store.items[u];
}

/** The def of an item uid, or undefined */
export function defOf(store: ItemStore, uid: number): ItemDef | undefined {
  const it = store.items[uid];
  return it ? ITEMS[it.def] : undefined;
}

/** Whether an item def carries a tag */
export function hasTag(def: ItemDef | undefined, tag: string): boolean {
  return def !== undefined && def.tags.includes(tag);
}

/** Whether a def is kept only while its kit is needed (never an everyday choice) */
export function isSituational(def: ItemDef | undefined): boolean {
  return def?.situational !== undefined;
}

/** The uids worn, each once (a multi-section item is in several slots) */
export function wornUids(equipment: Partial<Record<SlotKey, number>>): number[] {
  return [...new Set(Object.values(equipment).filter((u): u is number => u !== undefined))];
}

/** The slot keys one uid occupies in a crew member's equipment */
export function slotsHolding(equipment: Partial<Record<SlotKey, number>>, uid: number): SlotKey[] {
  return ALL_SLOTS.filter((k) => equipment[k] === uid);
}

/** Removes an item from the slots it occupies. Returns the slot keys it had. */
export function unequip(equipment: Partial<Record<SlotKey, number>>, uid: number): SlotKey[] {
  const keys = slotsHolding(equipment, uid);
  for (const k of keys) delete equipment[k];
  return keys;
}

/** Puts an item into the slots of its def (the caller makes sure they are free). */
export function equip(equipment: Partial<Record<SlotKey, number>>, def: ItemDef, uid: number): void {
  for (const k of slotsOf(def)) equipment[k] = uid;
}

/** Items in a storage that are stock (not held for a crew member): these count against its slots */
export function stockCount(store: ItemStore, list: number[]): number {
  return list.filter((u) => store.items[u] && store.items[u].heldFor === undefined).length;
}

/** Whether a storage with these accepted tags takes an item of this def ([] = anything wearable) */
export function accepts(accept: string[], def: ItemDef): boolean {
  return accept.length === 0 || def.tags.some((t) => accept.includes(t));
}

// ---------- Gear stats (plan §4.4) ----------

export interface GearStats {
  /** Product of the walking factors of the worn items */
  walk: number;
  /** Product of the work factors of the worn items */
  work: number;
  /** Per section: an item that seals is worn there and its condition is at least EVA_SEAL_MIN */
  sealed: Record<Section, boolean>;
  fullySealed: boolean;
  /** Uid of the worn item with air, if the head is sealed too (no helmet, no air) */
  airItem: number | null;
  /** O2 in the air item, and its capacity (0 when there is none) */
  air: number;
  airMax: number;
  /** Per section, summed over the worn items; inert until a temperature rule exists */
  insulation: Record<Section, number>;
}

/** What the worn items do. Walk and work do not depend on condition; seals do (EVA_SEAL_MIN). */
export function gearStats(equipment: Partial<Record<SlotKey, number>>, items: Record<number, Item>): GearStats {
  let walk = 1;
  let work = 1;
  const sealed = Object.fromEntries(SECTIONS.map((s) => [s, false])) as Record<Section, boolean>;
  const insulation = Object.fromEntries(SECTIONS.map((s) => [s, 0])) as Record<Section, number>;
  const seen = new Set<number>();
  for (const s of SECTIONS) {
    for (const l of LAYERS) {
      const uid = equipment[`${s}.${l}`];
      if (uid === undefined) continue;
      const item = items[uid];
      const def = item ? ITEMS[item.def] : undefined;
      if (!item || !def) continue;
      if (!seen.has(uid)) {
        seen.add(uid);
        walk *= def.walk ?? 1;
        work *= def.work ?? 1;
      }
      if (def.seals && item.condition >= EVA_SEAL_MIN) sealed[s] = true;
      insulation[s] += def.insulation ?? 0;
    }
  }
  const fullySealed = SECTIONS.every((s) => sealed[s]);
  let airItem: number | null = null;
  let air = 0;
  let airMax = 0;
  for (const uid of seen) {
    const item = items[uid];
    const def = ITEMS[item.def];
    if (def.air === undefined) continue;
    airMax = def.air;
    if (sealed.head) { airItem = uid; air = item.air ?? 0; }
    break;
  }
  return { walk, work, sealed, fullySealed, airItem, air, airMax, insulation };
}

/** The worn item with air, whether or not the head seals (its air is shown and counted down by the wearer) */
export function airOfWorn(equipment: Partial<Record<SlotKey, number>>, items: Record<number, Item>): { uid: number; air: number; max: number } | null {
  for (const uid of wornUids(equipment)) {
    const item = items[uid];
    const def = item ? ITEMS[item.def] : undefined;
    if (def?.air !== undefined) return { uid, air: item.air ?? 0, max: def.air };
  }
  return null;
}

// ---------- Damage through the layers (plan §4.5) ----------

/**
 * Damage to a body part, passing through the worn layers from the outside in: each item absorbs
 * protect[kind] × condition of the damage and loses condition for it. An item at condition 0 is destroyed.
 * What is left goes to the body part.
 */
export function injureWorn(sim: GearWorld, c: Wearer, part: string, amount: number, kind: DamageKind): void {
  const section = sectionOf(part);
  let left = amount;
  for (const layer of [...LAYERS].reverse()) {
    const uid = c.equipment[`${section}.${layer}`];
    if (uid === undefined || left <= 0) continue;
    const item = sim.items[uid];
    const def = item ? ITEMS[item.def] : undefined;
    if (!item || !def) continue;
    const absorbed = left * (def.protect?.[kind] ?? 0) * item.condition;
    if (absorbed <= 0) continue;
    item.condition = Math.max(0, item.condition - absorbed * ITEM_WEAR_PER_DAMAGE);
    left -= absorbed;
    if (item.condition <= 0) destroyWorn(sim, c, uid);
  }
  injure(c.body, part, Math.max(0, left), kind);
}

/** An item worn by a crew member is destroyed: removed from its slots and from the store, with a log entry */
export function destroyWorn(sim: GearWorld, c: Wearer, uid: number): void {
  const def = ITEMS[sim.items[uid]?.def ?? ''];
  unequip(c.equipment, uid);
  delete sim.items[uid];
  if (def) {
    writeLog(sim, {
      cat: 'crew', sev: 'warn', title: `${def.short} destroyed`, crew: c.id,
      text: `${c.name}'s ${def.name.toLowerCase()} was destroyed.`,
    });
  }
}
