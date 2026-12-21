# SM6 · Phase 4 · Injuries and healing

Branch: `sm6-p4-injuries`. Style and conventions: [00-style-guide.md](00-style-guide.md).

## 1. Goal and done-when

Damage to body parts becomes something that happens, shows, hurts and heals. The sources (vacuum, burns, debris) come in phases 5, 9 and 10. This phase builds the body side and a debug tool to test it.

**Today:** `body.ts` has `PartState.health` (0–1), `damagePart`, and `efficiency` and capacities computed from health. Nothing damages a part in play, and nothing heals.

**Done when:**
1. A part damaged to 0.5 heals back to 1 over time. It heals three times faster on a working med bed.
2. An injured crew member (a part below 0.6) walks to the sickbay by themselves, and leaves when healed enough.
3. Pain lowers consciousness. A heavily injured crew member can pass out from it.
4. The Physiology tab shows each injury with its cause.

## 2. Parameters

| Name | Value | Unit | Where |
|---|---|---|---|
| `HEAL_PER_DAY` | 0.3 | health per game day, outer parts | `body.ts` |
| `HEAL_INTERNAL_FACTOR` | 0.5 | × for internal organs | `body.ts` |
| `MEDBED_HEAL_FACTOR` | 3 | × while being treated on a working med bed | `crew.ts` |
| `INJURY_SEEK` | 0.6 | health: a part below this sends the crew member to the sickbay | `crew.ts` |
| `INJURY_TOTAL_SEEK` | 1.5 | sum of (1 − health) over all parts that also sends them | `crew.ts` |
| `INJURY_LEAVE` | 0.9 | health: they leave the sickbay when every damaged part is at least this | `crew.ts` |
| `PAIN_PER_DAMAGE` | 0.25 | pain per unit of (1 − health), summed over parts | `body.ts` |
| `PAIN_CONSCIOUSNESS` | 0.5 | consciousness × (1 − 0.5 × pain) | `crew.ts` |
| `INTERNAL_PARTS` | heart, liver, stomach, lung_l, lung_r, kidney_l, kidney_r, brain, spine | | `body.ts` |
| `OUTER_PARTS` | torso, head, neck, arm_l, arm_r, hand_l, hand_r, leg_l, leg_r, foot_l, foot_r, eye_l, eye_r, ear_l, ear_r, nose, jaw | (for burns and debris) | `body.ts` |

## 3. Data and save format

**`PartState`** gets `cause?: InjuryCause`, the cause of its last damage:
- `type InjuryCause = 'vacuum' | 'burn' | 'debris' | 'other'`
- It is cleared when the part is back at health 1.

**`body.ts`:**
- `injure(body, part, amount, cause)`: like `damagePart`, and sets `cause`.
- `healStep(body, dt, factor)`: heals every part with `0 < health < 1` and not `missing` by `HEAL_PER_DAY × (internal ? HEAL_INTERNAL_FACTOR : 1) × factor × dt / DAY_SECONDS`.
  - Parts at health 0 do **not** heal: they are destroyed, and stay so until a prosthetic exists.
- `pain(body)`: `min(1, PAIN_PER_DAMAGE × Σ (1 − health))` over parts that are not missing and have health > 0. A destroyed part counts as 1 damage.
- `injured(body)`: true if any part is below `INJURY_SEEK` (and > 0), or the summed damage is at least `INJURY_TOTAL_SEEK`.
- `healedEnough(body)`: every part with health in (0, 1) is ≥ `INJURY_LEAVE`.

**Save:** `cause` is saved with the body (the crew's body is already saved). No version bump is needed: a missing `cause` means none. Bump to 14 anyway, to keep "one bump per phase that adds data" simple.

## 4. Rules, step by step

These go in the crew step, in `needsAndConditions`, after the conditions:

1. **Healing:**
   - `factor = MEDBED_HEAL_FACTOR` if the crew member's action is `treat` **and** they stand on a working med bed triangle (`sickbayCells`, which from phase 3 on also needs condition > `BROKEN_AT`).
   - Otherwise `factor = 1`.
   - Call `healStep(body, dt, factor)`.
   - Healing happens in every state except dead (awake, asleep, unconscious).
2. **Pain into consciousness:** in `consciousness`, multiply by `(1 − PAIN_CONSCIOUSNESS × pain(body))`.
   - With the existing unconscious threshold (0.1), pain alone knocks someone out only together with other losses. That is intended: injuries rarely knock someone out by themselves.
3. **Death:** unchanged (`vitalDestroyed`).

**Decisions** (`decide` in `crew.ts`). The order becomes:
1. **Bad air** (exists).
2. Water, food, rest (exist).
3. **Fever ≥ `FEVER_SEEK`, or `injured(body)`** → the sickbay (the existing fever path, now for both).
   - **Staying:** a crew member on `treat` keeps treating while fever > 0 **or** `!healedEnough(body)`. Then the action ends.
   - **While treated,** rest rises at the bunk rate (`REST_GAIN_BUNK_PER_DAY`), so a long treatment doesn't exhaust them.
4. Jobs (exist).

**Pain and work:** while `pain ≥ 0.5`, work speed × 0.7 (the job and order steps multiply their work rate).

## 5. Edge cases

| Situation | Behaviour |
|---|---|
| No sickbay, or no working med bed | Injured crew don't seek one. They heal at factor 1 while doing other things. |
| More injured crew than med beds | Each walks to the nearest **free** med bed triangle. If none is free, they wait (cooldown `RETRY_S`) and keep working meanwhile. |
| A part damaged to 0 | Destroyed. Paired parts lose their share of the capacity. A vital part → death (existing rule). |
| A part already missing | `injure` on it does nothing |
| A crew member injured while unconscious | They heal while unconscious. Seeking the sickbay waits until they are awake (phase 5 adds rescue). |
| Damage to a child part (hand) when the parent (arm) is destroyed | `injure` does nothing (efficiency is already 0) |

## 6. Interface

### 6.1 Crew panel, Physiology tab

- **Capacities table:** a new row "Pain" with a percentage. Its text is `--warn` from 25 % and `--danger` from 60 %.
- **Body parts table:**
  - It now lists **only parts with health < 1, missing or replaced**, sorted by health (worst first), under a heading "Injuries". If there are none: "No injuries." in Small `--dim`.
  - A toggle button "Show all parts" (Small, link style) switches back to the full list as today.
  - Each injured row:
    - **Left:** the part name, ♥ for vital.
    - **Middle:** the cause as Small `--dim` text ("vacuum", "burn", "debris"), or nothing.
    - **Right:** health %. Colour `--warn` below 100 %, `--danger` at 0 (existing classes `hurt` and `lost`).

### 6.2 Crew panel, Needs tab

The "Now" table shows "Being treated in the sickbay (injuries)" when treating for injuries, and "(fever)" when for fever.

### 6.3 Map

- A crew member with `injured(body)` gets a red cross badge: 8 × 8 px, `--danger`, white 1 px outline, at the top-right of their figure, fixed screen size.
- A crew member being treated is drawn lying down: the figure rotated 90°. This also applies to sleep, if M5.6 doesn't already do it.

### 6.4 Debug (behind the debug toggle)

A Physiology tab button **"Injure (test)"**. It applies 0.4 damage to a random outer part with cause `other`. It is only visible with debug on.

## 7. Log entries

| When | sev | cat | title | text |
|---|---|---|---|---|
| A part is destroyed (health reaches 0) | danger | crew | {name}: {part} lost | {name} lost the {part} ({cause}). |
| A crew member starts treatment for injuries | info | crew | {name} in the sickbay | {name} is being treated for injuries. |
| Fully healed (all parts back to 1 after an injury) | info | crew | {name} healed | {name}'s injuries have healed. |

The injuries themselves are logged by their source (phases 5, 9 and 10), not here, so the cause is in the text.

**Part names** use `partName` from `main.ts` ("Lung (left)"). Move it to `src/ui/format.ts` so the log can use it too.

## 8. Files

- `src/sim/body.ts` (`injure`, `healStep`, `pain`, `injured`, `healedEnough`, part lists)
- `src/sim/crew.ts` (healing, pain, sickbay rules, work speed)
- `src/sim/ship.ts` (save v14)
- `src/main.ts` (Physiology tab, Needs text, debug button), `src/ui/format.ts` (`partName`)
- `src/view/renderer.ts` (badge, lying down)
- `tests/body.test.ts` (extended), `tests/crew.test.ts` (extended)

## 9. Acceptance checks

1. **Unit:** an outer part at 0.4 heals to 1 in 2 game days without a med bed, and in 0.67 game days on one.
2. **Unit:** an internal part at 0.4 heals at half the speed.
3. **Unit:** health 0 doesn't heal.
4. **Unit:** `pain` with two parts at 0.5 = 0.25. Consciousness × 0.875.
5. **Unit:** a crew member with a part at 0.5 walks to the med bed, treats, and leaves at ≥ 0.9.
6. **Unit:** without a working med bed, they don't walk anywhere and still heal.
7. **Harness:** `runShip()` unchanged (0 deaths).
8. **Manual:** with debug "Injure" three times on one crew member, they go to the sickbay, the Physiology tab lists the injuries, and the map shows the cross.

## 10. Defaults chosen

- Injuries heal by themselves, slowly, with no doctor or medicine in SM6. The med bed only speeds it up.
- Destroyed parts never come back (prosthetics stay postponed).
- The Physiology tab shows injuries first and hides healthy parts by default. That's easier to read than 60 rows.
