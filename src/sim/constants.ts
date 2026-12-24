// Shared time and resource constants. Kept apart from world.ts so that crew.ts can use them without an import cycle.
// All numbers are placeholders for trying things out.
//
// Air (docs/Oxygen_overhaul_plan.md): gas is kept per closed room. A room's amount is in units of
// kPa × triangles, so its level (kPa) is the amount divided by the room's number of triangles.

/** One game day, in sim seconds (12 real minutes at 1x). Per-day rates keep their meaning at any length. */
export const DAY_SECONDS = 720;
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

// ---------- Machine condition and culture (SM6 phase 3) ----------
/** Condition (0..1) below which a maintenance job is queued */
export const MAINTAIN_AT = 0.7;
/** Condition below which a machine's output starts to fall */
export const DEGRADE_AT = 0.5;
/** A machine at or below this condition is broken: it stops and draws no power */
export const BROKEN_AT = 0.2;
/** Share of the wear while a machine stands ready (Bereit) and powered */
export const IDLE_WEAR_SHARE = 0.25;
/** Repair work multiplier when the machine's condition is exactly 0 */
export const WRECKED_WORK_FACTOR = 3;
/** Biomass a reseed uses */
export const RESEED_BIOMASS = 5;
/** Culture after a reseed */
export const CULTURE_START = 0.1;
/** Culture regrown per game day (0.1 to 1 in one day) */
export const CULTURE_REGROW_PER_DAY = 0.9;
/** Game days without water, CO2 (algae) or power before the culture dies */
export const CULTURE_STARVE_DAYS = 1;
/** Culture lost per game day once starving */
export const CULTURE_DIE_PER_DAY = 1;
/** Culture lost per sim second in a vacuum room */
export const CULTURE_VACUUM_PER_S = 0.2;

// Vacuum and the crew (SM6 phase 5)
/** Total room pressure (O2 + CO2, kPa) below which the air is unsafe. Severity is 1 at VACUUM_KPA. */
export const LOW_PRESSURE_KPA = 8;
/** Gas moved through a door when someone passes a pressure-closed door, in triangles' worth */
export const DOOR_GULP_TRI = 6;
/** Decompression per sim s at full severity */
export const DECOMP_PER_S = 0.125;
/** Decompression lost per sim s in safe air */
export const DECOMP_RECOVER_PER_S = 0.02;
/** Consciousness is multiplied by max(0, 1 - this × decompression): they pass out at about 0.5 */
export const DECOMP_CONSCIOUSNESS = 1.8;
/** Equipment framework (docs/Equipment_framework_plan.md §3): vacuum injury per sim s at full severity, on every
 *  surface part of an unsealed section; the eyes and the lungs take more while the head is unsealed. */
export const VACUUM_SURFACE_PER_S = 0.01;
export const VACUUM_EYES_PER_S = 0.02;
export const VACUUM_LUNGS_PER_S = 0.04;
/** Share of the decompression rate that comes through each section while it is not sealed */
export const VACUUM_SHARE = { head: 0.5, torso: 0.3, legs: 0.1, feet: 0.1 } as const;
/** Suffocation per sim s at bad air = 1 and breathing 1 (replaces the per-day rate) */
export const SUFFOCATION_PER_S = 0.08;
/** Suffocation lost per sim s in good air */
export const SUFFOCATION_RECOVER_PER_S = 0.1;

// EVA set and storage (SM6 phase 6; equipment framework E1)
/** Game days of breathing in a full EVA torso piece (the plan's default: "survivable for a few days") */
export const EVA_AIR_DAYS = 3;
/** O2 in a full EVA torso piece: one person's breathing for EVA_AIR_DAYS */
export const EVA_O2 = O2_PER_PERSON_DAY * EVA_AIR_DAYS;
/** Condition below which an EVA piece no longer seals its section */
export const EVA_SEAL_MIN = 0.3;
/** O2 per sim s a locker puts into a suit that needs it, from its room's air */
export const SUIT_REFILL_PER_S = 18;
/** A suit is taken only with at least this share of full air */
export const SUIT_START_MIN = 0.5;
/** Walking speed factor while carrying a person (rescue) */
export const RESCUE_CARRY_SPEED = 0.6;
/** Share of full suit air below which the wearer stops work and goes back to a locker */
export const SUIT_RETURN_AT = 0.25;
/** Extra path cost of passing an airlock door, in world units (SM6 phase 7) */
export const AIRLOCK_PATH_COST = 3;
/** Going to sleep in a suit: the suit is returned first if a locker is this close, in squares (SM6 phase 6) */
export const SUIT_SLEEP_RANGE = 30;

// Airlocks (SM6 phase 7)
/** Gas units per sim s per working pressure pump (O2 + CO2 together, in proportion) */
export const AIRLOCK_PUMP_PER_S = 150;
/** kPa: "equal" for the pump target */
export const AIRLOCK_EQUAL_KPA = 0.5;
/** kPa: pumped-out level before the hull door opens */
export const AIRLOCK_SPACE_KPA = 0.5;
/** Seconds a door stays open after the last crew member has passed, and at most per opening */
export const AIRLOCK_OPEN_HOLD_S = 2;
export const AIRLOCK_OPEN_MAX_S = 10;
/** Seconds to close a door */
export const AIRLOCK_CLOSE_S = 1;
/** Seconds of pumping in before the door opens anyway (the tanks are empty) */
export const AIRLOCK_PUMP_TIMEOUT_S = 15;

// Electrolyser (SM6 phase 8)
/** Litres of water split per game day at full rate */
export const ELECTRO_L_PER_DAY = 20;
/** O2 units made per litre (600 per day: about five people's breathing) */
export const ELECTRO_O2_PER_L = 30;
/** Share of O2 tank capacity it fills up to (default; each electrolyser can be set) */
export const ELECTRO_FILL_TARGET = 0.6;
/** It starts again only below the target minus this */
export const ELECTRO_HYSTERESIS = 0.05;
/** Litres of water it never uses: kept for drinking */
export const ELECTRO_WATER_RESERVE = 30;

/** Oxygen at or above this (kPa) lets a fire burn (SM6 phase 10) */
export const FIRE_MIN_O2 = 12;
