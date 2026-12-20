// Shared time and resource constants. Kept apart from world.ts so that crew.ts can use them without an import cycle.
// All numbers are placeholders for trying things out.

/** Length of one game day in simulation seconds */
export const DAY_SECONDS = 60;
/** Air value lost per person and day, in percentage points of the ship's average */
export const AIR_PER_PERSON_DAY = 0.5;
/** Drinking water per person and day (liters) */
export const WATER_PER_PERSON_DAY = 3;
/** Food units per person and day (one unit is one meal) */
export const FOOD_PER_PERSON_DAY = 1;
