# Equipment framework plan

Status: plan only. Nothing implemented yet.

**What this plan builds:** the framework that equipment plugs into:
- body sections and layers
- item definitions and item instances
- what wearing gear does to a crew member
- storage
- dressing
- the interface.

**What it does not build:** a catalogue of new items.
- The only items that exist in the game afterwards are the **EVA set**, which replaces today's one-piece suit.
- A few **example items** exist only in the tests, to prove the framework carries the trade-offs you described: armour, snow overlay, cloak.

It builds on SM6, as merged on `main` (commit `36752e7`). It uses the same section layout and conventions as the SM6 specs ([SM6/00-style-guide.md](SM6/00-style-guide.md)): exact numbers, named constants, and a "Defaults chosen" list at the end.

---

## 1. The idea, restated

**Four sections**, top to bottom: **Head, Torso, Legs, Feet**.

**Three layers**, inside to outside:

| Layer | Role | Examples (future content) |
|---|---|---|
| **Skin** | Simple clothing worn under everything | t-shirt, leggings, socks, beanie, balaclava |
| **Vest** | The main layer. It has the biggest effect on what a crew member can do, and the most variety. | parka, jacket, duster, jeans, joggers, sports shoes, heavy boots, **EVA pieces** |
| **Shell** | Extras with trade-offs, or decoration | auxiliary plate armour, bulletproof vest, snow overlay trousers, cloak, cape, scarf |

**EVA gear** is four vest-layer pieces: helmet, torso, legs and boots.
- Each piece seals its own section against vacuum.
- All four together make vacuum survivable for as long as the air lasts: **3 game days** (§4.6).

That makes **4 × 3 = 12 slots** per crew member.

---

## 2. What exists today, and what changes

**Today** (`src/sim/crew.ts`, SM6 phase 6):
- `CrewMember.suit: { air } | null`: one slot, one kind of item.
- `isSuited(c)` switches everything at once:
  - no decompression, suffocation or poisoning
  - breathing from the suit
  - × 0.85 walking and × 0.7 work
  - the path rules for unsafe rooms.
- Suit lockers hold `number[]`, the air of each suit, saved as `crewState.lockers`, at most `SUITS_PER_LOCKER` = 2 per locker.
- Damage goes straight to body parts through `injure(body, part, amount, cause)`. The three callers are:
  - vacuum, in `crew.ts`
  - debris, in `events.ts`
  - burns, in `fire.ts`.

**After this plan:**
- `suit` is replaced by `equipment`: the 12 slots, each holding an item instance or nothing.
- `isSuited` is replaced by `gearStats(c)`. It sums up what everything worn does, cached and recomputed only when the equipment changes.
- Lockers become **storage**: a machine property that holds item instances. The suit locker is the first storage machine; a **Wardrobe** is the second.
- Every `injure` caller goes through `injureWorn(c, part, amount, cause)`. That routes the damage through the worn layers first.
- Dressing becomes general:
  - an **everyday outfit** the captain sets
  - **situational kits** the crew put on by themselves when the work needs it (EVA for vacuum today; armour or fire gear later).

---

## 3. Parameters

| Name | Value | Unit | Where |
|---|---|---|---|
| `SECTIONS` | `['head', 'torso', 'legs', 'feet']` | top to bottom; also the display order | `items.ts` |
| `LAYERS` | `['skin', 'vest', 'shell']` | inside to outside; also the order damage passes through, from the last to the first | `items.ts` |
| `EVA_AIR_DAYS` | 3 | game days of breathing in a full EVA torso piece | `constants.ts` |
| `EVA_O2` | `O2_PER_PERSON_DAY × EVA_AIR_DAYS` = 360 | O₂ units (it replaces `SUIT_O2` = 180) | `constants.ts` |
| `EVA_SEAL_MIN` | 0.3 | condition: below this an EVA piece leaks (no seal) | `constants.ts` |
| `VACUUM_SHARE` | head 0.5, torso 0.3, legs 0.1, feet 0.1 | share of the decompression rate that comes through each unsealed section | `constants.ts` |
| `VACUUM_SURFACE_PER_S` | 0.01 | health per sim s at full severity, on every surface part of an unsealed section (§4.1, §4.6) | `constants.ts` (replaces `DECOMP_INJURY_PER_S`) |
| `VACUUM_EYES_PER_S` | 0.02 | the same, for each eye, while the head is unsealed | `constants.ts` |
| `VACUUM_LUNGS_PER_S` | 0.04 | the same, for each lung, while the head is unsealed | `constants.ts` |
| `ITEM_WEAR_PER_DAMAGE` | 2 | condition an item loses per unit of damage it absorbs | `items.ts` |
| `ITEM_REPAIR_PER_DAY` | 0.2 | condition per game day for items in a storage that repairs (suit locker, powered) | `items.ts` |
| `DRESS_S_DEFAULT` | 0.5 | sim s to put on or take off one item when its definition gives none | `items.ts` |
| `OUTFIT_CHECK_S` | 5 | sim s between checks of whether an idle crew member's outfit matches | `crew.ts` |
| `SUIT_LOCKER_SLOTS` | 8 | items (two full EVA sets). Replaces `SUITS_PER_LOCKER` = 2. | `machines.ts` |
| `WARDROBE_SLOTS` | 16 | items | `machines.ts` |
| `RECOVER_WORK_S` | 3 | sim s to take a corpse's gear off | `jobs.ts` |

**The EVA set** keeps today's full-suit effects: walking × 0.85 and work × 0.7 for the whole set. The factors are split over the pieces so that the product matches:

| Def id | Name | Section | Layer | Seals | Walk × | Work × | Burn protection | Debris protection | Dress s | Air | Tags |
|---|---|---|---|---|---|---|---|---|---|---|---|
| `eva_helmet` | EVA helmet | head | vest | ✓ | 1 | 0.875 | 0.3 | 0.3 | 0.5 | | eva |
| `eva_torso` | EVA torso (life support) | torso | vest | ✓ | 1 | 0.8 | 0.3 | 0.2 | 0.5 | `EVA_O2` | eva |
| `eva_legs` | EVA leggings | legs | vest | ✓ | 0.92 | 1 | 0.3 | 0.2 | 0.5 | | eva |
| `eva_boots` | EVA boots | feet | vest | ✓ | 0.925 | 1 | 0.3 | 0.2 | 0.5 | | eva |

- **Products:** walking 0.92 × 0.925 = **0.851**; work 0.875 × 0.8 = **0.70**.
- **Dressing:** four pieces at 0.5 s each = 2 s, the same as today's `SUIT_DON_S`.

---

## 4. Rules, step by step

### 4.1 Body sections

**Today the game has no sections.** The body is only the part tree in `body.ts`. Vacuum hurts three fixed parts (lungs, eyes, torso) whenever a crew member has no suit. This plan adds the sections in phase E1. Nothing uses them until E2.

Every body part is assigned to one section. It is a static table in `items.ts`, built from `PARTS`, so adding a part means adding it there too. A test checks that no part is left out.

Each part is also marked **surface** or **inner**. Surface parts take vacuum damage when their section is open (§4.6). Inner parts are protected by the body around them.

| Section | Surface parts (hurt by vacuum when open) | Inner parts |
|---|---|---|
| head | head, neck, eyes, ears, nose, jaw | skull, brain, tongue |
| torso | torso, shoulders, arms, hands, fingers | ribcage, spine, heart, liver, stomach, lungs, kidneys |
| legs | leg_l, leg_r | |
| feet | foot_l, foot_r, all toes | |

- **Lungs** belong to the torso for **damage** (debris, burns). For **vacuum** they count with the head, because they are hurt by breathing vacuum, and breathing goes through the head.
- Hands are in the torso section. There are no gloves in this framework; a fifth section would be the place for them if ever needed (§8).

### 4.2 Item definitions (`src/sim/items.ts`, a registry like `MACHINES`)

```ts
type Section = 'head' | 'torso' | 'legs' | 'feet';
type Layer = 'skin' | 'vest' | 'shell';
type DamageKind = 'vacuum' | 'burn' | 'debris' | 'other';   // = InjuryCause

interface ItemDef {
  id: string;                 // 'eva_helmet'
  name: string;               // 'EVA helmet'
  short: string;              // 'Helmet', for the 72 px slot cell
  layer: Layer;
  covers: Section[];          // usually one; a duster could cover ['torso', 'legs']
  color: string;              // the map and slot swatch colour
  // Effects while worn (each defaults to neutral)
  walk?: number;              // × walking speed (1 = none)
  work?: number;              // × work speed
  protect?: Partial<Record<DamageKind, number>>;   // 0..1 share of that damage it absorbs, per covered section
  seals?: boolean;            // vacuum seal for the covered sections (EVA)
  insulation?: number;        // per covered section; INERT until a temperature system exists (§8)
  air?: number;               // O2 capacity (only the EVA torso today)
  // Handling
  dressS?: number;            // sim s to put on or take off
  wearPerDay?: number;        // condition lost per game day worn (default 0)
  tags: string[];             // 'eva', 'armor', 'warm', 'decorative' ... used by kits and storage filters
  situational?: string;       // kit id; worn only while that kit is needed (EVA: 'vacuum')
  hidden?: boolean;           // test-only items: never offered in the interface
}
```

**Validation** runs at load and in a test:
- `covers` is not empty.
- No two sections are repeated.
- Every number is in range.
- A def with `air` also `covers` the torso.

### 4.3 Item instances, slots, saving

```ts
interface Item { uid: number; def: string; condition: number; air?: number; heldFor?: number /* crew id, §4.8 */ }
type SlotKey = `${Section}.${Layer}`;          // 'torso.vest'
CrewMember.equipment: Partial<Record<SlotKey, number /* uid */>>;
Roster.items: Record<number, Item>;            // every item in the game, by uid
Roster.itemNext: number;
Roster.storage: Record<string /* machine anchor */, number[] /* uids */>;   // replaces lockers
Corpse.equipment: Partial<Record<SlotKey, number>>;   // a dead crew member keeps what they wore
```

- **Multi-section items:** an item covering two sections occupies the same layer in **both** slot keys, with the same uid. Taking it off frees both.
- **One place at a time:** every item is in exactly one place: worn, in a storage, on a corpse, or carried during a relocation. A test checks this after every step in the harness.
- **Items move by uid.** Nothing is copied.

**Save:** `SHIP_VERSION` 20 → 21. Migration from v20:
- **A worn suit** `{ air }` becomes four new items: `eva_helmet`, `eva_torso` with `air`, `eva_legs` and `eva_boots`, all at condition 1, put into the four `*.vest` slots.
- **Each suit in a locker** becomes the same four items in that locker's storage.
- Air is kept in units. An old full suit (180) is 50 % of the new 360.

### 4.4 Gear stats: what wearing does

`gearStats(c)` is computed from the worn items and cached on the crew member until the equipment or an item's condition crosses a threshold. It returns:

```ts
interface GearStats {
  walk: number;                                   // product of walk factors
  work: number;                                   // product of work factors
  sealed: Record<Section, boolean>;               // an item with `seals` and condition ≥ EVA_SEAL_MIN on that section
  fullySealed: boolean;                           // all four sealed
  airItem: number | null;                         // uid of the worn item with air, if the head is sealed too
  air: number; airMax: number;
  insulation: Record<Section, number>;            // summed; inert for now
}
```

**Where they apply:**

| Effect | Rule | Replaces |
|---|---|---|
| Walking | `capacities.moving × walk` | `isSuited ? SUIT_WALK_FACTOR : 1` |
| Work | `skillSpeed × painSpeed × work` | `isSuited ? SUIT_WORK_FACTOR : 1` |
| Breathing from the suit | only if `airItem !== null && air > 0`. A helmet without the torso pack, or a torso pack without a helmet, gives no air. | `isSuited` in `breathe` |
| Bad air (suffocation, poisoning) | ignored while breathing from the suit | `suited ? 0 : …` |
| Decompression | §4.6 | `sev > 0 && !suited` |
| Path rules (`Walkable.suited`) | `fullySealed && air > 0` | `isSuited` |
| The map's helmet ring | head sealed | `suited` |

**Condition and effects:**
- Walk and work factors do **not** depend on condition: a worn-out boot is still heavy.
- Protection does: an item protects `protect × condition`.
- Seals are on or off at `EVA_SEAL_MIN`.

### 4.5 Damage through the layers (`injureWorn`)

`injureWorn(c, part, amount, kind)`:
1. Section `s` = the part's section (§4.1).
2. **For each layer from the outside in** (shell → vest → skin), if an item is worn in `s.layer`:
   1. `p = (def.protect[kind] ?? 0) × item.condition`
   2. `absorbed = amount × p`
   3. `item.condition −= absorbed × ITEM_WEAR_PER_DAMAGE` (at most down to 0)
   4. `amount −= absorbed`.
3. `injure(c.body, part, amount, kind)` with what is left.
4. **An item at condition 0 is destroyed:** removed from the slot and from `items`, with a log entry (§6).

So layers **multiply**: armour 0.5 over a jacket 0.2 lets through 0.5 × 0.8 = 40 %. The outer layer wears out first, which gives shell armour its role: it takes the hits so the vest doesn't have to.

**Callers that change:**
- **Debris** (`events.ts`) and **burns** (`fire.ts`) call `injureWorn` instead of `injure`.
- **Vacuum** has its own rule (§4.6) and doesn't use protection percentages.
- **`'other'`** (debug) goes through as well, but no item protects against it.

### 4.6 Vacuum and partial EVA

This replaces the decompression block in `needsAndConditions`.

1. `sev` = the room's vacuum severity (unchanged).
2. `open = Σ VACUUM_SHARE[s]` over the sections that are **not** sealed.
   - A full set gives 0. No helmet gives 0.5. Only the boots missing gives 0.1.
3. **If `sev > 0 && open > 0`:**
   - `decompression += DECOMP_PER_S × sev × open × dt`
   - **Injuries, spread over each unsealed section:** every **surface** part of that section (§4.1 table) takes `VACUUM_SURFACE_PER_S × sev × dt`, cause `vacuum`.
   - **Two parts take more:** the eyes take `VACUUM_EYES_PER_S` instead of the surface rate, and the lungs take `VACUUM_LUNGS_PER_S`. Both apply only while the **head** is unsealed.
   - **Inner parts** take no vacuum damage.
   - **Otherwise** decompression recovers (unchanged).

   **Example,** no helmet: the head, neck, ears, nose and jaw each lose 0.01 per s, the eyes 0.02 and the lungs 0.04. The torso, arms, legs and feet are untouched.

   **Compared with today**, a crew member with nothing on gets hurt on about 30 parts instead of 5: every finger, every toe, the ears, the nose. Each part takes the same low rate as today's torso. The Physiology tab lists all of them, with "vacuum" as the cause.
4. **Air:** while breathing from the suit, `air` falls by the normal breathing use. With `EVA_O2` = 360, that is 3 game days (180 sim s) at effort 1.
5. **Full set with air left:** nothing happens to the wearer in vacuum. That's the "survivable for a few days" rule.
6. **Full set, air empty:** the wearer can't breathe. Suffocation rises at the vacuum rate: `sev` counts as `bad = 1` for someone whose suit is sealed but empty. The phase 6 rule "return before 25 %" normally prevents this.

**Timings with this rule** at 1×, sudden vacuum (sev 1), from 0 decompression:

| Missing | open | Passes out (0.5) | Dies (1.0) |
|---|---|---|---|
| everything | 1.0 | 4 s | 8 s (as today) |
| helmet | 0.5 | 8 s | 16 s |
| torso | 0.3 | 13 s | 27 s |
| one of legs/boots | 0.1 | 40 s | 80 s |

**Why it matters:** a crew member with a cracked boot (below `EVA_SEAL_MIN`) has time to get out, and the log tells you why they were hurt (§6).

### 4.7 Storage

**A machine property** in `MACHINES`:

```ts
storage?: {
  slots: number;
  accepts: string[];       // tags; [] = anything wearable
  refillsAir?: boolean;    // refills worn-out air items from the O2 network (today's locker rule)
  repairsPerDay?: number;  // condition per game day for items inside, while powered
};
```

| Machine | Slots | Accepts | Refills air | Repairs | New? |
|---|---|---|---|---|---|
| `anzugspind` Suit locker | 8 | `eva` | ✓ | 0.2/day | changed (was 2 suits) |
| `kleiderschrank` Wardrobe | 16 | anything | | | **new**: 1 square, 0 MW, no room type, colour `#b89a6a`, short "Wardrobe" |

**Rules:**
- **Accepts** applies to **stocking**: putting an item away when it's free. A displaced everyday item may go into **any** storage it was swapped from, as a held item (§4.8).
- **Refilling and repairing** each step, for each item in a working storage (powered, condition > `BROKEN_AT`):
  - The air refill is today's rule, per item with `air` below its max.
  - `condition = min(1, condition + repairsPerDay × dt / DAY_SECONDS)`.
- **A new suit locker** starts with two full EVA sets (8 items), as today.
- **A new Wardrobe** starts empty.
- **Deconstructing a storage machine** loses what's inside. The order tooltip says "Removes 6 items." That's today's rule for suits. A relocation carries the items (`Carried.items`).

### 4.8 Dressing: outfits and kits

There are two ways an item ends up worn.

**Everyday outfit** (set by the captain, saved per crew member):

```ts
CrewMember.outfit: Partial<Record<SlotKey, string /* def id */ | 'none'>>;   // missing key = "don't care"
```

- **Default:** empty (don't care), so today's crew wear nothing but situational kits.
- **Each `OUTFIT_CHECK_S`,** an idle crew member (who would otherwise wander) compares their slots with the outfit. On the first mismatch:
  1. **Wanted def, not worn:** find the nearest reachable storage holding a free item of that def (best condition first). Walk, take it, and put it on (`dressS`).
     - If something else is in that slot, it is taken off first and stocked in the same storage, if it fits. Otherwise it goes to the nearest storage that accepts it. If none does, the swap is skipped.
  2. **`'none'`, but something is worn:** take it off and stock it (same rule).
- **Dressing has the lowest priority:** after needs, the sickbay and jobs. It's a reason to wander toward a wardrobe, not a job that blocks work.

**Situational kits** (in code, not set by the player):

```ts
interface Kit {
  id: string;                                  // 'vacuum'
  tag: string;                                 // items to use: 'eva'
  sections: Section[];                         // all four for vacuum
  needed: (ship, sim, c, target) => boolean;   // target = the job's or order's stand triangle
  minAir?: number;                             // share: an air item must have at least this (SUIT_START_MIN = 0.5)
  returnAt?: number;                           // share: return to refill below this (SUIT_RETURN_AT = 0.25)
}
const KITS: Kit[] = [{ id: 'vacuum', tag: 'eva', sections: [...SECTIONS], needed: targetUnsafe, minAir: 0.5, returnAt: 0.25 }];
```

1. **Picking a job** (replaces `suitMode` 'don'). For a job or order where some kit's `needed` is true:
   - The crew member must wear **one item with the kit's tag in each of its sections**, in good enough condition (seal ok), and the air rule met.
   - If not, find the nearest reachable storage that holds the **missing pieces**. It must hold all the missing ones in one storage, so crew don't walk to two lockers.
   - **Dress there:**
     - Each kit piece goes into its own slot.
     - What it displaces (an everyday jacket in `torso.vest`) is taken off and put into the slot the kit piece came from, marked `heldFor = c.id`.
     - Held items don't count against `accepts`, and other crew don't take them.
   - **No storage has them:** the job waits, with today's "Needs an EVA suit: none free" entry, generalised: "Needs {kit name}: none free."
2. **Returning** (replaces 'doff'). When no kit is needed (idle, in a safe room, no held job needing it):
   - Walk to the storage holding the items `heldFor` this crew member, or else the nearest that accepts the kit pieces.
   - Take the kit off, stock it, and put the held items back on.
3. **Refilling** (replaces 'refill'): unchanged, applied to the worn air item.
4. **Going to sleep:** today's rule ("return the suit first if a locker is within `SUIT_SLEEP_RANGE`") applies to every situational item.

**Dressing time:** each item's `dressS`, one after another. The action is `{ kind: 'dress'; storage; queue: { uid, on: boolean }[]; done }`, which replaces `{ kind: 'suit' }`.

### 4.9 Corpses and gear

- **A dead crew member** keeps what they wore, in `Corpse.equipment`.
- **New job `recover`:**
  - Added when a corpse wears any item with a tag in `RECOVER_TAGS` (default `['eva']`) and a storage that accepts it exists.
  - Skill: none. Default priority 3.
  - **Stage 0:** walk to the corpse, work `RECOVER_WORK_S`.
  - **Stage 1:** carry the items to the storage (the `Carried` case `{ kind: 'items', uids }`) and stock them.
  - The corpse is otherwise untouched.
- **Bury and jettison** jobs wait for a pending `recover` job on the same corpse.
- **Whatever is still on a corpse** when it's buried or jettisoned is lost. The log counts it.
- **A corpse in a vacuum room:** the recover job needs the vacuum kit, like any job there.

### 4.10 Adding an item later (the checklist this framework must make true)

To add, for example, "auxiliary plate armour":
1. Add one `ItemDef` to `ITEMS` in `items.ts`: shell, torso, walk 0.7, protect debris 0.6, tags `['armor']`.
2. Optional: a kit in `KITS`, if it should be put on by itself in a situation (for example `alert`, once an alert level exists).
3. Optional: a storage tag. A Wardrobe accepts anything already.
4. Optional: a sprite accent colour (`color`).
5. **Nothing else.** No other file changes: no switch on item ids anywhere outside `items.ts`.

Where items **come from** (production, crafting, salvage) is out of scope. The framework gives one entry point, `spawnItem(sim, defId, storageAnchor)`, used by the new-game setup, by debug, and by future production.

---

## 5. Edge cases

| Situation | Behaviour |
|---|---|
| A two-section item (duster: torso + legs) while jeans are worn in `legs.vest` | Both the jacket (torso.vest) and the jeans are taken off first |
| A kit piece and a held item in the same storage, the storage is full | The held item uses the kit piece's freed slot, so it always fits |
| A storage with held items for a crew member is deconstructed | The held items are lost. Log: "{name}'s {item} was lost with the {machine}." |
| A held-for crew member dies | `heldFor` is cleared. The items become free stock. |
| Helmet worn, torso pack not | Head sealed, but no air: `airItem` is null. In vacuum, decompression comes through the torso, legs and feet (0.5), and the wearer suffocates from the empty helmet. The kit rules never produce this; only damage (an item destroyed) or debug can. |
| An EVA piece drops below `EVA_SEAL_MIN` while in vacuum | It stops sealing at once. The log says which (§6). Crew with an unsealed section count as **not suited** for the path rules, so they head out (phase 5 flee rule). |
| An outfit names a def nobody has | The check fails quietly. The Gear tab shows "none on board" next to it. |
| Two crew want the last item of a def | The first to decide reserves it (the same reservation as suits today) |
| An old save with a crew member mid-`suit` action | The action is dropped. The crew member decides again. |

---

## 6. Interface

All colours and sizes come from the [style guide](SM6/00-style-guide.md).

### 6.1 Crew panel: new tab "Gear"

**Tab order:** Physiology, Needs, **Gear**, Jobs.

**The slot grid** at the top of the tab, 264 px wide:
- **Header row:** an empty 48 px corner, then the column titles "Skin", "Vest", "Shell" (Small, `--dim`, centred), each 72 px.
- **Four rows,** top to bottom: Head, Torso, Legs, Feet.
  - Row label: Small, `--dim`, left, 48 px.
  - Row height: 40 px. 4 px gap between cells.
- **Filled cell:** `--panel-raised`, radius 4, 1 px `--line` border.
  - A 6 px colour swatch on the left edge in the item's `color`.
  - The item's `short` in Base text.
  - A 3 px condition bar along the bottom: `--ok` ≥ 70 %, `--warn` ≥ 30 %, `--danger` below.
  - EVA pieces with a working seal show a small `suit` icon (10 px, `--acc`) top-right. A leaking one shows it in `--danger`, crossed.
- **Empty cell:** dashed 1 px `--line-soft` border, a centred "—" in `--dim`.
- **Multi-section items:** one cell spanning the rows they cover.
- **Hover:** a tooltip with the full name, condition %, effects, and "Held in {storage} while the kit is worn" for held items.
- **Click:** opens the slot popover (§6.2).

**Under the grid,** a "Wearing" summary as a two-column table (Small):
- Walking ×0.85
- Work ×0.70
- Vacuum: "sealed" (4/4, `--ok`), "partly sealed 3/4: feet open" (`--warn`) or "not sealed" (`--dim`)
- Air: 72 % (only with an air item; bar like Needs)
- Protection: one line per damage kind that any worn item protects against, e.g. "Burns: torso 30 %, legs 30 %…". It shows the combined layers (§4.5).

**Under that:** "Outfit" with a short line: "Everyday outfit: 3 slots set." and a button **"Edit outfit"** that shows the selects in the grid (§6.2).

### 6.2 Slot popover (anchored to the clicked cell)

- **Width:** 220 px. Style: `--panel-solid`, the card style.
- **Content:**
  - The worn item, if any: name (Base 600), condition, effects as rows.
  - **"Everyday choice"**: a select listing:
    - "Don't care"
    - "Nothing"
    - every non-hidden, non-situational def that fits this slot, with the count on board in brackets: "Work jacket (3 on board)".
  - Situational slots that are in use show "Worn for {kit name}" instead, and the select is disabled.
- Changing the select writes `outfit`. That is a captain's order, not undoable (like priorities).

### 6.3 Info panel: storage machines

Replaces today's "Suits: 2 of 2 (100 %, 64 %)":
- A row "Holds 7 of 8".
- A compact list grouped by def: "EVA helmet ×2, EVA torso ×2 (100 %, 64 % air), …".
- Held items: "Work jacket (held for Mara)".
- Leaking EVA pieces in `--danger`.

### 6.4 Map

- **The crew figure's body colour** is the `color` of the item in `torso.vest`, otherwise `torso.skin`, otherwise today's colour.
- **A shell item on the torso** draws a 1 px outline in its `color` around the figure.
- **The helmet ring** (today's suit ring) is drawn when the head is sealed. It is `--warn` and blinking below `returnAt`, as today. Any unsealed EVA section while in a vacuum room makes the ring `--danger`.

### 6.5 Debug (behind the debug toggle)

On the Gear tab:
- a select of all item defs, including hidden ones, plus **"Give"**: the item goes into the crew member's slot, displacing into the nearest storage or deleting
- **"Damage worn item"**: −0.3 condition on a random worn item.

---

## 7. Log entries

| When | sev | cat | title | text |
|---|---|---|---|---|
| An item is destroyed while worn | warn | crew | {item} destroyed | {name}'s {item} was destroyed. |
| An EVA piece stops sealing while worn | danger | crew | Suit leaking | {name}'s {item} is leaking. Their {section} is not sealed. |
| A kit is missing | warn | job | No free {kit} | {job} in the {room} waits: needs {kit name}, none free. (replaces "No EVA suit") |
| Gear recovered | info | crew | Gear recovered | {rescuer} recovered {n} item(s) from {name}'s body. |
| Gear lost with a corpse or a machine | info | system | Gear lost | {n} item(s) were lost with {name's body / the {machine}}. |

The phase 6 entries ("suit low", "puts on a suit", "returns the suit") keep their texts, now written per kit: "{name} puts on the EVA set." / "…returns the EVA set."

---

## 8. Not in this plan (and where it would go)

| Thing | Why not now | Hook it would use |
|---|---|---|
| New clothes and armour content | You asked for the framework only | `ITEMS` (§4.10) |
| **Insulation having an effect** | There is no temperature in the simulation. The snow overlay's insulation would do nothing yet. | `GearStats.insulation`, read by a future temperature rule |
| Defence against combat damage | There are no attacks. Debris and burns are the only physical damage. Plate armour would protect against debris only. | add `DamageKind`s; `injureWorn` handles them unchanged |
| Making items (crafting, a workbench) | It is production, not the framework | `spawnItem` |
| Gloves and hands as a section | You named four sections | one more entry in `SECTIONS` and in the part table |
| Mood or comfort from clothing (decorative cloak, cape, scarf) | There is no mood system | a `comfort` field on `ItemDef`, read by a future mood rule |
| Kits other than vacuum (alert → armour, fire → fire gear) | No alert level, and no fire gear content | one entry in `KITS` each |

---

## 9. Phases

Each phase is its own branch and leaves the game fully playable.

| # | Branch | What | Behaviour change | Save |
|---|---|---|---|---|
| **E1** | `eq-e1-model` | `items.ts`: sections, layers, the part table, `ItemDef`, the four EVA defs, instances, slots, `gearStats`, storage on machines, the suit locker as storage. `suit` is replaced by `equipment`, and every `isSuited` / `SUIT_*` use goes through `gearStats`. Migration v20 → 21. | **None**, except the air capacity: 180 → 360 (3 days). With the full set, every factor matches today's. | 21 |
| **E2** | `eq-e2-damage` | `injureWorn` and the layers, item condition and wear, item destruction, partial seals and `VACUUM_SHARE`, storage repair | Debris and burns are softened by EVA pieces. Damaged EVA can leak. | (no new fields) |
| **E3** | `eq-e3-dressing` | Kits (`KITS`, the vacuum kit), the `dress` action and queue, held items, the everyday outfit and idle check, the Wardrobe, the recover job | EVA is now 4 pieces taken and returned one by one, 2 s total as today. Outfits do nothing until there are items to choose from. | 22 (outfit, heldFor, corpse equipment) |
| **E4** | `eq-e4-ui` | Gear tab, slot popover, storage info, map colours and outline, debug give and damage | | |
| **E5** | `eq-e5-proof` | Test-only items (§10, check 8) and the "add an item" checklist in `docs/Crew mechanics.md` | | |

**Order:** E1 → E2 → E3 → E4 → E5. E2 and E3 don't depend on each other and could swap, but E4 needs both.

**Files touched across the phases:**
- `src/sim/items.ts` (new)
- `src/sim/crew.ts`, `src/sim/body.ts` (part → section), `src/sim/fire.ts`, `src/sim/events.ts`
- `src/sim/jobs.ts` (recover, `Carried.items`), `src/sim/machines.ts` (storage, `kleiderschrank`), `src/sim/ship.ts` (save), `src/sim/constants.ts`
- `src/main.ts` (Gear tab, info panel), `src/view/renderer.ts`, `src/view/sprites/kleiderschrank.svg` (new)
- `tests/items.test.ts` (new), `tests/suits.test.ts` (rewritten against the EVA set)

---

## 10. Acceptance checks

1. **E1:** every existing suit test passes, rewritten to use the EVA set: same walk and work factors, same don and doff time, same path rules. The harness gives 0 deaths with no events, as before.
2. **E1:** a v20 save with one crew member suited and a locker with one suit loads as 4 worn EVA items plus 4 stored ones, air kept.
3. **E1:** the part table covers every part in `PARTS` exactly once, and each part is marked surface or inner.
4. **E2:** debris of 0.3 on the torso of a crew member in the EVA torso: 0.24 reaches the body, and the item loses 0.12 condition.
5. **E2:** EVA without boots in vacuum: decompression rises at 0.0125/s. Both feet and all ten toes lose 0.01 per s. No other part is injured.
   - **Also:** with nothing on, every surface part of every section is injured, and no inner part is.
6. **E2:** an EVA piece damaged to 0.25 stops sealing. A crew member in vacuum gets the "leaking" entry and flees.
7. **E3:** a vacuum repair job, with a crew member wearing an everyday jacket (test item):
   - the jacket ends up held in the suit locker
   - the EVA set goes on and the repair is done
   - the EVA set comes off and the jacket goes back on
   - the locker holds the EVA set again.
8. **E5:** three test-only items, `test_plate` (shell torso, walk 0.7, debris 0.6), `test_snow_trousers` (shell legs, walk 0.85, insulation 1) and `test_cloak` (shell torso, decorative), are added by **only** adding defs. A test wears each and checks the stats, which proves §4.10.
9. **Invariant** (harness, all phases): every item uid is in exactly one place, every step.

---

## 11. Defaults chosen (review these)

1. **3 game days of EVA air** (360 units). That's what "survivable for a few days" means here, and it doubles today's 90 sim s. It also doubles the O₂ a full refill takes from the tanks. If that's too generous, `EVA_AIR_DAYS` is the one number to change.
2. **The air sits in the EVA torso piece,** and it needs the helmet to breathe from. Neither piece alone gives air.
3. **Partial EVA protects partly** (`VACUUM_SHARE`, head 50 %). Crew still only **choose** to enter vacuum in the full set.
4. **Vacuum damage spreads over every surface part of an open section,** at 0.01 per s each. The eyes take 0.02 and the lungs 0.04. Inner parts aren't hurt.
   - Unsuited crew will show many small vacuum injuries instead of a few big ones.
   - If fingers and toes are lost too easily, lower `VACUUM_SURFACE_PER_S`.
5. **Protection multiplies through the layers,** and the outer layer wears first.
6. **Walk and work penalties don't shrink with damage;** protection does.
7. **The suit locker grows to 8 slots** (two full sets, as today), and keeps refilling and now also repairs.
8. **A Wardrobe is added** as a general storage, although no everyday items exist yet. It's part of the framework, not content.
9. **Displaced clothes wait in the kit's storage** ("held for"), so a crew member gets their jacket back after EVA work.
10. **The everyday outfit** defaults to "don't care" and is set per crew member, not as shared outfit policies. Policies (RimWorld's outfit lists) could come later and would write the same `outfit` field.
11. **Recovering gear from corpses** is automatic for EVA pieces only.
