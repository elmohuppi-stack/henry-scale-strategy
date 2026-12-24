# SM6 · Phase 5 · Vacuum and the crew: exposure, fleeing, rescue

Branch: `sm6-p5-vacuum-suits` (**shared with phase 6**: both land together). Style and conventions: [00-style-guide.md](00-style-guide.md).

**Why they share a branch:** this phase makes vacuum rooms off-limits to unprotected crew. Without phase 6's suits, nobody could repair a breach any more. So the game is only playable again once both are in.

## 1. Goal and done-when

Vacuum is deadly, fast and understandable. Crew flee it, never walk into it unprotected, and carry unconscious crew mates out.

**Done when:**
1. A breach that vents the room someone is in: every crew member inside heads for the nearest safe room at once.
   - One 10 squares from the door survives with injuries.
   - One 30 squares away collapses, and a crew mate in a suit carries them out (phase 6).
2. No unsuited crew member ever steps into a vacuum or thin room.
3. A corpse in a vacuum room stops decaying.

## 2. Parameters

| Name | Value | Unit | Where |
|---|---|---|---|
| `VACUUM_KPA` | 2 (phase 2) | kPa | `constants.ts` |
| `LOW_PRESSURE_KPA` | 8 (phase 2) | kPa: below this a room is **unsafe** | `constants.ts` |
| `DECOMP_PER_S` | 0.125 | decompression per sim s at full severity | `crew.ts` |
| `DECOMP_RECOVER_PER_S` | 0.02 | decompression lost per sim s in safe air | `crew.ts` |
| `DECOMP_CONSCIOUSNESS` | 1.8 | consciousness × max(0, 1 − 1.8 × decompression), so they pass out at about 0.5 | `crew.ts` |
| `DECOMP_INJURY_PER_S` | lungs 0.04, eyes 0.02, torso 0.01 | health per sim s at full severity, cause `vacuum` | `crew.ts` |
| `SUFFOCATION_PER_S` | 0.08 | suffocation per sim s at `bad = 1` and breathing 1 (replaces the per-day rate) | `crew.ts` |
| `SUFFOCATION_RECOVER_PER_S` | 0.1 | per sim s in good air | `crew.ts` |
| `DOOR_GULP_TRI` | 6 | triangles' worth of gas moved through a door when someone passes a pressure-closed door | `constants.ts` |
| `RESCUE_CARRY_SPEED` | 0.6 | × walking speed while carrying a person | `crew.ts` |
| `WORK_S.rescue` | 1 | sim s, to pick up and to put down | `jobs.ts` |
| `defaultPriorities.rescue` | 4 | | `jobs.ts` |
| `JOB_SKILL.rescue` | doctoring | | `jobs.ts` |

### Timing at 1×

Walking is 6 triangle hops per sim s, about 3 squares per s.

| Distance to a safe door | Time | Decompression on arrival | Outcome |
|---|---|---|---|
| 10 squares | about 3.3 s | about 0.42 | conscious, lungs about 0.87 |
| 16 squares | about 5.3 s | about 0.66 | they pass out at about 4 s (≈ 12 squares) and need rescue |

An unconscious crew member left in vacuum dies at 1.0, about 8 s after collapsing.

**Severity** of a room for exposure: `sev = clamp((LOW_PRESSURE_KPA − p) / (LOW_PRESSURE_KPA − VACUUM_KPA), 0, 1)`, where `p` is the room's total level (O₂ + CO₂).

## 3. Data and save format

**Conditions:**
- `ConditionId` gets `'decompression'`.
- `CONDITION_NAMES.decompression` = "decompression".
- It is saved like the other conditions. No version bump of its own (phase 6 bumps).

**Jobs:**
- `JobKind` gets `'rescue'`. Fields used:
  - `crewId`: the victim
  - `cell`: the victim's current triangle (updated each step while unassigned)
  - `to`: chosen at pickup
- **Carried** gets the case `{ kind: 'crew'; id: number }`.

**Walkable** (`path.ts`) gets new fields:

```ts
roomOf: (cell: string) => string | undefined;   // room anchor of a triangle
unsafe: Set<string>;                             // room anchors that are exposed or below LOW_PRESSURE_KPA
suited: boolean;                                 // phase 6
pressureDoors: Set<string>;                      // door edges closed by pressure (today's closedDoors)
```

`closedDoors` becomes `pressureDoors`. Doors are only ever closed by pressure today, so the meaning stays.

**Simulation:** `sim.gulps: { edge: string; from: string; to: string }[]`, filled during the crew step and applied in the air step (§4.4).

## 4. Rules, step by step

### 4.1 Safe and unsafe rooms (computed once per step, before the crew step)

A room is **unsafe** if it is exposed (phase 2) **or** its total level is below `LOW_PRESSURE_KPA`.

### 4.2 Conditions (in `needsAndConditions`)

1. **Decompression:**
   - `p` = the total level of the crew member's room. `sev` from §2.
   - **If `sev > 0`** and the crew member isn't protected by a working suit (phase 6):
     - `decompression += DECOMP_PER_S × sev × dt`
     - Injure the lungs (each), eyes (each) and torso by `DECOMP_INJURY_PER_S × sev × dt`, cause `vacuum`.
   - **Otherwise:** `decompression −= DECOMP_RECOVER_PER_S × dt`.
2. **Suffocation** becomes acute (per second instead of per day):
   - **If `sev > 0`:** suffocation doesn't rise. Decompression covers vacuum, and both at once would kill twice as fast.
   - **Else if bad (as today):** `suffocation += SUFFOCATION_PER_S × bad × (2 − breathingNow) × gene × dt`.
   - **Else:** `suffocation −= SUFFOCATION_RECOVER_PER_S × dt`.
   - ⚠ This changes today's balance: suffocation in thin air now takes at least 12.5 s instead of about 2.5 s. Note it in `Crew mechanics.md`.
3. **Death:** `decompression ≥ 1` joins the fatal list.
4. **Consciousness:** add the factor `max(0, 1 − DECOMP_CONSCIOUSNESS × decompression)`.

### 4.3 Pathfinding (`canStep`)

For a step from triangle `a` (room `ra`) to triangle `b` (room `rb`), across edge `e`, the existing checks (floor, wall, machine) stay. Then:

1. **If `e` is a pressure-closed door:**
   - **Suited:** allowed (with a gulp, §4.4).
   - **Unsuited:** allowed only if `ra` is unsafe and `rb` is safe (escaping). This makes a gulp too.
   - **Otherwise:** not allowed.
2. **If `rb ≠ ra` and `rb` is unsafe:** allowed only if suited.
3. **Otherwise:** allowed.

So unsuited crew can move **inside** an unsafe room (to get out of it), but never **into** one.

**Path cache:** paths are recomputed when the set of unsafe rooms changes (the set's contents as a sorted string, compared each step).

### 4.4 Gulps

- When a crew member's step crosses a pressure-closed door (§4.3.1), push `{ edge, from: higher-pressure room, to: lower }` to `sim.gulps`.
- **In the air step,** after the doors: for each gulp, move `level × DOOR_GULP_TRI` of each gas from `from` to `to`. Never more than `from` holds.
- The lower room is unsafe, and usually exposed, so the gas then leaks to space.
- Several crew passing the same door in the same step each make their own gulp.

### 4.5 Decisions (`decide`): the new order

1. **Flee:** if the crew member's room is unsafe and they're not suited with suit air:
   - Find the nearest triangle in a **safe** room (`findNearest` with the escape rules) and walk there with `goal: 'air'`.
   - If there's no path, `cooldown = 0.5` s: they retry quickly, since doors and pressure change fast.
2. **Bad air** (today's rule, for safe-but-bad rooms): unchanged.
3. Water, food, rest, then the sickbay for fever or injuries (phase 4), then jobs.

**Jobs:** `pickJob` and `pickOrder` skip anything whose target triangle is in an unsafe room, **unless** the crew member is suited or can get a suit (phase 6, §4.2).

### 4.6 Rescue

1. **Adding rescue jobs** (step 3 of the step order). For each **unconscious** crew member without a rescue job:
   - **Danger:** their room is unsafe, or has bad air, or (phase 10) their triangle burns. → Add a rescue job with `to` decided at pickup.
   - **Otherwise, if `injured(body)`** (phase 4) and a working med bed is free → add a rescue job to the med bed.
   - **Otherwise** no job: they wake up where they are.
2. **The rescuer** (who must be able to reach the victim's triangle):
   - **Stage 0:** walk to the victim, work 1 s, pick up.
     - The victim gets `carriedBy = rescuer id` and no longer moves on their own.
     - Choose `to`:
       - if the victim is injured or has decompression > 0, the nearest free working med bed triangle (unless it's in an unsafe room)
       - else the nearest triangle of a **safe** room with good air, at least 3 squares from any unsafe room.
   - **Walk** at `RESCUE_CARRY_SPEED`. The victim's `cell` follows the rescuer every step.
   - **Stage 1:** at `to`, work 1 s, put down. The victim's `cell` = `to`, and `carriedBy` is cleared.
3. **The victim on a med bed** heals at `MEDBED_HEAL_FACTOR` while unconscious (extends phase 4 rule 1: a working med bed counts for `treat` **or** unconscious).
4. **Failures:**
   - The victim dies before pickup: the job is removed.
   - The rescuer becomes unconscious or dies while carrying: the victim is put down where the rescuer is (like `dropCarried`), and the job returns to stage 0.
   - The victim wakes up while carried: they are put down at once, and the job ends.

### 4.7 Corpses in vacuum

While a corpse's room is in vacuum (`< VACUUM_KPA`):
- `corpse.age` does not increase, so its decay pauses.
- It releases no contamination.

## 5. Edge cases

| Situation | Behaviour |
|---|---|
| The whole ship is unsafe | Unsuited crew have no safe target. They stay put and retry every 0.5 s. |
| A crew member is asleep when their room vents | Decompression rises. The state becomes awake at once (the shock wakes them), then they flee. |
| A rescuer's path passes a pressure-closed door into a safe room | Allowed by the escape rule if the rescuer is coming from the unsafe side, with a gulp. A suited rescuer may pass both ways. |
| Two rescuers target the same victim | Only one holds the job (normal job assignment) |
| A rescue target becomes unsafe while carrying | The rescuer re-chooses `to` (same rules) once, at the next step |
| A crew member on a med bed in a room that vents | They wake (as above), flee, and treatment stops |
| A victim in a room nobody can reach | The job stays open, waiting (issue note "Rescue waits: {name} cannot be reached.") |

## 6. Interface

### 6.1 Map

- **Crew with decompression > 0:** a pulsing ring around the figure, 2 px, `--vacuum`, between 50 % and 100 % opacity every 0.8 sim s.
- **Carried crew:** drawn as a smaller figure (70 %) on top of the rescuer, lying (rotated 90°), with a 1 px `--danger` outline.
- **Rescue jobs:** a badge `alert` (12 px, `--danger`) on the victim while the job waits for someone.

### 6.2 Crew panel

- **Needs tab, "Now" table:**
  - "Doing": "fleeing the vacuum", "carrying {name} to safety", "carrying {name} to the sickbay", "being carried".
- **Conditions table:** decompression shows like the other conditions.

### 6.3 Jobs tab

`rescue` appears in the priority grid (default 4) and in the open-jobs table with the victim's name as the place.

## 7. Log entries

| When | sev | cat | title | text |
|---|---|---|---|---|
| A crew member is caught in a room that becomes unsafe (first step) | danger | crew | {name} in vacuum | {name} is caught in the vacuum in the {room}. |
| Decompression injury reaches 0.2 on a part (once per part) | warn | crew | {name} hurt | {name}'s {part} was hurt by the vacuum. |
| Rescue picked up | info | crew | Rescue | {rescuer} is carrying {name} to {destination}. |
| Rescue finished | info | crew | Rescued | {rescuer} brought {name} to {destination}. |
| A gulp at a door | info | system | Air lost | Air escaped from the {room} when {name} crossed into the {other room}. |

- **Destination text:** "the sickbay", or "the {room}".
- The gulp entry merges by text, so repeated crossings show as ×N.

## 8. Files

- `src/sim/constants.ts`, `src/sim/crew.ts` (decompression, acute suffocation, flee, rescue)
- `src/sim/path.ts` (Walkable, `canStep`, escape rule)
- `src/sim/jobs.ts` (rescue kind, `Carried` crew)
- `src/sim/air.ts` (gulps, unsafe set), `src/sim/world.ts` (order: unsafe set before crew, gulps after)
- `src/sim/contam.ts` (no release in vacuum)
- `src/main.ts`, `src/view/renderer.ts` (texts, ring, carried figure, badge)
- `tests/vacuum.test.ts` (new), `tests/path.test.ts` (extended)

## 9. Acceptance checks

1. **Unit:** decompression in a vacuum room after 4 s = 0.5. Consciousness < 0.1 → unconscious.
2. **Unit:** a crew member 10 squares from a safe door survives a sudden vent: decompression < 0.5 on arrival, lungs damaged by about 0.13.
3. **Unit:** `canStep` from a safe room into an unsafe room → false (unsuited) and true (suited).
4. **Unit:** `canStep` across a pressure-closed door from unsafe to safe → true (unsuited, escaping), and it makes a gulp.
5. **Unit:** a gulp moves 6 triangles' worth of gas from the safe room to the unsafe one.
6. **Unit:** an unconscious crew member in a vacuum room gets a rescue job. A (suited) rescuer carries them to the nearest safe room.
7. **Unit:** a corpse's age doesn't change in a vacuum room.
8. **Harness:** with no events: 0 deaths. Suffocation's new rate doesn't change the result.
9. **Manual** (with phase 6): debug breach in a crowded room. Crew run for the doors, the log shows who is caught, and a suited crew member rescues the one who collapses.

## 10. Defaults chosen

- Unsuited crew may always **escape** through a pressure-closed door, at the cost of a gulp. Trapping them behind their own bulkheads would feel unfair.
- Suffocation becomes per-second, so vacuum and bad air are tuned in the same (real-time) way.
- Rescue goes to the sickbay when the victim is hurt, otherwise to the nearest safe room.

## As built (phases 5 and 6, sim only)

Built in the simulation: decompression in vacuum and low pressure, suffocation in bad air, the path rules in `canStep` (unsuited crew may not enter unsafe air; a pressure-closed door is passed by suited crew both ways and by anyone escaping from unsafe air), fleeing from unsafe air, door gulps applied to the air, and rescue jobs.

Rescue: an unconscious person in unsafe or bad air, or injured with a med bed on the ship, gets a rescue job. The rescuer walks to them (1 s pick-up), carries them at `RESCUE_CARRY_SPEED` (0.6), and puts them down (1 s) at a med bed (if hurt or decompressed) or a breathable square outside unsafe air. The carried person moves with the rescuer; if the rescuer falls unconscious the person is put down and the job goes back to the first stage.

Balance as built (`constants.ts`): `DECOMP_PER_S` 0.125 and `SUFFOCATION_PER_S` 0.08 per sim second. A full decompression is fatal in 8 sim s (about 3 game hours; a game hour is 2.5 sim s). A full suffocation is fatal in 12.5 sim s (about 5 game hours). The design text says "about one game hour". The as-built rate is slower; see [balance-log.md](balance-log.md).

Built later: the drop rule (`clearOfUnsafe`, 3 squares), the rescue log entries ("Rescue", "Rescued"), the rescue badge and the decompression ring. The suit panel is in phase 6.

Idle crew: after a failed job or order search, a crew member waits `SEARCH_RETRY_S` (3 sim s) before searching again. Needs and sleep are still checked every step.
