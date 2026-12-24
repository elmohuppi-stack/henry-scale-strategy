# SM6 · Phase 7 · Airlocks

Branch: `sm6-p7-airlocks`. Style and conventions: [00-style-guide.md](00-style-guide.md).

## 1. Goal and done-when

The airlock designed in `Crew mechanics.md` §7 and §15 becomes real:
- a room with two **airlock doors** and a **pressure pump**
- the doors are never open at the same time
- a cycle pumps the air out and back in.

It is used to:
- leave the ship's air for space or for a vacuum section, without losing air (unlike a door gulp)
- jettison corpses properly
- (from phase 10) open a room to space on purpose.

**Done when:**
1. A suited crew member walks from the corridor through an airlock into a vacuum section. The airlock pumps its air into the tanks first, and back afterwards. Nothing is lost except a small rest below the pump's limit.
2. A corpse carried into an airlock with a hull door is jettisoned through a full cycle.
3. Both airlock doors are never open in the same step (a check in the step).

## 2. Parameters

| Name | Value | Unit | Where |
|---|---|---|---|
| `AIRLOCK_PUMP_PER_S` | 150 | gas units per sim s per working pressure pump (O₂ + CO₂ together, in proportion) | `constants.ts` |
| `AIRLOCK_EQUAL_KPA` | 0.5 | kPa: "equal" for the pump target | `constants.ts` |
| `AIRLOCK_SPACE_KPA` | 0.5 | kPa: pumped-out level before the hull door opens | `constants.ts` |
| `AIRLOCK_OPEN_HOLD_S` | 2 | sim s a door stays open after the last crew member passes | `airlock.ts` |
| `AIRLOCK_OPEN_MAX_S` | 10 | sim s a door stays open at most per opening | `airlock.ts` |
| `AIRLOCK_CLOSE_S` | 1 | sim s to close a door | `airlock.ts` |
| `AIRLOCK_PUMP_TIMEOUT_S` | 15 | sim s: if pumping in can't reach the target (tanks empty), the door opens anyway (forced equalising) | `airlock.ts` |
| `AIRLOCK_PATH_COST` | 24 | extra hops added to paths through an airlock (≈ 4 s), so crew prefer normal doors | `path.ts` |
| `ORDER_WORK_S.airlockDoor` | 3 | sim s | `orders.ts` |
| `schleuse` wear | 0.02 per day | (phase 3 table) | |

## 3. Data and save format

**Ship:**
- `readonly airlockDoors = new Set<string>()`: edges with an airlock door.
- An airlock door may sit on:
  - an **interior** edge (floor on both sides). It replaces a wall or door there.
  - an **outer** edge (floor on one side). It replaces hull plating there.
- `edgeKind` returns `'airlock'` for them. Rooms are split at airlock doors, like at doors.
- **Outer airlock doors count as plated** while closed, and as **open edges** (phase 2) while open.

**Airlock rooms** (derived, cached by ship revision): a room is an airlock if it has **exactly two** airlock doors **and** at least one `schleuse` inside.
- **Side A** = the room behind door 1, or `'space'`.
- **Side B** = the room behind door 2, or `'space'`.
- Door 1 is the one with the smaller edge key, so the order is stable.

**Simulation state** (`sim.airlocks: Record<roomAnchor, AirlockState>`, not saved: on load every airlock starts sealed and idle):

```ts
type Side = 'A' | 'B';
interface AirlockState {
  phase: 'idle' | 'pumping' | 'open' | 'closing';
  side: Side | null;          // the door being opened / open / closing
  timer: number;              // seconds in this phase
  holdLeft: number;           // open: seconds until it closes
  requests: Side[];           // sides waiting to be opened, first come first served
}
```

**Orders:** `OrderWhat` gets `'airlockDoor'` (key: the edge). Build replaces a wall, door or plating on that edge. Decon leaves:
- a wall, on an interior edge
- plating, on an outer edge.

**Save:** `airlockDoors: string[]`. `SHIP_VERSION` 15 → 16.

## 4. Rules, step by step

### 4.1 Targets

The **target level** for opening side S is that side room's total level, or 0 for space.

### 4.2 The cycle (step 6 of the step order, in `src/sim/airlock.ts`, before the vents)

For each airlock room:

1. **`idle`:** if `requests` isn't empty, take the first side S.
   - If the airlock's level is within `AIRLOCK_EQUAL_KPA` of S's target (or ≤ `AIRLOCK_SPACE_KPA` for space): go to `open`, set `holdLeft = AIRLOCK_OPEN_HOLD_S`.
   - Otherwise go to `pumping`.
2. **`pumping`** toward S:
   - **Too much gas** (level > target): move up to `AIRLOCK_PUMP_PER_S × pumps × dt` units out of the airlock room. `pumps` is the number of working pressure pumps.
     - It goes into the tanks of the pump's networks: O₂ to the O₂ tanks, CO₂ to the CO₂ tanks. The pressure pump is added to `O2_NET_TYPES` and `CO2_NET_TYPES`, so it joins both networks by pipe.
     - What doesn't fit (no network, no tanks, or full) is **vented to space**.
   - **Too little gas** (level < target): take up to the same amount from the tanks, in the ratio O₂ : CO₂ of S's room (only O₂ if the tanks have no CO₂).
   - **When the target is reached:** go to `open`.
   - **If `timer > AIRLOCK_PUMP_TIMEOUT_S` while pumping in:** go to `open` anyway. The door opening equalises through the normal door flow, which this one step allows even across the pressure rule. Log it.
3. **`open`:**
   - Door S counts as open: gas flows through it as a normal open door, and crew may pass.
   - If S is space, the airlock room is exposed through that edge (phase 2 leak).
   - Each step: if a crew member stands on a triangle next to door S, or has door S as their next step, reset `holdLeft` to `AIRLOCK_OPEN_HOLD_S`. Otherwise count it down.
   - **Close** when `holdLeft ≤ 0` or `timer ≥ AIRLOCK_OPEN_MAX_S`, and nobody is on the door's two triangles: go to `closing`.
   - **Jettison:** if S is space, every corpse in the airlock room is removed, and `stats.jettisoned` increases.
4. **`closing`:** after `AIRLOCK_CLOSE_S`, go to `idle`, `side = null`, and remove S from `requests`.

**Invariant**, checked each step: at most one airlock door per airlock room counts as open. If the check fails, close both doors and log an error. This is a safety net, not part of normal play.

**Not an airlock room** (one airlock door, or no pump): every airlock door of that room stays **sealed**. Issue on the room's pump (if any): "Not an airlock: needs exactly two airlock doors."

**No power** (no working pump): the cycle can't start. Requests wait. The room gets the issue "Airlock without power: locked." It shows in the room's info and as a room icon `noPower`.

### 4.3 Crew going through

1. **Path search** treats an airlock door as passable, with an extra cost `AIRLOCK_PATH_COST`. It respects the vacuum rules (phase 5): the far side's room must be allowed for that crew member. Airlock rooms themselves are **never** in the unsafe set for path purposes. They are made safe by the cycle before the inner door opens.
2. **Walking:** when a crew member's next step crosses an airlock door that isn't open toward their side, they **wait** on their triangle and add the door's side to `requests` (once). When it opens, they step.
3. **Inside the airlock**, the next step crosses the other door: the same thing. The request is the other side.
4. **Safety interlock:** the cycle doesn't pump toward a side whose target is below `LOW_PRESSURE_KPA` while an **unprotected** crew member (not suited with air) is inside the airlock. The request waits. That crew member can never be inside in the first place under the path rules; this is a second check.

### 4.4 Jettison jobs

**Change from today** (the pressure pump jettisons directly):
- **Stage 1:** the target is any triangle of an airlock room that has a space door.
- **When put down:** the corpse lies in the airlock room, and the job ends. The airlock adds a request for its space side once no crew member is inside. The corpse is removed when that door opens (§4.2.3).
- **No airlock with a space door on the ship:** jettison jobs aren't created (`addCorpseJobs` checks this). Corpses wait for a sarcophagus.

### 4.5 Captain's commands (info panel, airlock room)

- **"Cycle to {side}"** (one button per side): adds a request. It does the same as a crew member waiting.
- **"Hold sealed"** (toggle): no request is served while it is on. Crew waiting at its doors look for another route (their path is recomputed, since the airlock counts as impassable while held).

Phase 10 adds **"Vent"** for outer airlocks.

## 5. Edge cases

| Situation | Behaviour |
|---|---|
| Both sides are rooms (an interior airlock) | It works the same. The target is the other room's level. |
| Both sides are space | Not useful. Treated as an airlock that only ever pumps out. Issue: "Both doors lead to space." |
| A door edge stops being valid (floor removed) | The airlock door is removed with the floor (like doors) |
| A request for side S while the other side is open | Queued. It is served after `closing`. |
| The pump breaks mid-cycle | `pumping` stops. A door that is `open` stays open until it closes normally. Then the airlock is locked. |
| Tanks full while pumping out | The rest is vented to space. Log (info, merged): "Airlock vented air to space: the tanks were full." |
| A crew member waits at an airlock door longer than 30 sim s | They drop their path and re-plan (another route, or the job is released) |
| An outer airlock door open to space when a breach event hits | Independent. The leak rules add up (phase 2). |

## 6. Interface

### 6.1 Tools

- New tool **"Place airlock door"** (single edge, like Place door).
  - It is valid on interior edges and on outer edges.
  - The preview colour is `#ff6a3d` (the mockup's airlock colour).
  - Hint: "Airlock doors: a room with two of them and a pressure pump is an airlock. Crew pass through it without losing air."
- **"Remove door"** also removes airlock doors.

### 6.2 Drawing

- **An airlock door:** the existing door drawing (`renderer.door`), in `#ff6a3d` instead of `#e0b13a`, with two dark diagonal hazard stripes across the door segment.
- **State light:** a 5 px dot (fixed screen size, at zoom ≥ 14) at the door's middle, offset 4 px toward the airlock room:
  - `--ok` open
  - `--warn` pumping or closing
  - `--danger` sealed with a request waiting
  - `#2a3038` idle.
- **An airlock room while pumping:** a slowly moving diagonal stripe pattern over the floor (1 px lines at 8 % white, moving 4 px per sim s).

### 6.3 Info panel (airlock room selected)

After the room rows:
- **Airlock row:** "Ready" / "Pumping out (to space)" / "Pumping in (to {room})" / "Open to {side}" / "Closing" / "Locked: no power" / "Held sealed".
- **Progress bar** while pumping: from the start level to the target.
- **Buttons:** "Cycle to {side A}", "Cycle to {side B}", and the toggle "Hold sealed". Side names: the room type, or "space".

### 6.4 Help window

Add a paragraph: *"**Airlocks**: a room with two airlock doors and a pressure pump. Crew wait at the door while it pumps; the air goes back into the tanks."*

## 7. Log entries

| When | sev | cat | title | text |
|---|---|---|---|---|
| A corpse is jettisoned | info | crew | Jettisoned | {name}'s body was jettisoned through the airlock. |
| Forced equalising (timeout) | warn | system | Airlock forced | The airlock opened without full pressure: the tanks are empty. |
| Air vented because the tanks were full | info | system | Air vented | Airlock vented air to space: the tanks were full. |
| The airlock is locked by no power, with crew waiting (once per lock) | warn | system | Airlock locked | The airlock to the {room} has no power. Crew cannot pass. |

## 8. Files

- `src/sim/ship.ts` (`airlockDoors`, `edgeKind`, rooms split at them, save v16)
- `src/sim/airlock.ts` (new: the derived airlock rooms, the cycle, requests, commands)
- `src/sim/air.ts` (open doors from airlock states, the pump on both networks, outer airlock door as an open edge while open)
- `src/sim/path.ts` (airlock doors passable with cost; held airlocks impassable)
- `src/sim/crew.ts` (waiting at airlock doors, requests, re-planning)
- `src/sim/jobs.ts` (jettison via the airlock)
- `src/sim/orders.ts` (`airlockDoor` orders)
- `src/main.ts`, `src/view/renderer.ts`, `index.html`
- `tests/airlock.test.ts` (new)

## 9. Acceptance checks

1. **Unit:** an airlock between a 21 kPa corridor and a vacuum room. A request toward the vacuum: the airlock pumps out at 150 units per s into the tanks, opens the far door, holds, and closes. The tanks gained the airlock's gas, minus what stays below 0.5 kPa.
2. **Unit:** the cycle back pumps in from the tanks, then opens the inner door.
3. **Unit:** in 1 000 random request sequences, never two doors open in one step.
4. **Unit:** a corpse put down in an airlock with a hull door is removed when the hull door opens, and `jettisoned` = 1.
5. **Unit:** without power, requests wait and nothing opens.
6. **Unit:** an unsuited crew member's path never ends in or passes through an airlock toward a vacuum side.
7. **Harness:** example ship, 30 days, no events: 0 deaths. The example ship gets no airlock in this phase; see §10.
8. **Manual:** build an airlock between the corridor and a vented test room. Send a suited crew member to repair there: they wait, the light turns amber, the door opens, they pass, and the inner corridor's pressure never drops.

## 10. Defaults chosen

- The pumped-out air goes into the tanks, not to space, so airlocks are the "clean" way to enter vacuum. Door gulps (phase 5) are the costly way.
- **The example ship keeps its pressure pump without an airlock in phases 7 and 8.** Phase 11's example ship gets a proper hangar airlock with a hull door.
  - Until then, jettison jobs aren't created on the example ship, and corpses use the sarcophagus.
  - If you'd rather have the airlock in the example ship already in phase 7, it's a small change to `defaultShip.ts`.

## As built (phase 7, sim only)

Built (`src/sim/airlock.ts`, `airlockDoors` in the ship, format 16): an airlock is a room with exactly two airlock doors and a pressure pump (`schleuse`). Airlock doors can sit on an interior edge (replacing a wall or normal door) or on a plated hull edge. The cycle is a small state machine (idle, pumping, open, closing) per airlock room:

- Pumping out or in moves gas between the room and the tanks of the same gas type (an approximation of the networks, see below). The inner door opens only at room pressure; the outer door opens only at space pressure, after `AIRLOCK_PUMP_TIMEOUT_S` (15 s) at the latest (forced equalise, logged as "Airlock forced").
- Never two doors open at the same time (checked every step).
- A crew member who reaches a closed airlock door waits and asks for the cycle. Airlock doors do not follow the pressure rule of normal doors.
- A corpse waiting in the airlock goes out through the hull door when it opens. The plating comes back when the door closes.

Deviations: gas goes to the tanks of the same gas type, not through the networks. Built later: the airlock path cost (`AIRLOCK_PATH_COST`), the held airlock as impassable, the crew order (`OrderWhat` "airlockDoor", a wall or plating is replaced and taking the door down restores the wall), the tool, the cycle and hold controls, the amber door stroke. Not built yet: the example ship has no airlock. The spec puts that in phase 11 (§10).
