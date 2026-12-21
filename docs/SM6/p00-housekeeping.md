# SM6 · Phase 0 · Housekeeping and the test harness

Branch: `sm6-p0-housekeeping`. Style and conventions: [00-style-guide.md](00-style-guide.md).

## 1. Goal and done-when

Bring the docs in line with the code, settle the open ring-circuit question, give the oxygen machines their sprites, and build a **headless test harness**. The harness runs the example ship for many game days in a test, so every later phase can check balance.

**Done when:**
- The docs listed in §4.1 match the code.
- A ring-circuit test exists and passes (or fails, and the docs say what is true).
- The 8 oxygen machines show sprites instead of fallback triangles.
- `runShip()` (§4.4) runs 30 game days of the example ship, with no events, in under 15 s inside Vitest, and nobody dies.

## 2. Parameters

| Name | Value | Unit | Where |
|---|---|---|---|
| `HARNESS_DAYS_DEFAULT` | 30 | game days | `tests/harness.ts` |
| `HARNESS_TIME_LIMIT_MS` | 15 000 | ms | Vitest timeout of the 30-day test |
| `HARNESS_SAMPLE_S` | 2.5 | sim s (one game hour) | How often the harness samples stocks |

## 3. Data and save format

No change to the save format.

New module `src/sim/rng.ts`: `export function seeded(seed: number): () => number`. It uses Mulberry32, the same function the mockup uses (`rng(seed)`). `createSim` already takes an `rng`; the harness and later the new-game dialog pass `seeded(seed)`.

## 4. Rules, step by step

### 4.1 Docs to update

1. **`04-implementation-plan.md`:**
   - Status table: add a row "Oxygen overhaul: ✅ merged (`54f9d3d`)". Remove "not yet merged".
   - Add rows for M5.5 and M5.6 (✅).
   - Add "SM6: planned, see `SM6_super_plan.md` and `docs/SM6/`".
   - The "Not done: ring circuits" line: update with the result of §4.2.
2. **`03-game-design.md`:**
   - §5 Atmosphere: remove "Below 60 % the crew becomes slow; below 30 % they lose consciousness". Replace it with one sentence pointing to suffocation and poisoning in `Crew mechanics.md`.
   - §8 Controls: speeds become "pause, 1×, 3×, 9×, 15× (keys 1–4, Space pauses)".
   - §5 status line: "built on `main`" instead of "branch `oxygen-overhaul`".
3. **`Crew mechanics.md`:** every "hypoxia" becomes "suffocation". Add a short "Oxygen poisoning" paragraph with the rules from `crew.ts` (`needsAndConditions`).
4. **`Oxygen_overhaul_plan.md`:** status line "merged into `main`". In "As built", "Not done" now lists only the sprites, which phase 0 does.

### 4.2 Ring-circuit test

Test `tests/power.test.ts` → `it('a ring of cables keeps power when one cable is cut')`:
1. A new `Ship`: a 12 × 6 square floor block, one room.
2. A reactor and a cooling loop at the left end, a research station at the right end.
3. Cables in a **ring**: a top row and a bottom row of triangles, joined at both ends, touching the reactor and the station.
4. Run one step: the station is powered.
5. Cut one cable in the top row (`setCableBroken`). Run one step.
6. **Expect:** the station is still powered.
7. A second test: the same, but with a single line instead of a ring. After the cut, the station is **not** powered.

**If the first test passes:** ring circuits work. Remove "Not done" from `04` and keep the help text "a ring of cables keeps the power on".
**If it fails:** the docs keep "not done", and fixing it becomes a separate task (not part of SM6).

### 4.3 Sprites for the oxygen machines

- Same pipeline as the M5.6 sprites: SVG strings in `src/view/sprites/`, registered in `sprites/index.ts`.
- View box `0 0 100 100` for one square.
- Common style:
  - Base plate `#4b535c`, outline `#1d2126`, stroke width 4.
  - Top face 8 % lighter, side shading 20 % darker.
  - A soft shadow is added by the renderer, not the SVG.

| Machine id | Shape (inside 100 × 100) | Accent |
|---|---|---|
| `o2auslass` (O₂ outlet) | Round grille: plate circle r 38, 6 radial slots (8 × 22 px, rounded), centre hub r 8. A small arrow **out of** the centre (pointing up, 14 px), in the accent colour. | `--res-o2` |
| `o2ansaug` (O₂ intake) | Same grille. The arrow points **into** the centre. | `--res-o2` |
| `co2einlass` (CO₂ inlet) | Square grille: rounded rect 70 × 70, 5 horizontal slots. Arrow out. | `--res-co2` |
| `co2ansaug` (CO₂ intake) | Same square grille. Arrow in. | `--res-co2` |
| `o2tank` (O₂ tank) | Upright cylinder seen from above: circle r 40 with a ring band at r 32. A 4-segment fill gauge arc on the right, lit segments in the accent colour. The renderer passes the fill level (see below). | `--res-o2` |
| `co2tank` (CO₂ tank) | Same as the O₂ tank. | `--res-co2` |
| `luftpumpe` (Air pump) | Rounded rect 76 × 60 body, a fan circle r 20 on the left with 5 blades (group `id="spin"`), two pipe stubs on the right (one `--res-o2`, one `--res-co2`). | both |
| `terminal` (System Terminal) | Console: rounded rect 80 × 50 at the top, screen inset 64 × 28 in `#123040` with 3 accent text lines. A small round seat (r 10) below it. | `--acc` |

**Animation** (renderer `animate`, only while active and powered):
- Air pump fan: rotates at 1 turn per sim second.
- Outlet and inlet arrows: pulse opacity 0.4 ↔ 1 with a period of 1.5 sim s, only while their vent is on (`sim.ventOn`).

**Tank fill:** drawn by the renderer on top of the sprite.
- 4 segments on the gauge arc. Each lights when the fill is above 12.5 %, 37.5 %, 62.5 % and 87.5 %.
- The fill is `sim.tanks[anchor] / TANK_CAPACITY`.

### 4.4 Headless harness

`tests/harness.ts` (test helper, not shipped):

```ts
export interface RunOptions {
  ship?: Ship;            // default: createDefaultShip()
  days?: number;          // default HARNESS_DAYS_DEFAULT
  seed?: number;          // default 1
  events?: boolean;       // default false (phase 9 adds the director)
  difficulty?: 'calm' | 'normal' | 'hard'; // used from phase 9 on
}
export interface RunStats {
  daysRun: number;
  deaths: { name: string; day: number; cause: string }[];
  minO2Stored: number; minWater: number; minFood: number; minAvgO2: number; maxAvgCO2: number;
  brownoutHours: number;  // game hours with supply < demand
  events: Record<string, number>; // filled from phase 9 on
  log: string[];          // log texts, filled from phase 1 on
}
export function runShip(o?: RunOptions): RunStats;
```

**How it runs:**
1. `createSim(ship, seeded(seed))`.
2. Loop `stepSim(ship, sim, DT)` for `days × DAY_SECONDS / DT` steps. No rendering.
3. Every `HARNESS_SAMPLE_S`, update the minimums and maximums from the report.
4. Record each death once, with the day and the condition at 1 (or the destroyed vital part) as the cause.

**Speed:** if the 30-day run takes longer than the limit, profile it before changing anything else. The usual suspects are path searches in `pickJob` and `syncGas`.

## 5. Edge cases

| Situation | Behaviour |
|---|---|
| A sprite fails to load | The renderer keeps the fallback triangles (as today) |
| A tank is relocated | Its fill gauge follows `sim.tanks` by the new anchor (already moved by the oxygen code) |
| The harness ship has no crew state | `createSim` spawns the crew, as in the game |

## 6. Interface

No new UI. The sprites appear on the map.

## 7. Log entries

None. The log comes in phase 1.

## 8. Files

- `docs/04-implementation-plan.md`, `docs/03-game-design.md`, `docs/Crew mechanics.md`, `docs/Oxygen_overhaul_plan.md`
- `src/sim/rng.ts` (new)
- `src/view/sprites/o2ansaug.svg`, `co2einlass.svg`, `co2ansaug.svg`, `o2tank.svg`, `co2tank.svg`, `luftpumpe.svg`, `terminal.svg` (new); `o2auslass.svg` (redrawn)
- `src/view/sprites/index.ts`
- `src/view/renderer.ts` (tank gauges, vent and pump animation)
- `tests/power.test.ts` (new), `tests/harness.ts` (new), `tests/harness.test.ts` (new)

## 9. Acceptance checks

1. `runShip()` with default options: `deaths.length === 0`, `daysRun === 30`, finished in under 15 s.
2. `runShip({ seed: 2 })` twice gives identical `RunStats` (determinism).
3. The ring-circuit tests (§4.2) behave as described.
4. Load the example ship: all 8 oxygen machines show sprites at zoom ≥ 12 px per square, and the pump fan turns while running.
5. `grep -ri "hypoxia" docs/` finds nothing, except in a note that it was renamed.

## 10. Defaults chosen

- The vent arrows (out = inject, in = extract) as the only difference between outlet and intake sprites.
- Tank gauges with 4 segments rather than a continuous bar.
