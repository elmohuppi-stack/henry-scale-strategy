# SM6 · Phase 3 · Machine condition, maintenance, repair and culture

Branch: `sm6-p3-condition`. Style and conventions: [00-style-guide.md](00-style-guide.md).

## 1. Goal and done-when

Machines wear out, break, and are repaired by the crew. Algae tanks and hydroponic beds also have a living **culture** that can die and must be reseeded. Every later event (clogged filter, algae die-off, fire, meteorites) acts through these two values.

**Done when:**
1. In a 30-day harness run, the recycler and the other machines get maintained by the crew, and nothing breaks for good.
2. A machine set to condition 0.1 (debug) stops, gets a repair job, and runs again after the repair.
3. An algae tank with no water for one game day loses its culture. After a reseed it regrows to full over one game day.

## 2. Parameters

| Name | Value | Unit | Where |
|---|---|---|---|
| `MAINTAIN_AT` | 0.7 | condition | a maintenance job is queued below this |
| `DEGRADE_AT` | 0.5 | condition | output starts to fall below this |
| `BROKEN_AT` | 0.2 | condition | the machine stops at or below this |
| `IDLE_WEAR_SHARE` | 0.25 | share | wear while in state Ready (Bereit) and powered |
| `WORK_S.maintain` | 4 | sim s at level 0 | `jobs.ts` |
| `WORK_S.fix` | 6 | sim s at level 0, broken (condition > 0) | `jobs.ts` |
| `WRECKED_WORK_FACTOR` | 3 | × | fix work when condition is 0 |
| `WORK_S.reseed` | 4 | sim s at level 0 | `jobs.ts` |
| `RESEED_BIOMASS` | 5 | biomass units, used when a reseed finishes | `constants.ts` |
| `CULTURE_START` | 0.1 | culture after a reseed | |
| `CULTURE_REGROW_PER_DAY` | 0.9 | culture per game day (from 0.1 to 1 in one day) | |
| `CULTURE_STARVE_DAYS` | 1 | game days without water, CO₂ (algae) or power before the culture dies | |
| `CULTURE_DIE_PER_DAY` | 1 | culture per game day once starving | |
| `CULTURE_VACUUM_PER_S` | 0.2 | culture per sim s in a vacuum room (dead in 5 s) | |

### Wear per machine type (condition lost per game day, while Active and powered)

| Machine | Wear / day | | Machine | Wear / day |
|---|---|---|---|---|
| `reaktor` Reactor core | 0.02 | | `algentank` Algae tank | 0.02 |
| `kuehler` Cooling loop | 0.03 | | `hydro` Hydroponic bed | 0.02 |
| `batterie` Battery | 0.01 | | `schmelzer` Ice melter | 0.03 |
| `triebwerk` Engine | 0.02 | | `aufbereiter` Recycler | 0.05 (the filter) |
| `konsole` Command console | 0.01 | | `o2auslass`, `o2ansaug`, `co2einlass`, `co2ansaug` vents | 0.01 |
| `sensor` Sensor computer | 0.01 | | `o2tank`, `co2tank` | 0.005 |
| `koje` Bunk | 0.005 | | `luftpumpe` Air pump | 0.03 |
| `med` Med bed | 0.01 | | `terminal` System Terminal | 0.01 |
| `labor` Research station | 0.01 | | `sarkophag` Sarcophagus | 0.01 |
| `geschuetz` Gun turret | 0.01 | | `schleuse` Pressure pump | 0.02 |

Machines added by later phases list their own wear in their specs.

These go in `MACHINES` as a new field `wear: number` (per game day).

## 3. Data and save format

**Ship:**
- `readonly condition = new Map<string, number>()`: anchor → 0..1. Missing means 1.
- `readonly culture = new Map<string, number>()`: anchor → 0..1, only for `algentank` and `hydro`. Missing means 1.
- Both are kept by `placeMachine` (default 1), cleared by `removeMachineAt`, and moved by relocation (see §4.5).
- **Save:**
  - `condition: [anchor, value][]` and `culture: [anchor, value][]`, only entries below 1, values rounded to 3 decimals.
  - `SHIP_VERSION` 12 → 13. Older saves load with everything at 1.

**Simulation state** (not saved; resets to 0 on load, which is harmless):
- `starve: Record<anchor, number>`: sim seconds a living machine has gone without water, CO₂ or power.

**Jobs:**
- `JobKind` gets `'maintain' | 'fix' | 'reseed'`. The job's `cell` is the machine anchor (as build jobs use).
- `JOB_NAMES`: Maintain, Repair machine, Reseed.
- `JOB_SKILL`: maintain → repair, fix → repair, reseed → bioCulturing.
- `defaultPriorities`: maintain 2, fix 3, reseed 3.

**Carried** (relocation) gets `condition: number` and `culture?: number`.

## 4. Rules, step by step

### 4.1 Output factor

`outputFactor(c) = c ≥ DEGRADE_AT ? 1 : c ≤ BROKEN_AT ? 0 : (c − BROKEN_AT) / (DEGRADE_AT − BROKEN_AT)`

**Where it is applied:**

| Machine | Effect |
|---|---|
| Reactor | supply × factor (in the power step) |
| Cooling loop | if factor = 0, the reactor gets no cooling (delivers nothing) |
| Battery | factor = 0: neither charges nor discharges |
| Ice melter | melt rate × factor |
| Recycler | `RECYCLE_CAP_PER_DAY` × factor |
| Algae tank | rate × factor × culture |
| Hydroponic bed | food rate × factor × culture |
| **On/off machines** (vents, tanks, air pump, terminal, consoles, sensor, bunk, med bed, sarcophagus, pressure pump, turret, research station, engine) | work while factor > 0, i.e. condition > `BROKEN_AT`. Otherwise they count as not working. A broken tank keeps its gas but takes no part in moving it. |

- A **broken** machine (condition ≤ `BROKEN_AT`) also **draws no power**. It is left out of the power demand, so a breakdown doesn't hide a brownout.
- **System Terminal** "working" = powered, active, pipe-connected **and** condition > `BROKEN_AT` (oxygen plan decision 8).

### 4.2 Wear (step 10 of the step order)

For each machine:
- If it is **Active and powered**: `condition −= wear × dt / DAY_SECONDS`.
- If it is **Ready and powered**: × `IDLE_WEAR_SHARE`.
- If it is **Off or unpowered**: no wear.
- The value never goes below 0.

### 4.3 Jobs, added each step (step 3 of the step order)

For each machine, in this order:
1. **condition ≤ `BROKEN_AT`, and no `fix` job for it:** add a `fix` job. Remove an **unassigned** `maintain` job for the same machine.
2. **`BROKEN_AT` < condition < `MAINTAIN_AT`, and no `maintain` or `fix` job:** add a `maintain` job.
3. **Living machine with culture = 0, and no `reseed` job:** add a `reseed` job.

**Finishing:**
- **`maintain`:** condition = 1.
- **`fix`:** condition = 1.
  - Work is `WORK_S.fix`, or × `WRECKED_WORK_FACTOR` when the condition was exactly 0 when the job was taken. That is stored on the job as `work`.
- **`reseed`:**
  - If `sim.biomass ≥ RESEED_BIOMASS`: take it, set culture = `CULTURE_START`.
  - Otherwise the job waits: `job.done = WORK_S.reseed`, the note "Reseed waits: not enough biomass (needs 5).", and it tries again each second.
- **Manual maintenance** (command bar, §6.2): adds a `maintain` job with priority override 4 when condition < 1. An unassigned job of that kind is replaced.

### 4.4 Culture (in the water step, step 5)

For each `algentank` and `hydro`:
1. **Starving** means:
   - not powered (no light), **or**
   - `sim.water ≤ 0`, **or**
   - for algae, the room's CO₂ < `ALGAE_CO2_LOW`.
2. **If starving:** `starve += dt`. Otherwise `starve = 0`.
3. **If `starve > CULTURE_STARVE_DAYS × DAY_SECONDS`:** `culture −= CULTURE_DIE_PER_DAY × dt / DAY_SECONDS`.
4. **If the room is in vacuum** (phase 2): `culture −= CULTURE_VACUUM_PER_S × dt`, starving or not.
5. **Otherwise, if not starving and 0 < culture < 1:** `culture += CULTURE_REGROW_PER_DAY × dt / DAY_SECONDS`, up to 1.
6. Culture never goes below 0. **At 0 the machine produces nothing.**

### 4.5 Relocation and deconstruction

- When a relocation picks a machine up, its condition (and culture) go into `Carried`. When it is placed again, they are written back.
- Deconstruction loses them, and a rebuilt machine starts at 1.
- **Culture while carried:** it doesn't change (the carry is short).

### 4.6 Debug tools (behind the debug toggle)

- **Machine condition:** a number field in the command bar when debug is on. It sets the selected machine's condition (0–1).
- **Kill culture:** a button in the command bar for living machines.

## 5. Edge cases

| Situation | Behaviour |
|---|---|
| A broken reactor | Supply 0. Batteries take over. A danger log entry. |
| A `fix` job's machine is relocated or removed before the crew arrives | The job is removed (as relocation jobs handle a missing machine: "the machine is no longer there") |
| Maintenance on a machine that broke while the crew walked to it | The `maintain` job is replaced by a `fix` job only if nobody holds it. If someone does, the `maintain` work finishes and sets condition 1 (it counts as the repair). |
| A reseed with the tank Off | Allowed. The culture regrows only once it runs. |
| A living machine is Off | It counts as starving (no light) and dies after 1 day. The tooltip on its state switch says so. |
| A crew member is unconscious while holding a job | Existing rules: the job is released |
| Condition and undo | `condition` is ship data, so undo restores it (like any ship change). Wear between snapshots is lost on undo, which is acceptable. |

## 6. Interface

### 6.1 Info panel, room section, machine rows

Each machine row gets a second line:
- A condition bar 80 px wide (progress bar style).
  - Fill `--ok` when ≥ `MAINTAIN_AT`, `--warn` when ≥ `BROKEN_AT`, `--danger` below.
  - The value `72 %` on the right.
- For living machines, a culture bar under it in `--res-food`, labelled "Culture".
- A broken machine's state cell shows "Broken" in `--danger` instead of its state.

### 6.2 Command bar (selected machine)

- New button **"Maintain"** (icon `maintain` + text). It is disabled when condition is 1 or a job already exists. Tooltip: "Queue maintenance now (condition 72 %)."
- For living machines with culture 0: button **"Reseed"**, which queues a reseed at priority 4. Tooltip: "Uses 5 biomass."
- Debug controls (§4.6) at the right end, separated by a `.sep`.

### 6.3 Map

- **Badge** `maintain` (style guide §8, `--dim`) on machines with a maintenance job.
- **Badge** `broken` (`--danger`) on broken machines.
- **Broken look:** the sprite is drawn at 70 % brightness and 40 % saturation (made once per sprite, like the ghost variant).
  - While the machine is still powered: two short yellow lines (sparks, 3 px long in screen space) flicker at a random point inside the box, every 0.4 sim s.
- **Dead culture:** the algae tank's green parts are drawn brown-grey. Use a separate `dead` sprite variant: hue rotated to 30°, saturation 30 %.
- **Problems view:** each machine's colour is the worse of its issue colour and its condition colour (same thresholds as §6.1).
- **Room icon** `broken` (warn) when a machine in the room is broken.

### 6.4 Jobs tab and priority grid

The three new kinds appear in the priority grid and in the open-jobs table, with the machine's name as the place ("Recycler" instead of a triangle key).

## 7. Log entries

| When | sev | cat | title | text |
|---|---|---|---|---|
| Condition falls below `MAINTAIN_AT` | info | system | Maintenance due | {machine} needs maintenance ({pct}). |
| Machine breaks (crosses `BROKEN_AT`) | warn (danger for reactor, cooling loop, air pump, terminal) | damage | {machine} broke down | {machine} broke down and stopped. It needs a repair. |
| Maintenance done | info | job | Maintained | {name} maintained the {machine}. |
| Repair done | info | job | Repaired | {name} repaired the {machine}. |
| Culture dies (reaches 0) | danger | damage | Culture lost | The culture in the {machine} died: {reason}. It must be reseeded. |
| Reseed done | info | job | Reseeded | {name} reseeded the {machine}. |

**Reasons:** "no water", "no CO₂", "no power for a day", "vacuum", or (phase 9) "die-off".

## 8. Files

- `src/sim/machines.ts` (`wear`), `src/sim/constants.ts`
- `src/sim/ship.ts` (`condition`, `culture`, save v13)
- `src/sim/condition.ts` (new: `outputFactor`, wear step, job adding, culture step)
- `src/sim/world.ts` (factors in power and water, broken machines out of demand)
- `src/sim/air.ts` (terminal, tanks, vents and pump respect broken)
- `src/sim/jobs.ts` (new kinds, finishing, `Carried` fields)
- `src/main.ts` (info rows, command bar, debug controls)
- `src/view/renderer.ts`, `src/view/spriteCache.ts` (broken and dead variants, badges, sparks)
- `tests/condition.test.ts` (new)

## 9. Acceptance checks

1. **Unit:** `outputFactor(1) = 1`, `(0.5) = 1`, `(0.35) = 0.5`, `(0.2) = 0`, `(0) = 0`.
2. **Unit:** a recycler running for 6 game days goes from 1 to 0.7, and a `maintain` job appears.
3. **Unit:** at condition 0.1 the recycler processes nothing and draws no power. After `fix`, it runs.
4. **Unit:** an algae tank with water 0 keeps its culture for 1 game day, then loses it over the next day. A reseed with 5 biomass sets it to 0.1, and after 1 game day it is 1.
5. **Unit:** an algae tank in a vacuum room loses its culture in 5 sim s.
6. **Unit:** relocating a machine at condition 0.6 places it at 0.6.
7. **Harness:** `runShip()` over 30 days: 0 deaths, no machine below `BROKEN_AT` at the end, and at least one `maintain` job done.
8. **Save:** v12 saves load with all conditions at 1. A saved condition of 0.4 loads as 0.4.
9. **Manual:** set the reactor to 0.1 with debug. The log shows "Reactor core broke down", batteries take over, a repair job appears, a crew member repairs it, and power returns.

## 10. Defaults chosen

- One shared condition value per machine (wear, events and fire all use it), not separate "wear" and "damage" values.
- Broken machines draw no power.
- Maintenance is automatic below 70 %, so a well-staffed ship mostly looks after itself. Events are what break things.
- Algae die after a day without light (power off), not at once.
