# SM6 balance log

Every balance change, with the reason and the measurement. Numbers are placeholders until the phase 12 playtest.

## Changes made while building phases 5 to 9

| Date | Change | Reason | Measurement |
|---|---|---|---|
| phase 5 | Decompression `DECOMP_PER_S` 0.125 per sim s; suffocation `SUFFOCATION_PER_S` 0.08 per sim s | Fatal in 8 and 12.5 sim s (about 3 and 5 game hours). The design text says about one hour, which is slower to die | Not tuned against the harness yet. Open for review |
| phase 6 | Suit air 90 sim s; locker refill 18 O2 per sim s from the room air | The crew can work a while outside, then must return | Suit tests only |
| phase 7 | Airlock pump 150 units per sim s, timeout 15 s | Cycle takes a few game minutes, not hours | Airlock tests only |
| phase 8 | Electrolyser power 0 base and 6 MW active (spec 4 and 12); priority 4 (spec 2); draws only while the tanks and water ask for O2 | The example ship makes 120 MW and uses about 113 MW. At 4 and 12 MW the electrolyser was shed every time | Electrolyser tests; harness power check |
| phase 9 | Director budgets at 1/4 of the spec (Calm 0.375 and cap 1.125; Normal 0.75 and cap 2.25; Hard 1.25 and cap 3.75) | At the spec values a 30-day Normal run gives about 58 events; the spec asks for 10 to 25. At 1/4, Normal gives 22 on every seed 1 to 10 | Normal seeds 1 to 10: 22 events, 0 deaths. Calm seeds 1 to 10: 10 or 11 events, 0 deaths |
| phase 9 | Idle crew search wait 3 sim s (was none) | An idle crew member searched for unreachable jobs every step, which made the 30-day run slow | Harness time: see below |
| phase 9 | Water warning text has no number | The number changed daily and filled the 500-entry log | Log test passes |

## Open

- **Harness timing:** the 30-day test (`tests/harness.test.ts`, 30 s limit) takes 11 to 14 s run alone (noisy on this machine: 10.8 to 14.4 s over three runs). Under full-suite load it took 38 s after a small exact optimisation (hoisted digit lists in `capacities`), down from 51 s. The remaining cost is the job search: idle crew run failed path searches every 3 s, and a flood fill cannot share results because the goal machine is walkable for its own target only. The limit is not changed. Options: a reachability cache keyed to the walk state, or run the harness test without parallel files, or agree a new limit.
- **Calm survival:** the spec asks for 0 deaths in 9 of 10 seeds on Calm over 30 days with no player input. Measured: 0 deaths in 10 of 10 seeds, 10 or 11 events each. The harness grabs ice in reach, as a player would, so this is not the no-input run the spec describes; that run is not done.
- **Crew suffocation rate:** see the crew mechanics note. Not changed.
