// Shared time and resource constants. Kept apart from world.ts so that crew.ts can use them without an import cycle.
// All numbers are placeholders for trying things out.
//
// Air (docs/Oxygen_overhaul_plan.md): gas is kept per closed room. A room's amount is in units of
// kPa × triangles, so its level (kPa) is the amount divided by the room's number of triangles.

/** Length of one game day in simulation seconds */
export const DAY_SECONDS = 60;
/** Drinking water per person and day (liters) */
export const WATER_PER_PERSON_DAY = 3;
/** Food units per person and day (one unit is one meal) */
export const FOOD_PER_PERSON_DAY = 1;

// ---------- Air ----------
/** Standard partial pressures in kPa */
export const O2_STANDARD = 21;
export const CO2_STANDARD = 0.4;
/** Oxygen: injectors turn on below O2_TARGET_MIN, extractors above O2_SAFE_MAX; suffocation below O2_SUFFOCATE */
export const O2_TARGET_MIN = 19;
export const O2_SAFE_MAX = 24;
export const O2_SUFFOCATE = 16;
/** CO2: extractors turn on above CO2_SAFE_MAX; suffocation above CO2_SUFFOCATE */
export const CO2_SAFE_MAX = 1.0;
export const CO2_SUFFOCATE = 3.0;
/** Algae center: the CO2 inlet turns on below ALGAE_CO2_ON and fills its room to ALGAE_CO2_TARGET_MIN */
export const ALGAE_CO2_ON = 1.5;
export const ALGAE_CO2_TARGET_MIN = 2.0;
/** A room with less CO2 than this (kPa) makes its algae tanks warn */
export const ALGAE_CO2_LOW = 0.2;
/** Oxygen a person breathes per day, in kPa × triangles (a room of 80 triangles at standard holds 1680) */
export const O2_PER_PERSON_DAY = 120;
/** CO2 breathed out per unit of O2 breathed in */
export const RESP_QUOTIENT = 0.85;
/** Units of CO2 that one running, powered algae tank turns into O2 per day, at full CO2 */
export const ALGAE_RATE_PER_DAY = 300;
/** Gas storage of one O2 or CO2 tank, in the same units */
export const TANK_CAPACITY = 2000;
/** Starting stock: each O2 tank half full, each CO2 tank with a small stock for the algae */
export const START_O2_TANK = TANK_CAPACITY / 2;
export const START_CO2_TANK = 100;
/** A door closes when the total pressure (O2 + CO2 level) differs by more than this in kPa */
export const DOOR_CLOSE_KPA = 6;
/** Gas loss at a breach in percent per second of the room's gas */
export const BREACH_LOSS = 20;
/** Hull plating: % of a room's gas lost per sim second for each open (unplated) outer edge; cap for all holes together */
export const OPEN_EDGE_LOSS = 60;
export const MAX_LOSS = 95;
/** A room below this total pressure (O2 + CO2, kPa) is in vacuum (SM6 phase 2) */
export const VACUUM_KPA = 2;
/** Gas flow through an open door, per second, per kPa of level difference (scaled by room sizes) */
export const DOOR_FLOW_K = 0.5;
