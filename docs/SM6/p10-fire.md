# SM6 · Phase 10 · Fire, bulkheads and the emergency vent

Branch: `sm6-p10-fire`. Style and conventions: [00-style-guide.md](00-style-guide.md).

## 1. Goal and done-when

Fire is the event that uses every system:
- It eats O₂ and makes CO₂.
- It damages machines and burns crew.
- It spreads through open doors.
- It is fought by crew, by starving it of O₂, or by venting the room to space.

Two captain's commands from the vision come with it: **seal the bulkheads** (lock a room's doors) and **vent the room**.

**Done when:**
1. A fire started at a machine grows, spreads inside the room and through open doors, uses O₂, and damages the machine.
2. Crew fight it with extinguish jobs and put it out.
3. Sealing the room's doors stops the spread. The System Terminal stops O₂ injection into it, and the fire dies when O₂ falls below 12 kPa.
4. Venting the room with an emergency vent puts it out at once (the room goes to vacuum).

## 2. Parameters

| Name | Value | Unit | Where |
|---|---|---|---|
| `FIRE_MIN_O2` | 12 | kPa: below this, fire can't burn | `constants.ts` |
| `FIRE_IGNITE_I` | 0.3 | intensity a new fire starts with | `fire.ts` |
| `FIRE_GROWTH_PER_S` | 0.06 | intensity per sim s at standard O₂ (scaled linearly to 0 at `FIRE_MIN_O2`) | `fire.ts` |
| `FIRE_STARVE_PER_S` | 0.2 | intensity lost per sim s below `FIRE_MIN_O2` | `fire.ts` |
| `FIRE_SPREAD_PER_S` | 0.08 | chance per sim s, per neighbour, at intensity 1 | `fire.ts` |
| `FIRE_SPREAD_I` | 0.15 | intensity of a triangle the fire spreads into | `fire.ts` |
| `FIRE_O2_PER_S` | 3 | O₂ units per sim s per triangle at intensity 1, turned 1 : 1 into CO₂ | `fire.ts` |
| `FIRE_MACHINE_DMG_PER_S` | 0.02 | condition per sim s at intensity 1 | `fire.ts` |
| `FIRE_BURN_PER_S` | 0.06 | health per sim s at intensity 1, one outer part chosen each sim second | `fire.ts` |
| `FIRE_AVOID_I` | 0.3 | crew don't step onto triangles above this | `path.ts` |
| `EXTINGUISH_RADIUS` | 1.5 | squares around the firefighter | `fire.ts` |
| `EXTINGUISH_PER_S` | 0.3 | intensity per sim s at skill level 0 (× skill speed) | `fire.ts` |
| `EXTINGUISH_JOBS_PER_TRI` | 1 per 6 burning triangles, at most 3 per room | jobs | `fire.ts` |
| `defaultPriorities.extinguish` | 4 | | `jobs.ts` |
| `JOB_SKILL.extinguish` | repair | | `jobs.ts` |
| `CABLE_FIRE_CHANCE` | 0.15 | chance a cable-damage event starts a fire | `events.ts` |
| `FIRE_FAULT_MIN_O2` | 14 | kPa: a room needs at least this for an electrical fault fire | `events.ts` |
| `SCORCH_FADE_DAYS` | 3 | game days a scorch mark stays | `fire.ts` |

**New machine `notventil` (Emergency vent):**

| Field | Value |
|---|---|
| name | Emergency vent |
| roomType | none (like the suit locker) |
| radius | 0 |
| color | `#ff8a3d` |
| short | Vent |
| base / act | 0.2 / 0 MW |
| prio | 1 |
| defState | `aktiv` |
| wear | 0.005 per day |
| Placement rule | its square must have at least one triangle with an **outer** edge (it sits against the hull). `machineProblem` returns "Must stand against the outer hull." otherwise. |

## 3. Data and save format

**Simulation:**
- `fire: Record<triangle, number>`: intensity 0..1. Only burning triangles are kept.
- `scorch: Record<triangle, number>`: the sim time the mark was made.
- Both are **saved** with the roster, so a reload doesn't put fires out: `roster.fire`, `roster.scorch`.

**Ship:**
- `sealedRooms: Set<roomAnchor>`: rooms whose doors are locked by the captain.
  - Kept across room changes by the anchor. If the anchor triangle changes room, the seal is dropped.
- `ventOpen: Set<anchor>`: emergency vents set open.

**Save:** `SHIP_VERSION` 18 → 19.

**Jobs:** `JobKind` gets `'extinguish'`. `cell` is the burning room's anchor; the target triangle is chosen while working (§4.4).

## 4. Rules, step by step

### 4.1 Ignition

- **Director event `fire`** (phase 9 table, cost 3, weight 1, 0 before day 5):
  - **Eligible:** a machine that is Active, powered and not broken, in a room with O₂ ≥ `FIRE_FAULT_MIN_O2`.
  - **Pick by weight:** `load MW × (1.5 − condition)`. Busy, worn machines start most fires.
  - **Start:** the 4 triangles of the machine's anchor square get `FIRE_IGNITE_I`.
- **Cable event:** with chance `CABLE_FIRE_CHANCE`, the first cut cable's triangle gets `FIRE_IGNITE_I`, if its room has O₂ ≥ `FIRE_FAULT_MIN_O2`.
- **Debug:** "Fire event" at the pointer: the nearest floor triangle, ignoring the O₂ rule only when its room has O₂ ≥ `FIRE_MIN_O2`.

### 4.2 Burning (step 7 of the step order, `src/sim/fire.ts`)

For each burning triangle `k` with intensity `I`, in room `r` with O₂ level `o`:

1. **Vacuum or open to space and below `FIRE_MIN_O2`:** if `r` is in vacuum, `I = 0`.
2. **Growth:**
   - If `o ≥ FIRE_MIN_O2`: `I = min(1, I + FIRE_GROWTH_PER_S × (o − FIRE_MIN_O2) / (O2_STANDARD − FIRE_MIN_O2) × dt)`.
   - Otherwise: `I −= FIRE_STARVE_PER_S × dt`.
3. **Gas:** `use = min(FIRE_O2_PER_S × I × dt, room O₂)`. O₂ −= use, CO₂ += use.
4. **Spread:** for each neighbour `n` across edge `e`. It is skipped if `n` is not floor, `e` is a wall, or `e` is a door that is closed (by pressure or by seal, §4.5).
   - With chance `FIRE_SPREAD_PER_S × I × dt`: `fire[n] = max(fire[n], FIRE_SPREAD_I)`.
5. **Machines:** for each machine, take the highest `I` over its triangles. `condition −= FIRE_MACHINE_DMG_PER_S × Imax × dt`.
   - An **O₂ tank** at condition 0 releases all its gas into its room (it feeds the fire). Log it.
6. **Crew:** each crew member on a triangle with `I > 0` builds up `burnAcc += dt`.
   - Each time it passes 1 s: `injure` a random `OUTER_PARTS` part by `FIRE_BURN_PER_S × I`, cause `burn`.
7. **Out:** if `I ≤ 0`: delete `fire[k]` and set `scorch[k] = time`.
8. **Corpses** on burning triangles: unchanged (no cremation in SM6).
9. **Scorch:** marks older than `SCORCH_FADE_DAYS` are removed.

**The System Terminal** blocks O₂ injection into every room with fire. It extends phase 2's exposed rooms: the rule's set is exposed ∪ burning. The CO₂ intake keeps extracting.

### 4.3 Crew and fire

- **Path:** `canStep` refuses triangles with `I > FIRE_AVOID_I`, unless the crew member is already standing on one (they may step off it).
- **Flee:** in `decide`, before everything except vacuum: a crew member on a triangle with `I > 0`, or in a room with fire and **without** an extinguish job, walks to the nearest triangle in a room without fire.
- **Rescue** (phase 5): an unconscious crew member on or next to a burning triangle gets a rescue job.

### 4.4 Extinguishing

1. **Jobs** (step 3): for each room with fire, keep `min(3, ceil(burning / 6))` extinguish jobs. Remove them when the room has no fire.
2. **Working:**
   1. The firefighter walks to the nearest triangle with `I ≤ FIRE_AVOID_I` that is within `EXTINGUISH_RADIUS` of a burning triangle in that room.
   2. Each step there: every burning triangle within `EXTINGUISH_RADIUS` loses `EXTINGUISH_PER_S × skillSpeed(repair) × dt`.
   3. When none is left in reach, they move to the next one.
   4. Their skill grows as for other jobs (work seconds).
3. **In vacuum or bad air:** phase 5 and 6 rules apply, so the firefighter needs a suit if the room becomes unsafe.

### 4.5 Bulkheads: sealing a room

- **Command "Seal doors" / "Unseal doors"** in the room's info panel (§6.3).
- **A sealed room's doors are closed:**
  - no gas flows through them
  - fire doesn't spread through them
  - for crew they count as **pressure-closed** (phase 5 rules): unsuited crew may only pass to escape (from the room with fire or vacuum to the other side, with a gulp); suited crew and rescuers may pass.
- **Extinguish jobs** in a sealed room are still taken: firefighters enter through the sealed door, which counts as a door crossing.
  - Pure pressure gulps only happen with a pressure difference. Here the door opens briefly, which allows normal flow for that step. That is accepted and simple.

### 4.6 Emergency vent

- **Command "Vent room" / "Close vent"** on a selected emergency vent (command bar).
  - It works only while the vent is powered and not broken. Otherwise the button is disabled, with the reason.
- **Open:** the vent counts as **one open outer edge** of its room (phase 2 leak). The room drains to vacuum, the fire goes out, and living machines start to die (phase 3).
- **Crew inside:** the first click shows a confirmation in the command bar: "2 crew inside. Click again to vent." The second click within 3 sim s vents.
- **Close:** it stops counting as open. The room is then refilled by its vents, if a terminal allows it (no fire left, not exposed).

## 5. Edge cases

| Situation | Behaviour |
|---|---|
| A fire in a room with a breach | It burns while O₂ ≥ 12. The breach drains the room, which starves the fire quickly. |
| A fire spreads into a room with no O₂ outlet | The fire uses that room's gas. It starves when O₂ drops below 12. |
| An extinguish job, and the firefighter's room becomes vacuum (vented) | The fire goes out. The job ends. The firefighter flees (unless suited). |
| A sealed room whose anchor changes (a wall is built inside) | The seal is dropped, and a log entry is written: "Door seal lifted: the room changed." |
| A machine burns to condition 0 | Wrecked (phase 3): 3× repair work. Fire keeps burning on its triangles while there is O₂. |
| Fire on an airlock room | It burns like any room. The airlock cycle doesn't stop for it. |
| A burning triangle loses its floor (deconstruction) | Its fire entry is removed |

## 6. Interface

### 6.1 Map

- **Flames** on each burning triangle:
  - Base: a radial gradient fill from `--fire` at 70 % × I in the centre to transparent at the triangle's edge.
  - Over it: 2–3 flame tongues per triangle, teardrop paths 0.25–0.4 world units high, in `#ffd24d` and `--fire`. Each sways ±15° and its height changes ±20 %, on its own phase seeded by the triangle key, with a 0.6–1.0 sim s period. The tongue count follows I (1 below 0.3, 2 below 0.7, else 3).
  - Additive glow (`lighter`): a circle of radius 0.8 world units at 25 % × I.
  - With reduced motion, the tongues are still.
- **Scorch:** a dark fill `rgba(20,14,10,.45)` on the triangle, fading linearly to 0 over `SCORCH_FADE_DAYS`. It is part of the per-frame overlay, not the cached floor image.
- **Room icon** `fire` (danger).
- **Sealed room:** its doors are drawn with a 2 px `--danger` bar across them, and a small lock glyph at zoom ≥ 24.
- **Emergency vent** sprite (`notventil.svg`, 100 × 100):
  - A round hatch r 38 with 4 bolts and a red-and-yellow hazard ring.
  - When open, the hatch is drawn rotated 30° and a dark gap shows.
  - It is placed so its hatch faces the outer edge (it uses `facing`).

### 6.2 Air and Problems views

- **Air view:** burning triangles draw their flames on top of the O₂ colour.
- **Problems view:** burning rooms get a `--fire` outline 2 px.

### 6.3 Info panel (room selected)

- **Row "Fire":** "{n} triangle(s) burning, strongest {pct}" in `--fire`, or nothing.
- **Button "Seal doors"** (danger button style) / **"Unseal doors"**. Tooltip: "Close all doors of this room. Crew only pass to escape or in suits."

### 6.4 Command bar (emergency vent selected)

- Button **"Vent room"** (danger style) / **"Close vent"**, with the confirmation state from §4.6.
- The label shows the room's pressure: "Room: 21.0 kPa".

### 6.5 Build menu

"Emergency vent → (against the hull)". The placement preview is red when not against the hull, with the reason in the status line.

## 7. Log entries

| When | sev | cat | title | text |
|---|---|---|---|---|
| Fire starts (event) | danger | event | Fire | A fire broke out at the {machine} in the {room}. |
| Fire starts (cable) | danger | event | Fire | Sparks from a damaged cable started a fire in the {room}. |
| Fire spreads into a new room | danger | damage | Fire spreading | The fire spread into the {room}. |
| A room's fire is out | info | system | Fire out | The fire in the {room} is out. |
| Crew burned (first time per crew member per fire) | warn | crew | {name} burned | {name} was burned ({part}). |
| Doors sealed / unsealed | info | system | Doors sealed / Doors unsealed | The doors of the {room} are sealed. / …unsealed. |
| A room is vented | warn | system | Room vented | The {room} was vented to space. |
| An O₂ tank burst in the fire | danger | damage | Tank burst | An O₂ tank burst in the fire in the {room}. |

## 8. Files

- `src/sim/fire.ts` (new), `src/sim/constants.ts`
- `src/sim/air.ts` (terminal seals burning rooms, sealed doors closed, the vent as an open edge, fire gas use)
- `src/sim/path.ts` (fire avoidance, sealed doors as pressure-closed)
- `src/sim/crew.ts` (flee fire, burns, rescue trigger), `src/sim/jobs.ts` (`extinguish`)
- `src/sim/events.ts` (fire event, cable fire chance)
- `src/sim/machines.ts` (`notventil`, hull placement rule), `src/sim/ship.ts` (`sealedRooms`, `ventOpen`, save v19)
- `src/view/renderer.ts`, `src/view/sprites/notventil.svg`
- `src/main.ts` (room buttons, vent command)
- `tests/fire.test.ts` (new)

## 9. Acceptance checks

1. **Unit:** a fire in a room at 21 kPa grows to 1 in about 17 s. In an 80-triangle room with 10 burning triangles, O₂ drops from 21 to below 12 in about 25–30 s without vents. The fire then dies within 5 s.
2. **Unit:** fire doesn't spread through a wall or a sealed door. It does spread through an open door (with a fixed seed).
3. **Unit:** the terminal doesn't inject O₂ into a burning room.
4. **Unit:** venting with an emergency vent puts the fire out (vacuum) within 5 s.
5. **Unit:** an extinguish job at level 0 puts out a 6-triangle fire (I = 1) in under 10 s once in position.
6. **Unit:** a crew member standing in fire is burned once per sim second. They flee off the triangle in the next decision.
7. **Unit:** an O₂ tank at condition 0 in a fire releases its gas into the room.
8. **Harness:** Normal, seeds 1–10, with fire on: record the deaths. Calm: still 0 deaths in at least 9 of 10.
9. **Manual:** start a fire in the Laboratory (debug). Watch it grow, see the alert, seal the doors, and see the extinguish jobs. Then try venting instead with an emergency vent on the outer wall.

## 10. Defaults chosen

- Fire is per triangle, not per room, so it visibly spreads and can be fought in parts.
- Sealing doors is a room command, not a per-door command. It fits the vision's "seal the bulkheads".
- The emergency vent is a machine you build, not a free action, so venting is a prepared choice.
- Burning tanks burst at condition 0, the dramatic case. It is rare, because tanks are rarely in fire rooms.

## 11. As built

- Sim: `src/sim/fire.ts` (growth, starvation, spread through open edges only, O2 use, machine damage, tank burst, crew burns, scorch fade). Wired into `stepSim` before the vacuum/culture step.
- Crew: firefighters take extinguish jobs and walk to a cell in reach (they do not need a path to the burning anchor). Crew flee fire above `FIRE_AVOID_I`.
- Events: fire from day 5; cable cut may ignite the first cut triangle if room O2 ≥ 14. Debug "fire" starts on a machine, not at the pointer (deviation from §4.1).
- Interface: room "Fire" row, Seal/Unseal doors button, emergency vent command in the command bar (two clicks with crew inside), flames and scorch on the map, red bars on sealed doors, fire icon "F".
- Tests: `tests/fire.test.ts` (8 tests covering §9 checks 1, 2, 4, 5, 6, 7 and the vent placement rule).
- Save: version 19. Older save-version tests updated to 19.
- Balance run (20 seeds per difficulty, events on, which include fire): see [balance-log.md](balance-log.md).
- Browser check (dev server): a fire on the hall was drawn as flames over the floor; the scorch marks on burned floor show as a faint dark tint that fades over 3 game days. The sealed-door bars were drawn under the doors (a drawing-order bug, found and fixed in phase 12): they now sit over the door lines.
