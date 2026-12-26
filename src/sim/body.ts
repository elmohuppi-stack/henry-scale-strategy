// Body of a crew member: parts, capacities, immunity and death. Pure functions, no state.
// Rules: docs/Crew mechanics.md, section 2. Numbers are placeholders.

import { DAY_SECONDS } from './constants';

export interface PartDef {
  id: string;
  parent: string | null;
  /** Paired parts share a capacity: each side counts for half */
  pair?: string;
  /** Destroying a vital part kills the crew member */
  vital?: boolean;
}

const finger = (side: string, name: string, parent: string): PartDef => ({ id: `${name}_${side}`, parent });
const toe = (side: string, name: string, parent: string): PartDef => ({ id: `${name}_${side}`, parent });

/** The body tree: RimWorld's, without the waist and with breathing only from the lungs. Root: torso. */
export const PARTS: PartDef[] = [
  { id: 'torso', parent: null, vital: true },
  { id: 'ribcage', parent: 'torso' },
  { id: 'spine', parent: 'torso' },
  { id: 'heart', parent: 'torso', vital: true },
  { id: 'liver', parent: 'torso' },
  { id: 'stomach', parent: 'torso' },
  { id: 'lung_l', parent: 'torso', pair: 'lungs' },
  { id: 'lung_r', parent: 'torso', pair: 'lungs' },
  { id: 'kidney_l', parent: 'torso', pair: 'kidneys' },
  { id: 'kidney_r', parent: 'torso', pair: 'kidneys' },
  { id: 'neck', parent: 'torso', vital: true },
  { id: 'head', parent: 'neck', vital: true },
  { id: 'skull', parent: 'head' },
  { id: 'brain', parent: 'skull', vital: true },
  { id: 'eye_l', parent: 'head', pair: 'eyes' },
  { id: 'eye_r', parent: 'head', pair: 'eyes' },
  { id: 'ear_l', parent: 'head', pair: 'ears' },
  { id: 'ear_r', parent: 'head', pair: 'ears' },
  { id: 'nose', parent: 'head' },
  { id: 'jaw', parent: 'head' },
  { id: 'tongue', parent: 'jaw' },
  { id: 'shoulder_l', parent: 'torso', pair: 'arms' },
  { id: 'arm_l', parent: 'shoulder_l' },
  { id: 'hand_l', parent: 'arm_l' },
  ...['thumb', 'index', 'middle', 'ring', 'pinky'].map((n) => finger('l', n, 'hand_l')),
  { id: 'shoulder_r', parent: 'torso', pair: 'arms' },
  { id: 'arm_r', parent: 'shoulder_r' },
  { id: 'hand_r', parent: 'arm_r' },
  ...['thumb', 'index', 'middle', 'ring', 'pinky'].map((n) => finger('r', n, 'hand_r')),
  { id: 'leg_l', parent: 'torso', pair: 'legs' },
  { id: 'foot_l', parent: 'leg_l' },
  ...['big', 'second', 'third', 'fourth', 'little'].map((n) => toe('l', `${n}toe`, 'foot_l')),
  { id: 'leg_r', parent: 'torso', pair: 'legs' },
  { id: 'foot_r', parent: 'leg_r' },
  ...['big', 'second', 'third', 'fourth', 'little'].map((n) => toe('r', `${n}toe`, 'foot_r')),
];

const BY_ID = new Map(PARTS.map((p) => [p.id, p]));

export interface PartState {
  /** 0 (destroyed) to 1 (healthy) */
  health: number;
  /** Removed or lost: counts as 0, and so does everything below it */
  missing: boolean;
  /** Cause of the last injury, cleared when the part is healed (SM6 phase 4) */
  cause?: InjuryCause;
  /** A prosthetic or implant takes this part's place */
  replacement?: { id: string; efficiency: number };
}

export type Body = Record<string, PartState>;

export function freshBody(): Body {
  const body: Body = {};
  for (const p of PARTS) body[p.id] = { health: 1, missing: false };
  return body;
}

/** Efficiency of the part itself, without its parents. */
function ownEfficiency(s: PartState): number {
  if (s.missing) return 0;
  if (s.replacement) return Math.max(0, s.replacement.efficiency);
  return Math.max(0, Math.min(1, s.health));
}

/** Each part's chain of ids, itself first then its parents. Built once per part: the parents never change. */
const chains = new Map<string, string[]>();
function chainOf(id: string): string[] {
  let c = chains.get(id);
  if (!c) {
    c = [];
    for (let cur: string | null = id; cur !== null; cur = BY_ID.get(cur)?.parent ?? null) c.push(cur);
    chains.set(id, c);
  }
  return c;
}

/** Efficiency of a part including its parents: a part under a lost parent counts as lost. */
export function efficiency(body: Body, id: string): number {
  let e = 1;
  for (const cur of chainOf(id)) e *= ownEfficiency(body[cur]);
  return e;
}

export interface Capacities {
  moving: number;
  manipulation: number;
  breathing: number;
  sight: number;
  hearing: number;
  eating: number;
  talking: number;
  digestion: number;
  bloodPumping: number;
  bloodFiltration: number;
  consciousness: number;
}

const avg = (xs: number[]): number => xs.reduce((s, x) => s + x, 0) / xs.length;

/** A hand or foot with its digits: the digits add a small part to the limb. */
function limb(body: Body, id: string, digits: string[]): number {
  return efficiency(body, id) * (0.8 + 0.2 * avg(digits.map((d) => efficiency(body, d))));
}

/** Physical traits: frail lowers moving, manipulation and breathing by 10 %; sturdy raises immunity by 20 %. */
export const TRAIT_NAMES: Record<string, string> = { frail: 'Frail', sturdy: 'Sturdy' };

/** Digit ids, built once: capacities() runs several times per crew member per step */
const FINGERS: Record<'l' | 'r', string[]> = {
  l: ['thumb', 'index', 'middle', 'ring', 'pinky'].map((n) => `${n}_l`),
  r: ['thumb', 'index', 'middle', 'ring', 'pinky'].map((n) => `${n}_r`),
};
const TOES: Record<'l' | 'r', string[]> = {
  l: ['bigtoe', 'secondtoe', 'thirdtoe', 'fourthtoe', 'littletoe'].map((n) => `${n}_l`),
  r: ['bigtoe', 'secondtoe', 'thirdtoe', 'fourthtoe', 'littletoe'].map((n) => `${n}_r`),
};

export function capacities(body: Body, traits: string[] = []): Capacities {
  const e = (id: string): number => efficiency(body, id);
  const pair = (a: string, b: string): number => (e(a) + e(b)) / 2;
  const arm = (side: 'l' | 'r'): number => limb(body, `hand_${side}`, FINGERS[side]);
  const leg = (side: 'l' | 'r'): number => limb(body, `foot_${side}`, TOES[side]);
  const spine = e('spine');
  const frail = traits.includes('frail') ? 0.9 : 1;
  return {
    // Losing the spine stops all movement; losing both legs does too
    moving: (spine < 0.5 ? 0 : (leg('l') + leg('r')) / 2) * frail,
    manipulation: ((arm('l') + arm('r')) / 2) * frail,
    breathing: pair('lung_l', 'lung_r') * frail,
    sight: pair('eye_l', 'eye_r'),
    hearing: pair('ear_l', 'ear_r'),
    eating: e('jaw') * e('tongue'),
    talking: e('jaw') * e('tongue'),
    digestion: e('stomach') * e('liver'),
    bloodPumping: e('heart'),
    bloodFiltration: (e('kidney_l') + e('kidney_r') + e('liver')) / 3,
    consciousness: e('brain'),
  };
}

/**
 * Immunity from 0 to 1. Liver lost: 5 %. One kidney lost: half. Both kidneys lost: 5 %.
 * Liver and both kidneys lost: no immunity at all.
 */
export function immunity(body: Body, traits: string[] = []): number {
  const liver = efficiency(body, 'liver');
  const kidneys = (efficiency(body, 'kidney_l') + efficiency(body, 'kidney_r')) / 2;
  if (liver === 0 && kidneys === 0) return 0;
  const kidneyFactor = Math.max(0.05, kidneys);
  const liverCap = Math.max(0.05, liver);
  const base = Math.min(kidneyFactor, liverCap);
  return traits.includes('sturdy') ? Math.min(1, base * 1.2) : base;
}

/**
 * Fits a prosthetic or implant in place of a part, lost or not. The part works at `efficiency`,
 * and the parts below it work again.
 */
export function fitProsthetic(body: Body, id: string, efficiency: number): void {
  body[id] = {
    health: 1,
    missing: false,
    replacement: { id: `prosthetic_${id}`, efficiency: Math.max(0, Math.min(1, efficiency)) },
  };
}

/** True if a vital part is destroyed (death). */
export function vitalDestroyed(body: Body): boolean {
  return PARTS.some((p) => p.vital && efficiency(body, p.id) === 0);
}

/** Damages a part by `amount` (0..1). */
export function damagePart(body: Body, id: string, amount: number): void {
  body[id].health = Math.max(0, body[id].health - amount);
}

// ---------- Injuries and healing (SM6 phase 4) ----------
// Numbers are placeholders. Parts at health 0 are destroyed and do not heal.

/** Where an injury came from. The sources (vacuum, burns, debris) come in later phases. */
export type InjuryCause = 'vacuum' | 'burn' | 'debris' | 'other';
/** Health per game day that a part heals by itself (no doctor or medicine in SM6) */
export const HEAL_PER_DAY = 0.3;
/** Internal organs heal at this share of the outer rate */
export const HEAL_INTERNAL_FACTOR = 0.5;
/** Pain per unit of damage, summed over the parts */
export const PAIN_PER_DAMAGE = 0.25;
/** A part below this sends the crew member to the sickbay */
export const INJURY_SEEK = 0.6;
/** Summed damage that also sends them to the sickbay */
export const INJURY_TOTAL_SEEK = 1.5;
/** They leave the sickbay when every damaged part is at least this */
export const INJURY_LEAVE = 0.9;
export const INTERNAL_PARTS = ['heart', 'liver', 'stomach', 'lung_l', 'lung_r', 'kidney_l', 'kidney_r', 'brain', 'spine'];
export const OUTER_PARTS = [
  'torso', 'head', 'neck', 'arm_l', 'arm_r', 'hand_l', 'hand_r', 'leg_l', 'leg_r', 'foot_l', 'foot_r',
  'eye_l', 'eye_r', 'ear_l', 'ear_r', 'nose', 'jaw',
];

/** Damages a part and records the cause. Nothing happens to a part that is missing, destroyed, or under a lost parent. */
export function injure(body: Body, id: string, amount: number, cause: InjuryCause): void {
  const s = body[id];
  if (!s || s.missing || s.health <= 0 || efficiency(body, id) === 0) return;
  s.health = Math.max(0, s.health - amount);
  s.cause = cause;
}

/** Heals every damaged part that is not destroyed. `factor` is 1, or more on a working med bed. */
export function healStep(body: Body, dt: number, factor: number): void {
  for (const id of Object.keys(body)) {
    const s = body[id];
    if (s.missing || s.health <= 0 || s.health >= 1) continue;
    const rate = HEAL_PER_DAY * (INTERNAL_PARTS.includes(id) ? HEAL_INTERNAL_FACTOR : 1) * factor;
    s.health = Math.min(1, s.health + (rate * dt) / DAY_SECONDS);
    if (s.health >= 1) delete s.cause;
  }
}

/** Pain from 0 to 1: the summed damage of all parts that are not missing (a destroyed part counts as full damage). */
export function pain(body: Body): number {
  let damage = 0;
  for (const id of Object.keys(body)) {
    const s = body[id];
    if (!s.missing) damage += 1 - s.health;
  }
  return Math.min(1, PAIN_PER_DAMAGE * damage);
}

/** True when a part is hurt enough to send the crew member to the sickbay. */
export function injured(body: Body): boolean {
  let total = 0;
  for (const id of Object.keys(body)) {
    const s = body[id];
    if (s.missing) continue;
    total += 1 - s.health;
    if (s.health > 0 && s.health < INJURY_SEEK) return true;
  }
  return total >= INJURY_TOTAL_SEEK;
}

/** True when every damaged (not destroyed) part is at least INJURY_LEAVE. */
export function healedEnough(body: Body): boolean {
  return Object.values(body).every((s) => s.missing || s.health <= 0 || s.health >= 1 || s.health >= INJURY_LEAVE);
}

/** Debug: damages a random outer part that still works. Returns its id, or null when there is none. */
export function injureRandomOuter(body: Body, rng: () => number, amount = 0.4): string | null {
  const ids = OUTER_PARTS.filter((id) => !body[id].missing && efficiency(body, id) > 0);
  if (!ids.length) return null;
  const id = ids[Math.floor(rng() * ids.length)];
  injure(body, id, amount, 'other');
  return id;
}
