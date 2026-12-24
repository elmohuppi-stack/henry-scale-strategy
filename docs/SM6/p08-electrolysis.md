# SM6 · Phase 8 · Electrolysis: O₂ from water

Branch: `sm6-p8-electrolysis`. Style and conventions: [00-style-guide.md](00-style-guide.md).

## 1. Goal and done-when

Gas lost to space has to come back from somewhere. The **electrolyser** splits water into O₂ and stores it in the O₂ tanks. That ties every breach, door gulp, suit refill and new room back to water, and so to ice.

**Done when:**
1. After a breach empties a room and the vents refill it, the O₂ tanks are lower. The electrolyser brings them back up to the fill target, using water.
2. It stops at the fill target, when water runs out, and when the tanks are full.
3. Its power draw shows in the power balance (12+ MW while running).

## 2. Parameters

| Name | Value | Unit | Where |
|---|---|---|---|
| `ELECTRO_L_PER_DAY` | 20 | liters of water per game day at full rate | `constants.ts` |
| `ELECTRO_O2_PER_L` | 30 | O₂ units per liter (600 per day: about 5 people's breathing) | `constants.ts` |
| `ELECTRO_FILL_TARGET` | 0.6 | share of O₂ tank capacity it fills up to (default, per machine adjustable) | `constants.ts` |
| `ELECTRO_HYSTERESIS` | 0.05 | it starts again only below target − 0.05 | `constants.ts` |
| `ELECTRO_WATER_RESERVE` | 30 | liters: it doesn't use the last 30 L of drinking water | `constants.ts` |

**New machine `elektrolyse` (Electrolyser):**

| Field | Value |
|---|---|
| name | Electrolyser |
| roomType | Recycling |
| radius | 1.0 (plus of 5 squares) |
| color | `#9fe0ff` |
| short | Electro |
| base / act | 4 / 12 MW |
| prio | 2 |
| life | true |
| defState | `aktiv` |
| wear | 0.03 per day |
| network | O₂ (added to `O2_NET_TYPES`) |

## 3. Data and save format

- `ship.electroTarget: Map<anchor, number>`: the fill target per electrolyser. Missing means `ELECTRO_FILL_TARGET`.
- Saved: `electroTarget: [anchor, value][]`. `SHIP_VERSION` 16 → 17.
- Simulation state `electroOn: Record<anchor, boolean>` for the hysteresis (not saved; starts false and turns on at the first check if below target).

**Example ship:** one electrolyser in the Recycling room, on the free plus-shaped spot nearest the O₂ tanks, piped to the O₂ network.
- The reactor budget must still cover it. Check with the harness; if the ship falls short, raise the example reactor count or lower the base load to 3 MW. Record the choice in "As built".

## 4. Rules, step by step

In the water step (step 5 of the step order), for each electrolyser:

1. **Working** = state Active, powered, condition > `BROKEN_AT`, on an O₂ network.
   - If not working: skip. Issues for each failed condition.
2. **Fill share** `f` = (sum of O₂ tanks on its network) / (their total capacity).
   - **If there are no O₂ tanks on the network:** issue "Not connected to O₂ tanks." Skip.
3. **Hysteresis:**
   - If `electroOn` and `f ≥ target`: `electroOn = false`.
   - If not `electroOn` and `f < target − ELECTRO_HYSTERESIS`: `electroOn = true`.
4. **If not `electroOn`:** the machine draws only base load. It is treated as Ready for power: its active load isn't counted this step.
   - The power step runs before the water step, so this uses the **previous** step's `electroOn`. That is fine.
5. **If `electroOn`:**
   1. `liters = min(ELECTRO_L_PER_DAY × outputFactor(condition) × dt / DAY_SECONDS, sim.water − ELECTRO_WATER_RESERVE)`.
   2. If `liters ≤ 0`: issue "No water to split (keeps the last 30 L for drinking)." Skip.
   3. `sim.water −= liters`.
   4. Add `liters × ELECTRO_O2_PER_L` to the O₂ tanks of its network, spread in proportion to each tank's free space. Anything that doesn't fit is lost (it can't happen with the target ≤ 1, but it's safe).
6. **The water rate** (`waterRate`) includes the electrolyser's use, so "water days left" in the resource bar reflects it.

## 5. Edge cases

| Situation | Behaviour |
|---|---|
| Two electrolysers on the same network | Each runs its own hysteresis and adds its own share |
| Fill target set to 0 | It never runs |
| Fill target set to 1 | It runs until the tanks are full |
| Power short | The electrolyser has prio 2. It is shed before life support prio 1, as the existing brownout rules do |
| Water exactly at the reserve | It stops, with the issue. The algae keep their water (the algae aren't limited by the reserve). |

## 6. Interface

### 6.1 Sprite (`elektrolyse.svg`, plus shape in a 300 × 300 box, so it is drawn on the 3 × 3 box like other radius-1 machines)

- **Centre square:** a round tank r 40, light grey, with a water gauge (blue arc).
- **Left and right arms:** electrode stacks, 5 thin vertical plates each.
- **Top arm:** an O₂ outlet stub in `--res-o2`.
- **Bottom arm:** a water inlet stub in `--res-water`.
- **Animation while it runs:** 4 small bubbles (r 3, white at 60 %) rise in the centre tank, looping every 1.2 sim s.

### 6.2 Info panel (machine row)

Second line: "Splitting 0.33 L/h → O₂ tanks 54 %, target 60 %" while running. "Idle: O₂ tanks at 62 % (target 60 %)" while off.

### 6.3 Command bar (selected electrolyser)

**A fill-target stepper:** a "−" icon button, the value "60 %", and a "+" icon button.
- 10 % steps, from 0 % to 100 %.
- It writes `ship.electroTarget` and makes an undo step.

### 6.4 Build menu

"Electrolyser → Recycling".

## 7. Log entries

| When | sev | cat | title | text |
|---|---|---|---|---|
| It starts after an idle period | info | system | Electrolyser running | The electrolyser is refilling the O₂ tanks from water. |
| It stops for the water reserve (once per stop) | warn | system | Electrolyser stopped | The electrolyser stopped: water is down to the 30 L reserve. |

## 8. Files

- `src/sim/machines.ts`, `src/sim/constants.ts`
- `src/sim/electrolysis.ts` (new) or a block in `world.ts`'s water step
- `src/sim/air.ts` (`elektrolyse` on the O₂ network)
- `src/sim/world.ts` (power demand uses `electroOn`)
- `src/sim/ship.ts` (`electroTarget`, save v17)
- `src/sim/defaultShip.ts`
- `src/view/sprites/elektrolyse.svg`, `src/view/renderer.ts`
- `src/main.ts`
- `tests/electrolysis.test.ts` (new)

## 9. Acceptance checks

1. **Unit:** O₂ tanks at 40 %, water 200 L. After 1 game day: tanks +600 units (capped at the target), water −20 L.
2. **Unit:** it stops at the target and restarts below target − 5 %.
3. **Unit:** at 30 L water it stops. The algae still run.
4. **Unit:** its active load counts only while `electroOn`.
5. **Harness:** example ship, 30 days, no events: 0 deaths. Water days left stays above 2 at all times. If not, tune and record.
6. **Manual:** vent a room and plate it again. The O₂ stock dips, the log shows "Electrolyser running", and the tanks climb back to 60 %.

## 10. Defaults chosen

- The electrolyser fills to 60 %, not 100 %, so it doesn't eat water the ship needs for drinking and the algae.
- It keeps the last 30 L of water for drinking.
- It joins the Recycling room type (the air hub), not a new room type.

## As built (phase 8, sim only)

Built (`src/sim/electrolysis.ts`, `electroTarget` in the ship, format 17): the electrolyser (`elektrolyse`, five squares, Recycling room) splits water into O2 and puts it into the O2 tanks of its own network, in proportion to their free space. It keeps the last 30 L for drinking. A fill target per electrolyser (`Ship.setElectroTarget`, saved) defaults to 60 %. The "want to run" state is kept apart from the running state, so that being shed does not switch its load on and off every step.

Deviations, decided on the example ship:
- **Power: base 0, active 6 MW** (the spec says 4 and 12 MW). The example ship makes 120 MW and uses about 113 MW without it. At 4 and 12 MW the electrolyser was shed in every run.
- **Priority 4** (the spec says 2). It is shed before everything else that matters.
- The load counts only while the tanks and water ask for O2 (`electroWant`); while the tanks are full it draws nothing.
- The example ship has one electrolyser in room Y, next to the O2 tanks and the pump.

Built later: the fill-target stepper in the machine row, the sprite, and the "Electrolyser" info row. The build menu lists "Electrolyser → Recycling" (checked in the browser). Nothing is left in this phase.
