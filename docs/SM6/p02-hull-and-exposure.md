# SM6 · Phase 2 · Hull plating and vacuum rooms

Branch: `sm6-p2-hull`. Style and conventions: [00-style-guide.md](00-style-guide.md).

## 1. Goal and done-when

The hull becomes a real, built structure, and a room can be **open to space**. That is the foundation for vacuum, suits, airlocks and venting fires.

**Today:**
- Every edge between floor and no floor *is* hull (`Ship.edgeKind` → `'hull'`).
- A breach is a hull edge listed in `sim.breaches`.
- No room can be open to space except through a breach.

**After this phase:**
- **Hull plating** is a set of built edges.
- **A room is exposed** when one of its outer edges has no plating, or has a breach.
- An exposed room loses its gas within seconds and becomes a **vacuum room**.

**Done when:**
1. Building floor at the ship's edge still leaves the ship sealed, because the crew plates the new outer edges as part of the floor work.
2. Ordering "Remove hull plating" on an edge opens the room to space: it drains to vacuum in under 5 sim s and shows as vacuum.
3. Ordering "Plate hull" on that edge seals it again, and the vents refill the room from the tanks.
4. Old saves load fully plated.

## 2. Parameters

| Name | Value | Unit | Where |
|---|---|---|---|
| `BREACH_LOSS` | 20 (exists) | % of the room's gas per sim s, per breach | `constants.ts` |
| `OPEN_EDGE_LOSS` | 60 | % of the room's gas per sim s, per unplated edge | `constants.ts` |
| `MAX_LOSS` | 95 | % per sim s, cap for all holes together | `constants.ts` |
| `VACUUM_KPA` | 2 | kPa, total pressure (O₂ + CO₂) below which a room is "in vacuum" | `constants.ts` |
| `LOW_PRESSURE_KPA` | 8 | kPa, below which a room is "thin" (used from phase 5) | `constants.ts` |
| `HULL_WORK_S` | 1 | sim s at construction level 0, per edge plated as part of floor work | `orders.ts` |
| `ORDER_WORK_S.hull` | 2 | sim s, a separate "Plate hull" order | `orders.ts` |
| `ORDER_WORK_S.hull` (decon) | 2 | sim s, "Remove hull plating" | `orders.ts` |

## 3. Data and save format

**Ship:**
- `readonly hull = new Set<string>()`: plated edges. **Invariant:** every member is a floor / no-floor edge. Kept by `setFloor` (see §4.1).
- New method `isSealed(edge, breaches: string[]): boolean` = `hull.has(edge) && !breaches.includes(edge)`.
- New method `openEdges(): string[]` = hull edges by geometry (`hullEdges()`) that are **not** in `hull`.
- `edgeKind` is unchanged (`'hull'` still means "an outer edge"). A new `outerKind(edge): 'plated' | 'open'` gives the plating state.

**Orders:**
- `OrderWhat` gets `'hull'` (key: the edge). `ORDER_NAMES.hull` = "hull plating".
- Build = plate an open outer edge.
- Decon = remove the plating, leaving it open.

**Save:**
- `hull: string[]` (sorted).
- `SHIP_VERSION` 11 → 12.
- **Loading older versions:** `hull` = all current outer edges, so the ship is fully plated.
- Breaches are simulation state and aren't saved (unchanged).

**Simulation (`AirStep` result and `Report`):**
- `exposed: Map<roomAnchor, { breaches: number; open: number }>`
- `vacuum: Set<roomAnchor>`: rooms below `VACUUM_KPA` at the end of the step.
- `Report.exposedRooms`, `Report.vacuumRooms`: counts.

**Topology cache:** the open edges per room are cached by ship revision, like the networks (`buildTopology`). Breaches are added each step from `sim.breaches`.

## 4. Rules, step by step

### 4.1 Floor and plating

1. **Building a floor triangle** (a floor order finishes):
   1. The triangle is added to `floor`.
   2. For each of its 3 edges:
      - **If the neighbour is not floor:** the edge is a new outer edge. Add it to `hull`.
      - **If the neighbour is floor and the edge was in `hull`:** the edge became interior. Remove it from `hull`, and remove any breach on it from `sim.breaches`.
   3. The order's work is `ORDER_WORK_S.floor + HULL_WORK_S × (new outer edges)`. It is computed when the crew member **starts** the order, from the floor around the triangle at that moment.
2. **Removing a floor triangle** (a floor decon order finishes):
   1. Its edges that were in `hull` are removed from `hull`.
   2. For each neighbour that is floor: the shared edge becomes an outer edge of the neighbour. Add it to `hull`, so the neighbour stays sealed.
   3. Work: `ORDER_WORK_S.floor + HULL_WORK_S × (neighbour edges that become outer)`.
3. **The player's floor tools** don't change. They place floor orders as today. Plating is not a separate order in the normal case, and the player never sees hull orders when only painting floor.
4. **Direct floor changes** (example ship, import, tests) call `setFloor`. That applies steps 1.2 and 2.2 without work, so everything built in code is plated.

### 4.2 Plating and unplating on purpose

1. **New tool "Plate hull"** (edge tool, same shapes as walls: freeform line and the line shapes):
   - Places a **build hull** order on each chosen edge that is an outer edge and not plated.
   - Edges that are not outer edges are skipped silently.
2. **New tool "Remove hull plating"** (same shapes):
   - Places a **decon hull** order on each chosen plated outer edge.
   - If the edge's room has a total pressure above `VACUUM_KPA`, the status line shows *"Removing plating opens the {room} to space."* in `--warn`. The order is placed anyway (orders are plans, and can be cancelled).
3. **Where the crew stands:** on the floor triangle on the inside of the edge (the same rule as walls: `orderStand` uses the built side).
   - **Phase 2 interim:** the crew may stand in an exposed room. They suffocate there as today and flee when the air turns bad.
   - Phases 5 and 6 replace this with the vacuum and suit rules.
4. **Finishing:**
   - A build hull order adds the edge to `hull`.
   - A decon hull order removes it, and removes any breach on that edge.

### 4.3 Exposure and leaking (in `stepAir`)

This replaces today's "Breaches" block in `air.ts`:

1. **For each room, count its holes:**
   - `b` = breaches on its outer edges
   - `o` = its open (unplated) outer edges
2. **If `b + o > 0`:** the room is **exposed**. Its loss per sim second is
   - `loss = min(MAX_LOSS, 100 × (1 − (1 − BREACH_LOSS/100)^b × (1 − OPEN_EDGE_LOSS/100)^o))` %.
3. **Each step,** both gases in the room are multiplied by `(1 − loss/100)^dt`.
4. **After all gas moves** in the step (vents, doors, holes), any room whose total level (O₂ + CO₂) is below `VACUUM_KPA` is put in `vacuum`.
5. **The System Terminal** blocks injection into **every exposed room**, not only breached ones. `breachedRooms` is renamed `exposedRooms` and gets the open edges too.
6. **Doors:** unchanged. A door closes when the pressure difference is above `DOOR_CLOSE_KPA`, so doors next to a vacuum room close by themselves (bulkheads).

### 4.4 Breaches

- `breachRandom` (and, from phase 9, the micrometeorite event) only picks **plated** outer edges without a breach.
- Repairing a breach (existing repair job) removes it from `sim.breaches`. The plating stays.
- A breach on an edge that stops being an outer edge or loses its plating is removed.

## 5. Edge cases

| Situation | Behaviour |
|---|---|
| Two neighbouring floor orders finish one after the other | The first plates the shared edge (it is outer at that moment). The second removes it (it became interior). This costs 1 extra sim s of work and is accepted. |
| A floor order on an island not touching the ship | Allowed, as today. Fully plated by its own order. |
| A room is exposed only through an open door to an exposed room | Not exposed itself. Its gas flows out through the door until the door closes on the pressure difference. |
| Hull deconstructed under a machine's footprint edge | Allowed. The machine stays. (From phase 3 on, living machines suffer in vacuum.) |
| Removing plating on the last edge of a one-triangle room | Allowed |
| Undo | `hull` is part of the ship snapshot, so undo restores it. Breaches are simulation state and stay. |
| A room splits in two (a wall is built) | Each part keeps the holes on its own edges. Gas is split by size (existing `syncGas`). |
| Paused game | Holes still show; leaking happens only while running (as all gas flow) |

## 6. Interface

### 6.1 Tools

The tools list (`TOOLS` in `main.ts`) gets two entries after "Remove door":

| id | Name | Swatch colour | Hint (status line) |
|---|---|---|---|
| `hull` | Plate hull | `#a8b1ba` | "Plate open edges of the outer hull. The crew does the work." |
| `hull-remove` | Remove hull plating | `--danger` | "Open edges of the outer hull to space. The room behind them loses its air." |

- Both use the wall shapes (`WALL_TOOLS`).
- Keybinding actions `tool.hull` and `tool.hull-remove`, with no default key (M5.5 decision).

### 6.2 Drawing

- **Plated outer edges:** the current three-stroke hull look (`renderer.ts` hull outlines).
- **Open outer edges:** drawn with **no** hull strokes. Instead:
  - a dashed line, 2 screen px wide, `--vacuum` at 80 % opacity, dash 6 px and gap 4 px in screen pixels
  - small starfield glints: 2 dots of 1.5 px, white at 60 %, at 1/3 and 2/3 of the edge, which twinkle (opacity 0.3 ↔ 0.8 over 2 sim s).
- **Hull orders:**
  - Build: a cyan dashed edge (the order hologram style from M5.5).
  - Decon: a red outline over the plated edge.
- **Vacuum rooms** (in `vacuum`):
  - Over the floor image, a fill of `--vacuum` at 35 %.
  - A frost pattern: 1 px light lines at 10 % white, in a fixed random set of short diagonal strokes per triangle, seeded by the triangle key.
  - At zoom ≥ 24 px per square, the label "VACUUM" at the room centre (Tiny, uppercase, letter-spacing .2em, `--vacuum` lightened to `#9fb0c8`, with the map text outline).
- **Exposed but not yet vacuum:** the same fill at 15 %, without frost or label.
- **Room icon** `vacuum` (danger) for vacuum rooms, and `breach` (danger) when exposed by a breach. An exposed room with only open edges and still some pressure gets `vacuum` at warn level.

### 6.3 Info panel (room section)

Add rows after "Doors":

| Label | Value |
|---|---|
| Hull | "Sealed", or "Open to space: {o} open edge(s), {b} breach(es)" in `--danger` |
| Pressure | `{total} kPa` (O₂ + CO₂), and " · vacuum" in `--vacuum` when in vacuum |

The Ship section gets "Hull edges: {plated} plated, {open} open".

### 6.4 Help window

Replace "The outer hull forms automatically." with: *"The crew plates the outer hull when it builds floor at the ship's edge. Use Plate hull and Remove hull plating to close or open outer edges."*

## 7. Log entries

| When | sev | cat | title | text |
|---|---|---|---|---|
| A room becomes exposed through open plating (decon finished) | warn | system | Room opened | The {room} is open to space. |
| A room reaches vacuum (first step in `vacuum`) | danger | damage | Vacuum | The {room} is in vacuum. |
| A room leaves vacuum (sealed and refilled above `VACUUM_KPA`) | info | system | Pressure restored | The {room} holds air again. |
| Hull plating finished on an open edge | info | job | Hull plated | {name} plated the hull of the {room}. |

## 8. Files

- `src/sim/ship.ts` (`hull`, `setFloor` rules, `openEdges`, `outerKind`, save v12)
- `src/sim/orders.ts` (`'hull'` orders, floor work with plating, `orderStand` for hull)
- `src/sim/air.ts` (exposure, leaking, vacuum set, `exposedRooms`)
- `src/sim/world.ts` (topology cache of open edges, report fields, `breachRandom` on plated edges)
- `src/main.ts` (tools, keybinding actions, info panel rows), `src/ui/keybindings.ts`
- `src/view/renderer.ts`, `src/view/outlines.ts` (open edges, vacuum look, orders)
- `index.html` (help text)
- `tests/hull.test.ts` (new)

## 9. Acceptance checks

1. **Unit:** `setFloor` on a new triangle next to the ship: its outer edges are in `hull`, and the shared edge is removed from `hull`.
2. **Unit:** removing a floor triangle plates the neighbour's new outer edges.
3. **Unit:** a room with one open edge loses gas at 60 % per s. After 5 sim s, total < `VACUUM_KPA`, and the room is in `vacuum`.
4. **Unit:** a room with 1 breach and 1 open edge loses at `1 − 0.8 × 0.4 = 68 %` per s.
5. **Unit:** the terminal blocks injection into a room with an open edge.
6. **Unit:** loading a v11 save gives `hull` = all outer edges.
7. **Harness:** `runShip()` unchanged: 0 deaths, and `vacuumRooms` stays 0.
8. **Manual:**
   - Remove one plating edge from the Laboratory. The crew does it; the room turns blue-grey with frost and the "VACUUM" label, and the doors to it close. The log shows "Room opened" and then "Vacuum".
   - Plate it again: the room refills.
9. **Manual:** paint new floor at the ship's edge. No vacuum appears at any time while the crew builds it.

## 10. Defaults chosen

- Plating is part of floor work, so ordinary building never vents a room. This keeps today's feel ("the hull forms automatically") while making the hull real.
- An open edge leaks three times faster than a breach.
- Vacuum is drawn as a cold blue-grey with frost, not black, so the floor under it stays readable.
