# Crew mechanics

How the crew works, and how it will be built. The phases and their order are in [05-crew-plan.md](05-crew-plan.md).

> **Status (as built, M5a to M5c):** the sections below are the design. Where the code differs, the status is:
> - **Contamination** is per second, not per day: corpses add 0, 4, 8 and 12 percent per second in stages 1 to 4, spread moves 30 % of the difference per second, and the value fades 1 % per second. Values below 0.000001 are dropped.
> - **Burial** takes 3 seconds of work per stage (the crew needs the Construction skill). Burial needs a powered sarcophagus, jettison a powered pressure pump.
> - **Airlock doors and cycle (section 7)** are built in the sim (phase 7): two airlock doors and a pressure pump per airlock room, the cycle, the interlock and the corpse jettison through the hull door. No UI yet. See [SM6 phase 7](SM6/p07-airlocks.md).
> - **Decompression, suffocation, suits, rescue and the path rules** (phases 5 and 6) are built in the sim. Their balance is recorded in [balance-log.md](SM6/balance-log.md). No UI yet.
> - **Fever** uses the numbers in section 8 as corrected there. The three stages (mild, severe, critical) are not shown in the code; only the severity and its effects are.
> - **Paths** are recomputed when needed, with no cache. Crew can walk out through the machine footprint they stand in (a bunk covers its whole square).
> - **Save format** is 18 (the director and the airlock and electrolyser fields are added since 8). Older saves load with defaults.
> - **Tests** are in `body`, `crew`, `path`, `jobs` (with the fever and relocation tests) and the older suites.

All numbers here are **placeholders** for trying things out. Rates are given **per game day**, so they still work if the day length changes (it is 60 seconds today; see Open points).

---

## Part 1 · How the crew works

### 1. A crew member

Each crew member has five sections:

| Section | What it holds | In M5 |
|---|---|---|
| **Physiology** | The body: parts, capacities, conditions, morphology, genetics, physical traits | Yes |
| **Needs** | Food, water, oxygen, rest | Yes |
| **Competency** | Skills | Yes (M5b) |
| **Equipment** | What they carry or wear | Minimal (M5b) |
| **Sorcery** | Magic, only for crew with a base magical connection | No |

A crew member is always in one state: **awake**, **asleep**, **unconscious** or **dead**.

### 2. Physiology

Physiology is the single place where everything about the body lives. Every body-related effect must show up here as something physical: a part, a condition or a gene.

It has three filters, which influence each other:

- **Condition:** temporary things. Afflictions (infections, diseases), drugs and stimulants, and the conditions that come from needs (malnourished, dehydrated, suffocation, oxygen poisoning, sleep deprived).
- **Morphology:** permanent changes. Prosthetics, implants, and parts granted by genes.
- **Species / genetics:** genes. A gene can grant a part (it then shows in morphology too) or a condition or action.

#### 2.1 Body parts

The body is a tree, based on RimWorld's, with the torso as the root.

```
Torso [vital]
├── Ribcage
├── Spine [moving]
├── Heart [blood pumping] [vital]
├── Liver [digestion, blood filtration] [special: immunity]
├── Stomach [digestion]
├── Lung L / Lung R [breathing] [pair: lungs]
├── Kidney L / Kidney R [blood filtration] [pair: kidneys] [special: immunity]
├── Neck [eating, talking] [vital]
│   └── Head [vital]
│       ├── Skull [indestructible]
│       │   └── Brain [consciousness] [vital]
│       ├── Eye L / Eye R [sight] [pair: eyes]
│       ├── Ear L / Ear R [hearing] [pair: ears]
│       ├── Nose
│       └── Jaw [talking, eating]
│           └── Tongue [talking, eating]
├── Shoulder L / R [manipulation] [pair: arms]
│   └── Arm → Hand → Thumb, Index, Middle, Ring, Pinky [manipulation]
└── Leg L / R [moving] [pair: legs]
    └── Foot → Big toe, Second, Third, Fourth, Little toe [moving]
```

Changes from RimWorld: no waist; breathing comes from the lungs only (not the neck, ribcage or nose).

Each part has:
- **Health** from 0 to 1. 0 means destroyed.
- **Missing:** a destroyed or removed part is missing, and so is everything below it. A lost arm means the hand and fingers are gone too.
- **Replacement:** a prosthetic or implant that takes the part's place, with its own efficiency. It can go above 1 for supernormal parts.
- **Source:** natural, or granted by a gene.

#### 2.2 Capacities

A capacity is how well the body does one thing, from 0 to 1 (a supernormal prosthetic can push it above 1).

| Capacity | Parts | If all lost |
|---|---|---|
| Sight | Eyes | Intuitive stats severely reduced |
| Hearing | Ears | Intuitive stats severely reduced |
| Moving | Spine, legs, feet | Cannot move |
| Manipulation | Arms, hands | Cannot do anything |
| Digestion | Stomach, liver | Cannot eat |
| Breathing | Lungs | Suffocation builds up in vacuum or in bad air |
| Blood filtration | Kidneys, liver | Immunity reduced (see 2.3) |
| Eating | Neck, jaw, tongue | Cannot eat |
| Talking | Neck, jaw, tongue | Cannot speak |
| Blood pumping | Heart | Death |
| Consciousness | Brain | Death |

**Rules:**

- **A part's efficiency** = its replacement's efficiency if it has one, otherwise its health. Missing = 0.
- **Chains:** a limb's efficiency is the product down its chain. Leg × foot, with the toes adding a small part: foot × (0.8 + 0.2 × average of the toes). The same for arm × hand and the fingers.
- **Pairs:** each side is half the capacity. Both lost = 0.
  Breathing = (lung L + lung R) / 2. Sight = (eye L + eye R) / 2.
- **Moving** = 0 if the spine's efficiency is below 0.5, otherwise (leg chain L + leg chain R) / 2.
- **Consciousness** = brain efficiency, then lowered by conditions (fever, suffocation, oxygen poisoning, pain). Below 0.1 the crew member is unconscious.
- **Vital parts:** if a vital part is destroyed, the crew member dies.
- **Consciousness multiplies** moving and manipulation (a half-conscious crew member moves and works at half speed), as in RimWorld.

#### 2.3 Immunity

Immunity, from 0 to 1, decides how well a crew member fights infections.

| Lost | Immunity |
|---|---|
| Nothing | 100 % |
| One kidney | 50 % |
| Both kidneys | 5 % |
| Liver | 5 % |
| Liver and both kidneys | 0 % (no immunity gain at all) |

With partial damage, the values scale with the parts' efficiency.

#### 2.4 Morphology and genetics

- A gene can **grant a part**. Example: a claw-hands gene gives claw hands. The claws are a part in morphology and carry their effects (for example a melee bonus). Replacing them with prosthetic graspers removes the claws' effects; the gene stays in the genetics.
- A gene can **grant a condition or an action**. Example: metabolic overdrive. It adds an action button; using it gives the *Overdrive* condition, which boosts all capacities but doubles food, water and oxygen use while it lasts. This stays with the person, whatever their parts.
- **Rule:** part effects belong to the part. Condition effects belong to the person.

#### 2.5 Traits

- **Physical traits** (frail, sturdy) show in Physiology and change body values (for example part health or need rates).
- **Psychological traits** do not show in Physiology.

### 3. Needs

Each need goes from 1 (full) to 0 (empty), and falls over time.

| Need | Falls by (per day) | Refilled by | Condition when empty |
|---|---|---|---|
| Food | 1.0 | Eating | Malnourished |
| Water | 1.5 | Drinking | Dehydrated |
| Oxygen | — | O₂ and CO₂ of the room they stand in | Suffocation, oxygen poisoning |
| Rest | 1.0 while awake | Sleeping | Sleep deprived |

**Conditions from needs:**

- A condition has a **severity** from 0 to 1.
- While the need is empty, the severity rises. When the need is filled again, the severity falls.
- **Malnourished:** rises 0.2 per day at 0 food. Death at 1 (about 6 days without food: one day for the food need to empty, then 5 days).
- **Dehydrated:** rises 0.4 per day at 0 water. Death at 1 (about 3.5 days without water: one day for the water need to empty, then 2.5 days).
- **Suffocation:** rises while the O₂ in the room is below 16 kPa or the CO₂ is above 3 kPa, faster the worse the air and the lower their breathing capacity. Falls in good air. Death at 1. In vacuum (O₂ 0) or with no breathing capacity, death comes in about one game hour (one twenty-fourth of a day; a few seconds of real time at speed 1×).
  **As built (phase 5):** `SUFFOCATION_PER_S` is 0.08 per sim second, so a full suffocation is fatal in 12.5 sim s, about 5 game hours. Decompression (`DECOMP_PER_S` 0.125) is fatal in 8 sim s, about 3 game hours. The as-built rates are slower than this text. Open for balance review in [balance-log.md](SM6/balance-log.md).
- **Oxygen poisoning:** builds slowly while the O₂ is above 24 kPa (several days to full), lowers breathing capacity by up to 40 % and consciousness by up to 30 %, and falls slowly in normal air. Death at 1.
- **Sleep deprived:** shown once rest is below half. Above 0.2 rest there is no chance to pass out. Below it, an awake crew member has a chance per game hour that rises linearly to 1 at empty rest. Unconscious crew wake when consciousness and rest are back above their limits.

Severity also lowers capacities. For example, suffocation, oxygen poisoning and sleep deprivation lower consciousness.

### 4. Daily life

A crew member decides what to do with simple priorities:

1. **Unconscious or dead:** nothing.
2. **A need is low** (below 0.3): meet it. Walk to where it can be met, then do it.
3. **A job is waiting** (M5b): do the highest-priority job they are allowed to do.
4. **Otherwise:** idle, or walk around.

| Action | Where | Takes (placeholder) | Effect |
|---|---|---|---|
| Eat | Anywhere; **3× faster in crew quarters** | 1 game hour (20 minutes in crew quarters) | Food +1, takes one meal from the ship's food |
| Drink | Anywhere; **3× faster in crew quarters** | 15 game minutes (5 minutes in crew quarters) | Water +1, takes 3 L from the ship's water |
| Sleep | Bunk; the floor if no bunk is free | 8 game hours from empty in a bunk; twice as long on the floor | Rest rises 3 per day in a bunk, 1.5 on the floor |
| Breathe | Everywhere | Always | Takes O₂ from the room they are in and puts CO₂ back |

One game hour is 1/24 of a game day: 2.5 real seconds at 1× speed with today's 60-second day.
A crew member eats once, drinks about twice and sleeps once per game day.

**Time scales.** Action times and need rates are in **game time**, so they scale when the day gets longer. Walking speed is in **real seconds**, so a longer day makes walking cost less of the day without slowing the crew down.

### 5. Walking

- Crew walk over floor triangles. **Walls block. Doors pass, unless closed** by the pressure rule (pressure difference above 30).
- Walking speed is 3 squares per real second at full moving capacity, times their moving capacity (placeholder). Crossing the example ship (about 66 squares) takes about 22 seconds, a third of today's 60-second day.
- If a door on their way closes, they stop and look for another way.

### 6. Death, decay and burial

- A crew member who dies becomes a **corpse** on the triangle where they died.
- A corpse **decays** over four game days, one stage per day:

| Stage | Day | Contamination per day (placeholder) |
|---|---|---|
| Fresh | 1 | 5 |
| Bloated | 2 | 15 |
| Rotting | 3 | 30 |
| Skeletal | 4 and later | 5 |

- **Contamination** is a value per triangle from 0 to 100. It spreads like air: inside a room, and through open doors, but not through walls or closed doors. It slowly fades on its own (placeholder: half every 2 days).
- A **sarcophagus** (a machine, one corpse each, needs power while burying) buries a corpse. Burying takes 2 game hours. A buried corpse stops decaying.
- The **airlock** jettisons a corpse: it leaves the ship for good.

### 7. Airlock

- The airlock is a **room** with two **airlock doors** and a **pressure pump**:
  - The **inner door** connects it to the ship.
  - The **hull door** sits on the outer hull.
  - The two doors are **never open at the same time**.
- The **pressure pump** (a machine, needs power) pumps the room's air out before the hull door opens, and back in afterwards.
- **Cycle:**

| Step | What happens |
|---|---|
| Ready | Air normal, inner door can open, hull door closed |
| Pumping out | Both doors closed, air falls to 0 |
| Open to space | Hull door open, whatever is inside is jettisoned |
| Closing | Hull door closes |
| Pumping in | Air rises back to normal |

- Airlock doors do not follow the pressure rule of normal doors; only the cycle opens and closes them.

### 8. Fever (placeholder infection)

- **Fever** is the only infection for now.
- **Catching it (as built):** a crew member on a contaminated triangle has a chance per real second of contamination / 100 × 0.05 × (1 − immunity × 0.9). A healthy crew member (immunity 1) still has a tenth of the chance.
- **Course (as built):** severity starts at 0.2 and rises 0.5 per day untreated. Immunity does not change the course. Consciousness is multiplied by (1 − 0.5 × severity). Death at severity 1. Crew with severity 0.2 or more walk to a sickbay.

| Stage | Severity | Consciousness |
|---|---|---|
| Mild | 0 – 0.33 | −10 % |
| Severe | 0.33 – 0.66 | −30 % |
| Critical | 0.66 – 1 | −60 % |

- Death at severity 1.
- **Treatment:** standing in a sickbay (a room with a powered med bed) lowers the severity by 0.8 per day, and the crew member stays until it is gone.
- It spreads **only through contamination**, not from person to person. Medicine and more detailed infections come later.

### 9. Jobs (M5b)

- **Job types:** build, carry, repair, operate, relocate, bury, jettison.
- Each job has a place, an amount of work and a skill.
- **Building takes work:** what the player places in build mode becomes a **plan**. The crew builds it. Repairs (cut cables, breaches) also become jobs instead of being instant.
- **Relocate a machine:** dismantle, carry, rebuild at the new place.
- **Priorities (as built):** a grid of crew × job kind, values 0 (never) to 4 (first), default 2.
- **Competency (as built):** nine skills (piloting, data processing, research, doctoring, bio-culturing, refinement, gunnery, construction, repair) start at 0 and rise with work time. Each level needs more experience than the last, linearly up to 30 and then exponentially. Work speed = 1 + level / 30. Build, relocate, bury and jettison train Construction; repair trains Repair.

---

## Part 2 · How it will be built

### 10. New files

| File | Content |
|---|---|
| `src/sim/body.ts` | Body tree data, capacity and immunity rules. Pure functions, no state. |
| `src/sim/crew.ts` | Crew model, needs, conditions, decisions, actions |
| `src/sim/path.ts` | A* on triangles, path cache |
| `src/sim/contamination.ts` | Contamination field, spread, fever exposure (M5c) |
| `src/sim/jobs.ts` | Jobs, plans, priorities (M5b) |
| `tests/body.test.ts`, `tests/crew.test.ts`, `tests/path.test.ts`, `tests/jobs.test.ts` | One test file per module |

The body tree and the condition values are **data tables** in the code (like the machine catalog), so they can be moved to JSON later.

### 11. Data model

```ts
type PartId = string;            // 'heart', 'lung_l', 'hand_r', ...
interface PartDef {
  id: PartId;
  parent: PartId | null;         // null = torso (root)
  capacities: Capacity[];        // what it contributes to
  pair?: string;                 // 'lungs', 'eyes', ...
  vital?: boolean;
  indestructible?: boolean;
}
interface PartState {
  health: number;                // 0..1
  missing: boolean;
  replacement?: { id: string; efficiency: number };
  source: 'natural' | 'gene';
}
interface Condition {
  id: string;                    // 'malnourished', 'fever', 'overdrive', ...
  severity: number;              // 0..1
  source: 'need' | 'infection' | 'gene' | 'drug';
}
interface CrewMember {
  id: number;
  name: string;
  state: 'awake' | 'asleep' | 'unconscious' | 'dead';
  pos: [number, number];         // world position, continuous
  cell: string;                  // triangle under pos
  path: string[];                // triangles still to walk
  action: Action | null;
  needs: { food: number; water: number; oxygen: number; rest: number };
  body: Record<PartId, PartState>;
  conditions: Condition[];
  genes: string[];
  traits: string[];
  skills: Record<string, number>;    // M5b
  priorities: Record<string, number>; // M5b
  equipment: string[];               // M5b
}
interface Corpse { id: number; crewId: number; cell: string; age: number; buried: boolean }
```

`SimState` gets `crew: CrewMember[]`, `corpses: Corpse[]` and, in M5c, `contamination: Record<string, number>`.

### 12. Capacities in code

`capacities(member) → Record<Capacity, number>`, a pure function:

1. Compute each part's efficiency (replacement, health, missing, missing parents).
2. Combine per capacity with the rules from 2.2: chains, pairs, the spine rule for moving.
3. Apply condition modifiers (suffocation, oxygen poisoning, sleep deprivation, fever, overdrive).
4. Consciousness multiplies moving and manipulation.

`immunity(member)` follows the table in 2.3.

The results are cached per crew member and recomputed only when the body or the conditions change.

### 13. The simulation step

`stepSim` keeps its fixed step (0.1 s). The crew part runs inside it, in this order:

1. **Power** (as today).
2. **Crew decisions:** each crew member without an action picks one (section 4); a path is requested if needed.
3. **Crew actions:** walk along the path; eat, drink and sleep take from the ship's stocks (food, water) instead of the fixed `CREW` use.
4. **Machines:** water, food, recycling (as today). Wastewater now comes from the crew's drinking.
5. **Air:** algae turn CO₂ into O₂ in their room; vents and tanks move O₂ and CO₂ on their networks.
6. **Breathing:** each living crew member takes O₂ **from the room they stand in** and puts CO₂ back into the same room.
7. **Breaches, spreading, doors** (as today).
8. **Contamination** (M5c): corpses add to their triangle; it spreads like air; it fades.
9. **Needs and conditions:** needs fall; conditions rise or fall; suffocation and oxygen poisoning read the O₂ and CO₂ of each crew member's room.
10. **Fever** (M5c): exposure and course.
11. **Deaths:** a vital part lost, or a fatal condition at 1 → a corpse.
12. **Report:** as today, plus crew status and warnings ("Ada is dehydrated").

The fixed constant `CREW = 9` goes away. The food countdown and the water countdown are computed from the living crew.

### 14. Pathfinding

- **Graph:** floor triangles are the nodes. Two triangles that share an edge are connected, unless the edge is a wall or a closed door.
- **A\*:** cost = distance between triangle centers; heuristic = straight-line distance.
- **Cache:** paths are kept until the ship changes (its revision number) or a door on the path closes. Then the crew member asks for a new path.
- **Smoothing** (walking in straight lines instead of from triangle to triangle) comes later. The crew walks from triangle center to triangle center at first.
- With about 4,000 triangles and 9 crew, this is fast enough as long as paths are not recomputed every step.

### 15. Airlock in code

- The ship model gets a door **kind**: normal or airlock. An airlock door can sit on a **hull edge** (a normal door cannot).
- A room is an **airlock** if it has an airlock door on the hull, an airlock door to the ship and a pressure pump.
- The airlock cycle (section 7) is a small state machine in the simulation, one per airlock room.

### 16. Interface

- **Crew on the ship:** a dot with initials per crew member; corpses as a gray marker with their stage.
- **Crew list:** names with their state and most urgent problem.
- **Crew panel** (click a crew member), with tabs:
  - **Physiology:** the body tree with each part's health, the capacities, the conditions with severity, morphology and genes.
  - **Needs:** four bars.
  - **Competency** and **Equipment** (M5b).
- **Crew view** (`V`): crew colored by their worst condition.
- **Priority grid** (M5b): crew × job types.

### 17. Saving

- **Save format v7:** crew (all fields above), corpses, airlock door kinds, airlock states. In M5c also contamination.
- **v6 files** still load; they get a default crew of 9 with random names and full needs.

### 18. Tests

| Test file | Checks |
|---|---|
| `body.test.ts` | Pairs (one lung = 50 % breathing, both = 0); chains (lost arm = no hand); spine = no moving; immunity table; a prosthetic replaces a gene part's effects; vital part lost = death |
| `crew.test.ts` | Needs fall; conditions rise at 0 and fall again; death from dehydration within 3 days; unconscious at full sleep deprivation; the gas tests (`gas.test.ts`) cover rooms, networks, tanks, the System Terminal, suffocation and oxygen poisoning |
| `path.test.ts` | A path around a wall; through a door; none through a closed door; a new path when a door closes |
| `jobs.test.ts` (M5b) | Priorities order the jobs; a relocated algae tank is rebuilt; building takes work |
| Contamination (M5c) | Spreads through an open door, not through a wall; a corpse in a room gives fever over time; a med bed cures it |

The 30-day example-ship tests are rerun with the crew, and their limits adjusted.

---

## Decisions

1. **Eating and drinking:** anywhere, from the ship's stock. Three times faster in crew quarters.
2. **Day length:** stays 60 seconds for now. It will get longer later, so all action times and need rates are written per game day, and walking speed is in real seconds.
3. **Crew size:** 9. The example ship gets 4 more bunks (9 in total).
4. **Walking speed and action times:** the suggested values in sections 4 and 5, to be tuned in play.

## Equipment: adding an item

Clothing and suits are items defined in `src/sim/items.ts` (`ITEMS`). A new item needs only a definition, with no changes to the crew step, the save format or the UI.

1. **Pick the slots:** `covers` is the list of body sections (`head`, `torso`, `legs`, `feet`). `layer` is `skin`, `vest` or `shell`. Damage passes from the outermost layer inwards.
2. **Set the effects:** `walk` and `work` are multipliers (1 = none). `seals` says whether a full section seals it against vacuum, with `EVA_SEAL_MIN` as the threshold for condition. `protect` gives a share of each damage kind that the item absorbs, and `insulation` and `air` do what they say.
3. **Set the wear:** `wearPerDay` is condition lost per game day while worn. Damage also wears it (`ITEM_WEAR_PER_DAMAGE`).
4. **Tags:** `clothing` and `eva` are the tags the game reads. `eva` makes a body recoverable from a corpse (`RECOVER_TAGS`) and lets a suit locker accept it.
5. **Storage:** a storage machine lists what it `accepts` in `machines.ts`. A `Wardrobe` takes anything.
6. **Test items:** mark the def `hidden: true` so it stays out of the shop and the everyday-outfit lists. The Gear tab's debug list still shows it, marked "(test)".
7. **Check it:** `registryProblems()` must come back empty. Run `npx vitest run tests/items.test.ts`.
