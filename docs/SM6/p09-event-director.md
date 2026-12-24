# SM6 · Phase 9 · Event director and five events

Branch: `sm6-p9-events`. Style and conventions: [00-style-guide.md](00-style-guide.md).

## 1. Goal and done-when

Things start to happen to the ship, paced so that a run has a rhythm: quiet start, rising pressure, gaps to recover. Fire is phase 10. This phase builds the director and:
- micrometeorite (hull breach)
- cable damage
- reactor fluctuation
- algae die-off
- clogged filter.

**Done when:**
1. A seeded 30-day harness run on Normal produces between 10 and 25 events, none on day 1, and never two within the minimum gap.
2. The untouched example ship (no player input, default priorities) survives 30 days on **Calm** with 0 deaths in at least 9 of 10 seeds.
3. Every event can be fired from the debug menu.

## 2. Parameters

### Director

| Name | Calm | Normal | Hard | Unit |
|---|---|---|---|---|
| `DAY_BUDGET` | 1.5 | 3 | 5 | points gained per game day |
| `BUDGET_CAP` | 4.5 | 9 | 15 | points (3 days' worth) |
| `MIN_GAP_S` | 30 | 20 | 12 | sim s between two events (= 12 / 8 / 4.8 game hours) |
| `QUIET_DAYS` | 2 | 1 | 1 | game days at the start with no events |
| `SMALL_DAYS` | 4 | 3 | 2 | game days (after the quiet ones) with events of cost ≤ 1 only |
| `FIRE_CHANCE_PER_CHECK` | 0.25 | 0.35 | 0.5 | chance an event happens at a check, when one is affordable |

| Name | Value | Unit |
|---|---|---|
| `DIRECTOR_CHECK_S` | 5 | sim s (2 game hours) between checks |

### Events

| Event id | Cost | Weight | Eligible when |
|---|---|---|---|
| `meteor` | 2 | 3 | a plated outer edge without a breach exists |
| `cable` | 1 | 3 | an intact cable exists |
| `reactor` | 2 | 2 | a working reactor (Active, powered or supplying, condition > `BROKEN_AT`), and no reactor event active |
| `dieoff` | 2 | 2 | an algae tank with culture > 0.5 |
| `filter` | 1 | 2 | an Active recycler with condition > 0.3 |
| `fire` (phase 10) | 3 | 1 (0 before day 5) | see phase 10 |

### Event details

| Name | Value | Unit |
|---|---|---|
| `METEOR_EXTRA` | +1 with chance 0.4, +1 more with chance 0.15 | breaches (1 to 3) |
| `METEOR_SPREAD` | 3 | squares: extra breaches within this distance of the first |
| `SHRAPNEL_RADIUS` | 2 | squares from a breach edge's middle |
| `SHRAPNEL_CHANCE` | 0.5 | per crew member in the radius |
| `SHRAPNEL_DAMAGE` | 0.1 to 0.3 | health on one random outer part, cause `debris` |
| `METEOR_MACHINE_CHANCE` | 0.3 | |
| `METEOR_MACHINE_DAMAGE` | 0.3 to 0.6 | condition, on one machine within 2 squares of the first breach |
| `CABLE_COUNT` | 1 to 4 (uniform) | cables cut |
| `CABLE_SPREAD` | 3 | squares |
| `REACTOR_FACTOR` | 0.4 to 0.7 | supply × |
| `REACTOR_DURATION` | 5 to 15 | sim s (2 to 6 game hours) |
| `WORK_S.stabilize` | 4 | sim s at level 0, repair skill |
| `STABILIZE_CUT` | 0.5 | share of the remaining duration removed by stabilizing |
| `FILTER_CONDITION` | 0.15 | condition the recycler is set to (broken) |

## 3. Data and save format

**Roster** (saved), `director`:

```ts
interface DirectorState {
  difficulty: 'calm' | 'normal' | 'hard';
  enabled: boolean;            // false in a plain build sandbox (see phase 11)
  budget: number;
  nextCheck: number;           // sim time
  lastEventAt: number;         // sim time, -Infinity at start
  history: { t: number; id: EventId; room?: string }[];   // all events of the run
  active: { id: 'reactor'; anchor: string; until: number; factor: number }[];
}
```

- `SHIP_VERSION` 17 → 18.
- **Old saves:** `{ difficulty: 'normal', enabled: false, budget: 0, … }`. Loaded old games don't suddenly get events; the new-game dialog (phase 11) turns them on.
- **Until phase 11 exists:** `enabled` is set by a debug toggle "Events: on/off", default **off**.

**Jobs:** `JobKind` gets `'stabilize'` (cell: the reactor anchor). `JOB_SKILL.stabilize` = repair. Default priority 4.

## 4. Rules, step by step

### 4.1 Director (step 11 of the step order, `src/sim/events.ts`)

1. If `!enabled`: return.
2. `budget = min(BUDGET_CAP, budget + DAY_BUDGET × dt / DAY_SECONDS)`.
3. If `time < nextCheck`: return. Otherwise `nextCheck = time + DIRECTOR_CHECK_S`.
4. **Day number** `d = floor(time / DAY_SECONDS) + 1`.
   - If `d ≤ QUIET_DAYS`: return.
   - If `time − lastEventAt < MIN_GAP_S`: return.
5. **Candidates** = events that are eligible, have cost ≤ budget, have cost ≤ 1 if `d ≤ QUIET_DAYS + SMALL_DAYS`, and have weight > 0.
   - If there are none: return.
6. With chance `FIRE_CHANCE_PER_CHECK`: pick one candidate by weight (`sim.rng`), subtract its cost from the budget, run it (§4.2), set `lastEventAt = time`, and push it to `history`.

### 4.2 Events

All random choices use `sim.rng`. Each event writes **one** summary log entry (§7). The per-breach and per-cable log entries from phase 1 are **not** written for event-made damage: those writers take a flag `fromEvent`.

1. **`meteor`:**
   1. First edge: a uniform pick among the plated outer edges without a breach.
   2. Extra breaches: up to 2 (`METEOR_EXTRA`), each a uniform pick among such edges within `METEOR_SPREAD` squares (edge middle to edge middle) of the first.
   3. Add them to `sim.breaches`.
   4. **Shrapnel:** for each living crew member within `SHRAPNEL_RADIUS` of any of the breaches' middles, with chance `SHRAPNEL_CHANCE`: `injure` one random part from `OUTER_PARTS` by a uniform value in `SHRAPNEL_DAMAGE`, cause `debris`.
   5. With chance `METEOR_MACHINE_CHANCE`: one random machine whose box centre is within 2 squares of the first breach loses a uniform `METEOR_MACHINE_DAMAGE` of condition.
   6. A burst of breach particles on each new breach (renderer, from the `history` entry and `sim.breaches`).
2. **`cable`:**
   1. A uniform pick among intact cables.
   2. Cut `CABLE_COUNT` cables: that one and the nearest intact ones within `CABLE_SPREAD` squares.
   3. Repair jobs come by themselves (existing `addRepairJobs`).
   4. *(Phase 10: a fire chance at the first cable.)*
3. **`reactor`:**
   1. A uniform pick among working reactors.
   2. Push `{ id: 'reactor', anchor, until: time + duration, factor }`.
   3. **In the power step,** that reactor's supply is × `factor` while `time < until`.
   4. A `stabilize` job is added at the reactor. When it finishes: `until = time + (until − time) × (1 − STABILIZE_CUT)`.
   5. When `time ≥ until`: remove the entry, any unassigned `stabilize` job, and write the end log.
4. **`dieoff`:** a uniform pick among algae tanks with culture > 0.5. Set culture to 0, reason "die-off". The phase 3 reseed job follows.
5. **`filter`:** a uniform pick among eligible recyclers. Set condition to `FILTER_CONDITION`. The phase 3 repair job follows.

### 4.3 Debug menu (behind the debug toggle)

In the top bar, after the debug buttons:
- a select "Event…" listing the 5 events (6 with fire)
- a button "Fire event".
- **Target:**
  - For `meteor`, `cable` and `fire`: if the pointer was last over the ship, the target is the nearest valid edge, cable or machine to the pointer. Otherwise random.
  - The others: random.
- **Debug events** ignore budget, gap and eligibility rules **except** "a valid target exists". They do not use budget.
- The existing "Breach" and "Cut cable" debug buttons stay. They now call the same event code with `fromEvent = false`, which keeps the single log entries.

**Toggle "Events: on/off"** (debug, until phase 11): sets `director.enabled`.

## 5. Edge cases

| Situation | Behaviour |
|---|---|
| A reactor event on a reactor that breaks during it | The event keeps running until `until`. It does nothing while the reactor is broken (supply already 0). |
| Two reactors | The event hits one. The other is unaffected. |
| The director's budget is full and nothing is eligible | The budget stays at the cap |
| Paused game | No checks: checks follow sim time |
| Load a save mid-event | `active` is saved, so the event continues |
| Speed 15× | Checks happen on sim time, so the events per game day stay the same |

## 6. Interface

### 6.1 Map

- **Breach particles:** on each new breach from an event, 12 particles (2 px, white to `--vacuum`) fly outward from the edge middle into space for 1.5 sim s. They are drawn in screen-size pixels.
- **Reactor fluctuation:** the reactor's core glow (M5.6) flickers. Its brightness is multiplied by a random value between `factor` and 1, changing every 0.15 sim s, for the event's duration. The machine gets the badge `alert` (`--warn`).

### 6.2 Info panel

- **Reactor row** while fluctuating: "Output 62 % for 2 more game hours." Then "(stabilized)" after the job finishes.
- **Ship section:** "Events: Normal · 7 so far". "Off" when the director is disabled.

### 6.3 Resource bar

The power item's tooltip adds "Reactor fluctuating: −38 %." while active.

## 7. Log entries

All event entries use `cat: 'event'`.

| Event | sev | title | text |
|---|---|---|---|
| meteor | danger | Micrometeorite strike | Micrometeorites hit the {room}: {n} breach(es). Air is escaping. |
| meteor shrapnel | warn | {name} hit | {name} was hit by debris ({part}). |
| meteor machine hit | warn | {machine} damaged | Debris damaged the {machine} ({pct} left). |
| cable | warn | Cable damage | {n} cable(s) were damaged in the {room}. |
| reactor start | danger | Reactor fluctuation | The reactor's output dropped to {pct} for about {h} hours. |
| reactor stabilized | info | Reactor stabilized | {name} stabilized the reactor. |
| reactor end | info | Reactor stable | The reactor is back at full output. |
| dieoff | danger | Algae die-off | The algae culture in the {room} died. Reseeding needs 5 biomass. |
| filter | warn | Clogged filter | The recycler's filter clogged: it stopped and needs a repair. |

## 8. Files

- `src/sim/events.ts` (new: director, events, debug firing)
- `src/sim/world.ts` (director call, reactor factor in power, `fromEvent` flags)
- `src/sim/jobs.ts` (`stabilize`), `src/sim/ship.ts` (save v18)
- `src/main.ts`, `index.html` (debug menu, events toggle, info rows)
- `src/view/renderer.ts` (particles, reactor flicker)
- `tests/events.test.ts` (new), `tests/harness.ts` (`events: true`, `difficulty`)

## 9. Acceptance checks

1. **Unit:** the director with a fixed seed: no events on day 1, only cost-1 events on days 2–3 (Normal), and gaps ≥ 20 s.
2. **Unit:** each event's effect:
   - meteor: 1–3 new breaches, all plated edges
   - cable: 1–4 cut
   - reactor: supply × factor, then restored
   - dieoff: culture 0
   - filter: condition 0.15.
3. **Unit:** a stabilize job halves the remaining duration.
4. **Harness:** `runShip({ events: true, difficulty: 'normal', seed })` for seeds 1–10. 10 to 25 events each. Print deaths per seed; this is the balance check, not a pass/fail yet.
5. **Harness:** Calm, seeds 1–10: 0 deaths in at least 9.
6. **Manual:** debug-fire each event with the pointer over a room. Each produces its log entry, alert (for danger) and visuals.

## 10. Defaults chosen

- The director spends a budget, RimWorld-style but simple. No storyteller personalities in SM6.
- The first day is always quiet, and the next 2–4 days only bring small events.
- Reactor fluctuations are shortened by a crew job, not ended by one.

## As built (phase 9, sim only)

Built (`src/sim/events.ts`, `director` in the roster, format 18): the director with the difficulty tuning, the five events (meteor, cable, reactor, dieoff, filter), the reactor factor in the power step, the stabilize job (cell: the reactor; it halves the rest of the fluctuation), and `fireEvent` for a debug menu. Each event writes one summary log entry; the events mark their breaches and cuts as already seen, so the per-breach and per-cable entries are not written. Old saves load with the director off. Default: off (`enabled: false`) until phase 11 turns it on for new games.

**Deviation, budget (needs your review; updated in phase 12):** the budgets are set below the spec values. Now: Calm `DAY_BUDGET` 0.375 with cap 3; Normal 0.75 with cap 3.5; Hard 2.5 with cap 7.5 (the spec gives 1.5/4.5, 3/9 and 5/15). The caps were raised so that fire (cost 3) can be afforded. At the spec rate a 30-day Normal run gave about 58 events, above the spec's 10 to 25. The values, the measurements and the reasons are in [balance-log.md](balance-log.md).

**Phase 12 change: saving.** A picked event costing more than the budget now waits (the director saves) and cheap events do not spend the budget meanwhile. The picked event is kept in `want` (saved with the director state, `loadDirector` fills it in for old saves). Before this, cable and filter (cost 1) used up the budget and meteor, reactor, die-off and fire (cost 2 to 3) never happened. With saving, all six events occur.

**Phase 12 change: reactor dip.** The output drop is 60 to 85 % (was 40 to 70 %), for 2 to 6 game hours.

Other details: the meteor makes its first breach, a second with chance 0.4, and a third with chance 0.15 more (only when the second happened); the shrapnel hits one outer part of each living crew member within 2 squares of a breach, with chance 0.5.

Measured with the harness (which grabs ice in reach, as a player would; the spec’s no-input run is not done): Normal 22 events in 30 days on seeds 1 to 10; Calm 10 or 11 events with 0 deaths on all 10 seeds.

Built later: the debug menu (event select, fire button, Events on/off), the breach particles (12 per breach, 1.5 sim s), the reactor flicker with its alert badge, and the reactor row with the hours left and "(stabilized)". Not built: the fire event, which is phase 10. The harness can run the director: `runShip({ events: true, difficulty: 'normal' })`.
