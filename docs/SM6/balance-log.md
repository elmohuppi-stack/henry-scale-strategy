# SM6 balance log

Every balance change, with the reason and the measurement. Numbers are placeholders until the phase 12 playtest.

## Changes made while building phases 5 to 9

| Date | Change | Reason | Measurement |
|---|---|---|---|
| phase 5 | Decompression `DECOMP_PER_S` 0.125 per sim s; suffocation `SUFFOCATION_PER_S` 0.08 per sim s | Fatal in 8 and 12.5 sim s (about 3 and 5 game hours). The design text says about one hour, which is slower to die | Not tuned against the harness yet. Open for review |
| phase 6 | Suit air 90 sim s; locker refill 18 O2 per sim s from the room air | The crew can work a while outside, then must return | Suit tests only |
| phase 7 | Airlock pump 150 units per sim s, timeout 15 s | Cycle takes a few game minutes, not hours | Airlock tests only |
| phase 8 | Electrolyser power 0 base and 6 MW active (spec 4 and 12); priority 4 (spec 2); draws only while the tanks and water ask for O2 | The example ship makes 120 MW and uses about 113 MW. At 4 and 12 MW the electrolyser was shed every time | Electrolyser tests; harness power check |
| phase 9 | Director budgets at 1/4 of the spec (Calm 0.375, Normal 0.75, Hard 1.25; caps since raised in phase 12 to 3, 3.5 and 7.5; Hard rate since raised to 2.5) | At the spec values a 30-day Normal run gives about 58 events; the spec asks for 10 to 25. At 1/4, Normal gives 22 on every seed 1 to 10 | Normal seeds 1 to 10: 22 events, 0 deaths. Calm seeds 1 to 10: 10 or 11 events, 0 deaths |
| phase 9 | Idle crew search wait 3 sim s (was none) | An idle crew member searched for unreachable jobs every step, which made the 30-day run slow | Harness time: see below |
| phase 9 | Water warning text has no number | The number changed daily and filled the 500-entry log | Log test passes |

## Open

- **Harness timing:** the 30-day test (`tests/harness.test.ts`, 30 s limit) takes 11 to 14 s run alone (noisy on this machine: 10.8 to 14.4 s over three runs). Under full-suite load it took 38 s after a small exact optimisation (hoisted digit lists in `capacities`), down from 51 s. The remaining cost is the job search: idle crew run failed path searches every 3 s, and a flood fill cannot share results because the goal machine is walkable for its own target only. The limit is not changed. Options: a reachability cache keyed to the walk state, or run the harness test without parallel files, or agree a new limit.
- **Calm survival:** the spec asks for 0 deaths in 9 of 10 seeds on Calm over 30 days with no player input. Measured: 0 deaths in 10 of 10 seeds, 10 or 11 events each. The harness grabs ice in reach, as a player would, so this is not the no-input run the spec describes; that run is not done.
- **Crew suffocation rate:** see the crew mechanics note. Not changed.

## Phase 12: measurements and tuning

Measured with `npm run balance` (`tests/balance.script.test.ts`): the example ship, events on, 30 game days, seeds 1–20 per difficulty. The brownout count in the harness is now the hours with load shed by the grid (before shedding), not the always-zero count after it.

### Baseline (before any phase 12 change)

| Difficulty | Mean deaths | Seeds with 0 deaths | Seeds with ≤1 death | Seeds where O₂ runs out | Mean events | Target | Result |
|---|---|---|---|---|---|---|---|
| Calm | 0.00 | 20 / 20 | 20 / 20 | 0 | 10.2 | ≥ 18 of 20 with 0 deaths; O₂ never 0 | met |
| Normal | 0.45 | 19 / 20 | 19 / 20 | 0 | 22.0 | mean ≤ 1.5; ≥ 12 of 20 with ≤ 1 death | met |
| Hard | 0.45 | 19 / 20 | 19 / 20 | 0 | 36.8 | mean ≥ 2 without input | **not met** |

Deaths per seed: Calm all 0. Normal: one seed (15) lost all 9 crew, the rest 0. Hard: one seed (1) lost all 9 crew, the rest 0. So Hard's mean is driven by whole-crew losses, not by many single deaths.

Event count is inside the spec's range for Normal (10 to 25) only at the as-built budget; see the budget deviation in [p09](p09-event-director.md).

### Change 1: Hard director budget

- **Change:** Hard `dayBudget` 1.25 → 2.5 and `budgetCap` 3.75 → 7.5 (`src/sim/events.ts`). Calm and Normal unchanged.
- **Reason:** Hard was the only difficulty below its target. The spec's Hard value is 5 per day; 2.5 is half of it, so the change stays inside the as-built scale.
- **Result:** see the table below.

**Result of change 1 (seeds 1–20, Hard only):** mean deaths 3.60 (target ≥ 2: met). Seeds with 0 deaths: 12 of 20. Seeds where the whole crew dies (9 deaths): 8 of 20. Seeds where the O₂ stock runs out: 1. Mean events 71.1 (up from 36.8). Deaths per seed: 9 0 9 9 0 0 0 9 0 9 9 0 9 0 0 0 0 9 0 0.

Calm and Normal are unaffected by this change, so their baseline results stand.

**Open:** the Hard target is met with a wide spread: 8 seeds of 20 end in a lost ship. Whether that is the intended Hard feel is a playtest question. Hard's budget could go lower (for example 2.0, which would bring the mean nearer 2) if the playtest finds 2.5 too cruel; this was not measured.

### Finding: the event mix (not yet fixed)

A check of four Normal runs (seeds 1–4, 30 days, events on) counted these events: seed 1 cable 11, filter 11; seed 2 filter 14, cable 8; seed 3 filter 9, cable 13; seed 4 filter 10, cable 12. **No meteor, reactor fluctuation, algae die-off or fire event occurred.** Cable and filter cost 1 each, so they spend the budget as fast as it refills, and the costlier events (meteor 2, reactor 2, die-off 2, fire 3) never become affordable. The fire check of phase 10 (§9.8) therefore cannot pass through the director: fire is only tested by the debug event and the unit tests.

The fix needs a rule for saving budget (for example: a cheap event is picked only when no costlier eligible event can be afforded within a few days). That changes the event mix in every difficulty, so the balance table must be measured again. Not changed yet.

### Change 2: the director saves for costly events (fixes the event-mix finding)

- **Change:** a picked event that costs more than the budget now waits (the director saves) until the budget covers it; cheap events don't spend the budget meanwhile. The candidates ignore the budget at the pick, and a picked event is kept in `want` (saved with the director state).
- **Budget caps:** Calm cap 1.125 → 3, Normal cap 2.25 → 3.5. Fire costs 3, so at the old caps it could never be afforded. The rate per day is unchanged.
- **Result:** all six event types now occur in Normal runs.

### Change 3: milder reactor dip

- **Change:** the reactor dip is 60 to 85 % output (was 40 to 70 %).
- **Reason:** with the power shortage kept, a dip cuts the air pumps off the grid.

### Change 4: Normal budget rate

- **Change:** Normal `dayBudget` 0.75 → 0.35 per day.
- **Reason:** at 0.75, with all six events, every Normal seed (1–4) lost the whole crew. At 0.5, two of four did; at 0.35, three of four survived. Calm unchanged (0.375).
- **Root cause of the wipes (seed 1, day 12–13):** a micrometeorite breach in the reactor room, then cable damage in the water room. The air pumps are on a single circuit that a cable cut can leave with no power, so the O₂ outlets stop and the crew suffocates. The example ship's power shortage makes this worse, and it is kept, as decided.

### Measured with the director at 0.35 per day (Normal), then reverted

Seeds 1–20 per difficulty, with changes 2 to 4 (Normal rate 0.35):

| Difficulty | Mean deaths | Seeds with 0 deaths | Seeds where O₂ runs out | Mean events | Target | Result |
|---|---|---|---|---|---|---|
| Calm | 3.30 | 12 / 20 | 0 | 6.9 | ≥ 18 of 20 with 0 deaths; O₂ never 0 | **not met** |
| Normal | 4.95 | 9 / 20 | 0 | 6.8 | mean ≤ 1.5; ≥ 12 of 20 with ≤ 1 death | **not met** |
| Hard | 9.00 | 0 / 20 | 0 | 47.5 | mean ≥ 2 | met, but every seed loses the whole crew |

Normal was then set back to 0.75 per day, because the spec's acceptance test (10 to 25 events in a 30-day Normal run, `tests/events.test.ts`) fails at 0.35 (6.8 events). At 0.75 the event count passes, but the Normal runs of seeds 1 to 4 all lost the whole crew in the quick check. The final measurement on the code as it stands is in the next section.

### Why the targets conflict (open decision)

Calm, Normal and Hard can only meet their survival targets with the event rate low enough that a meteor breach or a reactor dip rarely hits. The spec's event count needs enough events that these hit. The reason is structural: the example ship's air pumps sit on one power path, so one cut or one reactor dip, with the power already short, stops the O₂ outlets, and the crew suffocates within a few game hours. Fixing that needs a change to the example ship (a second feed to the air pumps, or a second reactor), or a decision to lower the targets. Neither is made here.

### Final measurement (the code as it stands: saving director, Normal 0.75, Hard 2.5, caps and milder reactor dip as above)

| Difficulty | Mean deaths | Seeds with 0 deaths | Seeds where O₂ runs out | Mean events | Target | Result |
|---|---|---|---|---|---|---|
| Calm | 3.30 | 12 / 20 | 0 | 6.9 | ≥ 18 of 20 with 0 deaths; O₂ never 0 | **not met** |
| Normal | 7.20 | 4 / 20 | 1 | 14.3 | mean ≤ 1.5; ≥ 12 of 20 with ≤ 1 death | **not met** |
| Hard | 9.00 | 0 / 20 | 0 | 47.5 | mean ≥ 2 | met, but every seed loses the whole crew |

Deaths per seed: Calm 0 0 0 0 0 9 9 3 0 9 0 0 0 0 0 9 0 9 9 9. Normal 9 9 9 9 9 9 0 9 9 9 9 9 9 0 9 9 9 0 0 9. Hard 9 in every seed.

**Status:** the director now produces all six event types, including fire, which the fire fix was for. The survival targets are not met for Calm, Normal or Hard, and the cause is the open decision above. The Calm and Normal figures in the baseline section are from before these changes and no longer apply.
