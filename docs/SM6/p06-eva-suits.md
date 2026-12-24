# SM6 · Phase 6 · EVA suits and suit lockers

Branch: `sm6-p5-vacuum-suits` (**shared with phase 5**). Style and conventions: [00-style-guide.md](00-style-guide.md).

## 1. Goal and done-when

Crew can work in vacuum when they wear a suit. Suits live in lockers, which refill them with O₂ from the ship's O₂ network. This is the first use of the equipment slot planned since M5b.

**Done when:**
1. A breach in a room: a crew member takes a suit from a locker, walks in, repairs the breach, walks out and returns the suit.
2. A suit running low makes its wearer stop work and go back to a locker.
3. With no free suit, jobs in vacuum wait, with the reason shown.
4. Suit refills take O₂ out of the O₂ tanks.

## 2. Parameters

| Name | Value | Unit | Where |
|---|---|---|---|
| `SUIT_AIR_S` | 90 | sim s of breathing at effort 1 | `constants.ts` |
| `SUIT_O2` | `O2_PER_PERSON_DAY × SUIT_AIR_S / DAY_SECONDS` = 180 | O₂ units in a full suit | `constants.ts` |
| `SUIT_REFILL_PER_S` | 18 | O₂ units per sim s (full in 10 s) | `constants.ts` |
| `SUIT_START_MIN` | 0.5 | share: a suit is only taken with at least this much air | `crew.ts` |
| `SUIT_RETURN_AT` | 0.25 | share: below this the wearer stops work and returns | `crew.ts` |
| `SUIT_DON_S` | 2 | sim s to put a suit on | `crew.ts` |
| `SUIT_DOFF_S` | 2 | sim s to take it off | `crew.ts` |
| `SUIT_WORK_FACTOR` | 0.7 | × work speed while suited | `crew.ts` |
| `SUIT_WALK_FACTOR` | 0.85 | × walk speed while suited | `crew.ts` |
| `LOCKER_SLOTS` | 2 | suits per locker | `machines.ts` |

**New machine `anzugspind` (Suit locker):**

| Field | Value |
|---|---|
| name | Suit locker |
| roomType | (none: it doesn't set the room type) |
| radius | 0 (one square) |
| color | `#4fd1ff` |
| short | Suits |
| base / act | 0.5 / 0 MW |
| prio | 2 |
| defState | `aktiv` |
| wear | 0.01 per day |
| network | O₂ (added to `O2_NET_TYPES`) |

- **Room type:** today every machine gives a room type. The locker must not, so `MachineType.roomType` becomes optional, and room typing ignores machines without it.
- A room with only a locker is "Empty" for its type.

## 3. Data and save format

**Crew member:**
- `suit: { air: number } | null`. `air` is in O₂ units, 0..`SUIT_O2`.
- (The design's `equipment: string[]` is replaced by this one typed slot. The docs are updated.)

**Roster:**
- `lockers: Record<anchor, number[]>`: the air of each suit in each locker. Up to `LOCKER_SLOTS` entries.
- A newly built locker starts with 2 full suits.
- Deconstructing a locker loses the suits in it. The order's hover tooltip says: "Removes 2 suits."

**Actions** (`Action` union):
- `{ kind: 'suitUp'; locker: string; left: number }`
- `{ kind: 'suitOff'; locker: string; left: number }`
- `{ kind: 'refill'; locker: string }`

**Save:**
- Crew `suit` and roster `lockers` are saved.
- `SHIP_VERSION` 14 → 15.
- Old saves: `suit = null`, `lockers = {}`. **Every existing locker** (none in old saves) gets 2 full suits.

**Example ship** (`defaultShip.ts`): one suit locker in the hangar room (H), on the free square nearest its door, connected by O₂ pipe (`routeLayer`).

## 4. Rules, step by step

### 4.1 Wearing a suit

- **Protected** = `suit !== null && suit.air > 0`. While protected:
  - **Breathing** (`breathe`): O₂ comes from `suit.air` instead of the room. CO₂ is not added to the room (the suit scrubs it and it is lost).
  - **Decompression, suffocation and poisoning** don't rise. Decompression recovers as in good air.
- **Suit air runs out** (`air = 0`): the wearer is unprotected and breathes the room. In vacuum, decompression starts.
- **Work and walking:** × `SUIT_WORK_FACTOR` and × `SUIT_WALK_FACTOR`.
- **Path rules** (phase 5 §4.3): `Walkable.suited = protected`.

### 4.2 Getting a suit for a job

In `pickJob` and `pickOrder`, a candidate job or order whose target triangle is in an **unsafe** room (phase 5):

1. **If protected with air ≥ `SUIT_START_MIN × SUIT_O2`:** take it as normal.
2. **Otherwise, find a suit:** the nearest **reachable** locker that is working (powered, condition > `BROKEN_AT`) or not, holding a suit with air ≥ `SUIT_START_MIN × SUIT_O2`.
   - **Found:** take the job (`assignee` set, so nobody else takes it). Remove that suit from the locker list (reserved by the wearer). Walk to the locker, then `suitUp` for `SUIT_DON_S`, then set `suit = { air }`, then the job.
   - **Not found:** skip this job and look at the next one. If at least one job was skipped this way, the job gets the issue note "Needs an EVA suit: none free." It is logged once per job (§7).
3. **A crew member already wearing a suit with too little air:** first return it (§4.4), then try again.

**Rescue jobs** (phase 5) follow the same rules.

### 4.3 Running low

Each step, for a suited crew member doing anything:
- **If `suit.air < SUIT_RETURN_AT × SUIT_O2`:**
  - Release the job (progress kept, as for unconsciousness).
  - **If a reachable locker with a free slot exists:** walk there and `refill` (§4.5). Afterwards, decide again (they will likely take the job back).
  - **Otherwise:** flee to a safe room (phase 5 rule 1), then keep the suit until a slot frees up.

### 4.4 Returning a suit

- When a suited crew member is **idle** (`decide` finds nothing to do) **and** stands in a safe room: walk to the nearest reachable locker with a free slot, then `suitOff` for `SUIT_DOFF_S`. The suit goes into the locker with its current air.
- **Needs come first:** hunger, thirst and rest are decided before returning the suit. A crew member may eat while suited: the helmet is assumed to open in safe air.
- **Going to sleep** in a bunk: they return the suit first, if a locker is reachable within 30 squares. Otherwise they sleep in it.

### 4.5 Refilling (each step, for each locker)

1. **The locker works** (powered, active, condition > `BROKEN_AT`) **and** its O₂ network has a working air pump (oxygen overhaul rule).
2. The O₂ available = the sum of the O₂ tanks on its network.
3. **Each suit in the locker** with air < `SUIT_O2` gets `min(SUIT_REFILL_PER_S × dt, SUIT_O2 − air)`.
   - It is taken from the network's tanks with the same proportional sharing as vents (oxygen plan §3.5).
   - When tanks run short, the suits share fairly with the vents. Both are counted as demand in one sharing step.
4. **A crew member on `refill`** at the locker has their worn suit refilled the same way. They leave when it is full or the tanks are empty.

### 4.6 Death and unconsciousness

- An unconscious crew member keeps the suit on. Its air keeps running down.
- A dead crew member's suit is lost (dropped items aren't modelled for suits). The locker count shows the loss.

## 5. Edge cases

| Situation | Behaviour |
|---|---|
| A locker in a vacuum room | Its suits can still be taken, but only by someone who can reach it: a suited crew member, or via the escape rule. In practice, lockers belong in safe rooms. The locker gets the issue "In a vacuum room: unsuited crew cannot reach it." |
| A locker without power or a pump | Suits can be taken and returned, but don't refill. Issue: "Not refilling: no power" / "…: no powered air pump on its O₂ pipes." |
| Both suits are out and a third crew member needs one | They skip the job (§4.2) |
| A suited crew member is rescued (unconscious) | The rescuer carries them. The suit stays on. |
| A locker is relocated | Its suits move with it (`Carried` gets `suits: number[]`) |
| A locker is deconstructed while a suit is reserved by someone walking to it | The walker's reservation fails. They re-pick, and the suit is lost with the locker. |
| O₂ tanks empty | Suits don't refill. The locker's issue: "Not refilling: the O₂ tanks are empty." |

## 6. Interface

### 6.1 Map

- **Suited crew:** a helmet ring (1.5 px `--acc` circle at 1.25× the figure's radius), with a small visor arc in front.
- **Suit air below `SUIT_RETURN_AT`:** the ring turns `--warn` and blinks (1 Hz, sim clock).
- **Locker sprite** (new `anzugspind.svg`, 100 × 100):
  - A tall cabinet: rounded rect 70 × 86, two door panels with a seam.
  - Each door has a helmet window (circle r 12).
  - The renderer lights each window in `--acc` when that slot holds a suit with ≥ 50 % air, `--warn` with less, and dark `#1d2126` when empty.

### 6.2 Crew panel

- **Needs tab:** a new bar row "Suit air" (only while suited). Colour `--acc`, `--warn` below 25 %.
- **"Now" table:**
  - "Wearing" row: "EVA suit" or "nothing".
  - "Doing" adds: "putting on a suit", "taking off a suit", "refilling the suit".

### 6.3 Info panel

The locker's machine row shows "Suits: 2 of 2 (100 %, 64 %)". It lists the air of each suit.

### 6.4 Command bar (selected locker)

A read-only label "2 suits", and the existing buttons (relocate, state, deconstruct). No new actions.

### 6.5 Build menu

The suit locker appears in the machine list after the System Terminal: "Suit locker → (any room)".

## 7. Log entries

| When | sev | cat | title | text |
|---|---|---|---|---|
| A job waits for a suit (first time per job) | warn | job | No free suit | {job} in the {room} waits: no EVA suit is free. |
| A suit runs low during work | warn | crew | Suit air low | {name}'s suit is low on air: returning to a locker. |
| A suit runs out with the wearer in vacuum | danger | crew | Suit empty | {name}'s suit ran out of air in the {room}. |
| A suit is lost (the wearer died, or a locker was removed) | warn | system | Suit lost | An EVA suit was lost. {n} suit(s) left on board. |

`{job}` is the job or order name ("Repair", "Hull plating").

## 8. Files

- `src/sim/machines.ts` (`anzugspind`, optional `roomType`), `src/sim/ship.ts` (rooms ignore untyped machines, save v15)
- `src/sim/air.ts` (`anzugspind` on the O₂ network, refill demand in the sharing step)
- `src/sim/crew.ts` (suit fields, breathing, protection, actions, picking with suits, return, refill)
- `src/sim/jobs.ts` (reservations, `Carried.suits` for lockers)
- `src/sim/defaultShip.ts` (a locker in the hangar)
- `src/view/sprites/anzugspind.svg` (new), `src/view/renderer.ts`
- `src/main.ts` (crew panel rows, info rows)
- `tests/suits.test.ts` (new)

## 9. Acceptance checks

1. **Unit:** a suited crew member in vacuum: decompression stays 0, and suit air falls by 2 units per sim s at effort 1 (180 / 90).
2. **Unit:** a repair job in a vacuum room. The crew member walks to the locker, puts on a suit (2 s), repairs, comes back, and puts it back (2 s). The locker holds 2 suits again, one partly used.
3. **Unit:** suit air falls below 25 % during a long job. The job is released, the crew member refills, then takes it again.
4. **Unit:** two lockers' suits all in use → a third vacuum job waits with "Needs an EVA suit: none free."
5. **Unit:** a refill of 90 units takes 90 units out of the O₂ tanks.
6. **Unit:** the locker doesn't change the room type ("Crew quarters" stays "Crew quarters").
7. **Harness:** with no events, 0 deaths. Suits are never used, since nothing is in vacuum.
8. **Manual:** debug breach in the Laboratory. The terminal seals it, the room vents, a crew member suits up, repairs, and returns the suit. The room refills, and the O₂ stock in the resource bar dips by the room's volume plus the refill.

## 10. Defaults chosen

- Suits refill from the O₂ network, not from a separate stock, so a suit trip costs the ship O₂.
- 90 sim s of air. That is enough for a repair trip across the example ship, not for long work.
- Crew keep a suit on while it is useful and return it when idle, rather than taking it off after every job.

## As built (phase 6, sim only)

Built: suits (90 sim s of air, `SUIT_AIR_S`), suit lockers (the `anzugspind` machine, one square, priority 2), donning and doffing as crew actions (2 s each), walking at 0.85 and working at 0.7 speed while suited, a return to a locker when the suit air falls below 25 % (`SUIT_RETURN_AT`) if a locker can be reached, and lockers saved in the roster (format 15).

Deviations: the locker refills from the O2 of its own room, not from the O2 tanks of the network, and needs no pump (`SUIT_REFILL_PER_S` 18). Orders whose stand is in unsafe air count as work outside, so a crew member puts a suit on for them.

Built later: the suit return before sleep (a locker within 30 squares, `SUIT_SLEEP_RANGE`); refill from the O2 tanks (the lockers and the worn suit, shared like the vents); the refill action at a locker with a free slot; sheltering in a safe room when low on air with no free slot. The suit sprite and the suit panel are built. Nothing is left in this phase.
