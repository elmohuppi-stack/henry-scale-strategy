# Oxygen overhaul plan

Status: phases 1–4 merged into `main` (`54f9d3d`). Docs updated, and the oxygen machine sprites added in SM6 phase 0.

Note: `hypoxia` was renamed `suffocation` in phase 4. The wording of the earlier phases below is historical. What was built, and where it differs from this plan, is in "As built" below. Based on the brainstormed proposal (closed O₂ ↔ CO₂ loop, two pipe networks, vents, System Terminal, new crew conditions) and on the code as of the M5.6 commit: `src/sim/world.ts`, `src/sim/crew.ts`, `src/sim/machines.ts`, `src/sim/ship.ts`, `src/sim/orders.ts`, `src/sim/defaultShip.ts`, `src/view/renderer.ts`, `src/main.ts`.

All numbers below are placeholders, to be tuned in play, like the rest of `world.ts`.

## How it works today

- **Air is one number per floor triangle** (`sim.air`, 0–100 %). It spreads between neighbouring triangles (`topo.pairs`, `DIFF_K`). Doors close when the difference is over 30 points.
- **Crew** take air from their room (`breathe` in `crew.ts`). The amount is scaled to the ship's size (`AIR_PER_PERSON_DAY × ship.floor.size`), so it is an average, not a real amount.
- **Algae tanks** create air from nothing (`ALGAE_O2_PER_DAY`, also scaled to ship size). It reaches rooms through pipes and oxygen outlets (`o2auslass`).
- **Breaches** remove 20 points per second from the triangle next to them.
- **Hypoxia** rises when air is below 50 (`HYPOXIA_AIR`). Crew walk to air at 60 or more.

Problems with this: gas appears and vanishes, nothing ties oxygen to the crew's breathing, and the amounts change with the ship's size.

## Decisions in this plan

These fill in what the proposal leaves open. Change any of them before work starts.

1. **Gas is tracked per closed room, by its total internal size.** (Designer decision; replaces the earlier per-triangle plan.) Each room holds one O₂ and one CO₂ amount. Its level is the amount divided by its size, in kPa. Triangles show their room's level. Gas moves between rooms only through open doors, and only when a door is open. A breach is a hole in the envelope, so it leaks the room it belongs to. Per-triangle spreading is removed.
2. **Units are kPa (partial pressure).** Standard air is about 21 kPa O₂ and 0.4 kPa CO₂. Gas is conserved: one unit is 1 kPa in one triangle, and all triangles have the same area. Tanks store the same unit, so no conversion is needed.
3. **No nitrogen.** Only O₂ and CO₂ are tracked. Total pressure is `o2 + co2`. Nitrogen is left out (designer decision).
4. **Four separate machines, one per job** (designer decision). No direction switch.
   - **O₂ outlet** (`o2auslass`, the existing machine): injects O₂.
   - **O₂ intake** (`o2ansaug`): extracts O₂.
   - **CO₂ inlet** (`co2einlass`): injects CO₂.
   - **CO₂ intake** (`co2ansaug`): extracts CO₂.

   The example ship places an O₂ outlet and a CO₂ intake in every room, except the Algae center, which gets an O₂ intake and a CO₂ inlet.
5. **The existing oxygen outlet becomes the O₂ vent.** It keeps the id `o2auslass`, because machine ids are stored in saves. Existing pipes become the O₂ network.
6. **Injectors fill the gap within one step, but no faster than the tanks allow.** That is the "effectively unlimited" flow. Hysteresis stops them from flickering:
   - An injector turns on below `target_min` and fills up to `standard`.
   - An extractor turns on above `safe_max` and empties down to `standard`.
   - The on/off state of each vent is kept in the simulation state, not in the save.
7. **The System Terminal guards the networks it is connected to.** It must be powered, set to active and joined by pipe to the network. One terminal can be on both networks.
   - It blocks **injection** into breached rooms only. Extracting from a breached room is harmless, so it keeps running.
   - A room counts as breached when a breach edge (`sim.breaches`) borders one of its triangles.
8. **"Damaged" for the terminal means its state or power for now.** Machines can't be damaged yet. When they can, the terminal uses that too.

## 1. Data and save format

**Simulation state** (`SimState` in `world.ts`):
- Replace `air: Record<string, number>` with `o2: Record<string, number>` and `co2: Record<string, number>`, both per floor triangle. `syncWithShip` fills new triangles with `O2_STANDARD` and `CO2_STANDARD` and drops removed ones.
- Add `tanks: Record<string, number>`: stored gas per tank machine (by anchor). Which gas a tank holds comes from its type.
- Add `ventOn: Record<string, boolean>`: hysteresis state per vent anchor.

**Ship (save format, bump `SHIP_VERSION`):**
- `co2Pipes: Set<string>`: a second pipe layer, like `cables` and `pipes`. A triangle can carry both pipe types and a cable.
- `ventMode: Map<string, 'inject' | 'extract'>` per vent anchor, saved with the machine. It moves with the machine on relocation.
- Planned CO₂ pipes in the orders (`orders.ts`), alongside planned pipes, including deconstruct orders.
- **Loading older saves:** `pipes` become the O₂ network. Every existing `o2auslass` becomes an O₂ vent set to inject. A saved crew condition `hypoxia` becomes `suffocation`.

**New machines** in `machines.ts` (ids are new, so they can be English or German like the others):

| id | Name | Room type | Size | Power (base/active) | Network |
|---|---|---|---|---|---|
| `o2auslass` (existing) | O₂ vent | Air outlet | 1 square | 0.5 / 0 | O₂ |
| `co2ventil` | CO₂ vent | Air outlet | 1 square | 0.5 / 0 | CO₂ |
| `o2tank` | O₂ tank | Recycling | 1 square | 0 / 0 | O₂ |
| `co2tank` | CO₂ tank | Recycling | 1 square | 0 / 0 | CO₂ |
| `luftpumpe` | Air pump | Recycling | 1 square | 2 / 3 | both |
| `terminal` | System Terminal | Recycling | 1 square | 1 / 1 | both |

The tanks, pump and terminal give the room the "Recycling" type, which makes the Recycling room the air hub. Being in that room is **not required**: only pipe connections count.

**Topology** (`buildTopology` in `world.ts`): two network maps instead of one `oxyNet`.
- O₂ network: O₂ pipes plus the footprints of O₂ vents, O₂ tanks, air pumps and terminals.
- CO₂ network: CO₂ pipes plus the footprints of CO₂ vents, CO₂ tanks, air pumps and terminals.
- The algae tank is no longer part of any network. It works on the air of its own room.

**Constants** (`constants.ts`), all placeholders:

| Name | Value | Meaning |
|---|---|---|
| `O2_STANDARD` | 21 | kPa, what injectors fill to |
| `O2_TARGET_MIN` | 19 | injector turns on below this |
| `O2_SAFE_MAX` | 24 | extractor turns on above this; poisoning builds above this |
| `O2_SUFFOCATE` | 16 | suffocation below this |
| `CO2_STANDARD` | 0.4 | kPa |
| `CO2_SAFE_MAX` | 1.0 | extractor turns on above this |
| `CO2_SUFFOCATE` | 3.0 | suffocation above this |
| `ALGAE_CO2_TARGET_MIN` | 2.0 | the Algae center's CO₂ injector fills its room to about this |
| `O2_PER_PERSON_DAY` | 120 | units per person per day; real amounts, no longer scaled to ship size |
| `RESP_QUOTIENT` | 0.85 | CO₂ breathed out per unit of O₂ breathed in |
| `ALGAE_RATE_PER_DAY` | 150 | CO₂ turned into O₂ per algae tank per day, at full CO₂ |
| `TANK_CAPACITY` | 2000 | units per tank |
| `BREACH_LOSS` | 20 % per second | of both gases in the triangle next to the breach |

## 2. Phase 1: Gas per triangle and breathing

**Goal:** the closed loop works inside rooms, without the new networks yet.

- **Spreading** (`world.ts`): run the existing spreading step for both gases over `topo.pairs`. Doors close when the difference in total pressure (`o2 + co2`) is greater than `DOOR_CLOSE_DIFF`, rescaled to kPa (about 6). Update `closedDoorSet` to match.
- **Breaches:** remove `BREACH_LOSS` of both gases from the triangle next to each breach.
- **Breathing** (`breathe` in `crew.ts`): a crew member takes `O2_PER_PERSON_DAY` worth of O₂ from their room's triangles, spread evenly, and adds `RESP_QUOTIENT ×` that much CO₂.
  - Asleep: × 0.7. Doing a job: × 1.3. The `metabolic_overdrive` gene keeps its factor.
  - If the room has too little O₂, the crew member takes what is there, and the shortfall counts toward suffocation (phase 4).
- **Algae tank:** while powered and active, it turns CO₂ into O₂ in **its own room**, one for one.
  - Rate: `ALGAE_RATE_PER_DAY × min(1, room CO₂ / ALGAE_CO2_TARGET_MIN)`. Without CO₂ it stops.
  - It needs water: if `sim.water` is empty, it stops (it already uses `ALGAE_WATER_PER_DAY`). Biomass output scales with the same rate.
  - Remove the old path that made gas from nothing (`ALGAE_O2_PER_DAY` and the "producing" block).
- **Interim hypoxia:** until phase 4, hypoxia reads O₂ (below `O2_SUFFOCATE`) instead of `air`. Crew walk to air when O₂ is below `O2_SUFFOCATE` or CO₂ is above `CO2_SUFFOCATE`.
- **Every other place that reads `sim.air`:** `main.ts` (preview copy, overlay), `renderer.ts` (air view colour), and the report (`avgAir`, the room warnings). Replace these with O₂ and CO₂ values. The report gets `avgO2` and `avgCO2`.

**Tests** (`tests/gas.test.ts`):
- Total O₂ + CO₂ in a sealed ship only falls by breathing's (1 − RQ) and only rises through algae. Nothing appears from nothing.
- A crew member in a sealed room lowers O₂ and raises CO₂ by the expected amount per day.
- An algae tank without CO₂ or without water does nothing. With CO₂ it converts one for one.
- Spreading keeps the total of each gas constant.

Phase 1 alone isn't playable: rooms without algae slowly run out of O₂. So phases 1 and 2 land together on one branch.

## 3. Phase 2: Two networks, tanks, pump and vents

**Goal:** gas moves between rooms only through pipes, vents and tanks.

**Per step, for each network** (O₂ and CO₂ separately):
1. **Is it working?** A network works when at least one **air pump** on it is powered and active. If not, every vent on it gets the issue "not connected to a powered air pump" and does nothing.
2. **Storage** = the sum of `sim.tanks` for all tanks of that gas on the network. **Free space** = their total capacity minus storage.
3. **Injectors** (vents set to inject):
   - Each gets a room level (the average over the room's triangles) and updates its hysteresis state.
   - If it is on, its demand is `(standard − level) × room triangles`. In the Algae center the CO₂ target is `ALGAE_CO2_TARGET_MIN`.
   - Demand from rooms blocked by the System Terminal is dropped (phase 3).
4. **Extractors** (vents set to extract): the same in reverse. Supply is `(level − standard) × room triangles` while on.
5. **Fair sharing:**
   - `injectFactor = min(1, storage / total demand)`
   - `extractFactor = min(1, free space / total supply)`
   - Each vent moves its own amount times the factor. Injected gas is spread evenly over the room's triangles. Extracted gas is taken in proportion to each triangle's level.
6. **Tanks:** change all tanks on the network by the same fraction of their capacity, so they fill and empty together.
7. **Two vents in one room on the same gas and direction:** they share that room's demand. Otherwise the room would be counted twice.

**Building and removing:**
- A tank that is deconstructed or relocated **releases its gas into the room it stands in**. Nothing vanishes.
- The new tanks start empty. The example ship and new games get starting stock (see below).

**Orders and tools** (`orders.ts`, `main.ts`):
- New build entry "CO₂ pipe" next to "O₂ pipe" (rename the current "Pipe"), with planned and deconstruct orders, just like pipes.
- The command bar for a vent gets an "Inject / Extract" switch.
- Automatic views (M5.5, section 3): the CO₂ pipe tool, CO₂ vents, tanks, the pump and the terminal also trigger the air view.

**Drawing** (`renderer.ts`, sprites):
- CO₂ pipes in their own colour (for example a warm grey-violet), next to the cyan O₂ pipes.
- The air view gets a switch at the top: **O₂ / CO₂**.
  - O₂: red (too low) to green (standard) to violet (too high, poisoning).
  - CO₂: clear (fine) to yellow (above `CO2_SAFE_MAX`) to red (above `CO2_SUFFOCATE`).
- New SVG sprites: CO₂ vent, O₂ tank, CO₂ tank, air pump, System Terminal.
- Each vent shows a small arrow for its direction: into the room (inject) or into the vent (extract).
- Tanks show their fill level.

**Example ship** (`defaultShip.ts`):
- Every room except the Algae center: one O₂ vent (inject) and one CO₂ vent (extract).
- Algae center: one O₂ vent (extract) and one CO₂ vent (inject).
- Recycling room: two O₂ tanks, two CO₂ tanks, an air pump and a System Terminal.
- Route both networks with `routeLayer`, adding a `'co2pipe'` layer.
- Start: O₂ tanks half full, CO₂ tanks with a small stock so the algae have something to work on at once.

**Info panel:** the Ship section shows O₂ and CO₂ storage per network (`stored / capacity`) and the room's O₂ and CO₂ for a selected room.

**Tests:**
- An injector fills a low room up to standard and then stops (hysteresis).
- Two rooms drawing from a nearly empty tank each get their share in proportion to their demand, not first-come first-served.
- Extraction stops when the tanks are full.
- Without a powered pump, nothing moves.
- Deconstructing a tank releases its gas into the room.
- Loading an old save turns pipes into the O₂ network and outlets into O₂ vents set to inject.
- Over a few game days, the loop is stable: crew, algae, vents and tanks together keep every room in range.

## 4. Phase 3: System Terminal and Problems view

**Terminal check**, before step 3 of each network:
- **Terminal working on this network** (powered, active and connected): injectors in a breached room are skipped. They get the issue "Room sealed by System Terminal (hull breach)", level warn.
- **No working terminal on the network:** injectors keep filling breached rooms. The tanks drain into space through the breach, as the proposal intends.

**Problems** (`setIssue` on machines, plus the list of ship warnings):

| Message | Where | Level |
|---|---|---|
| No O₂ in storage | every O₂ injector that is on, while O₂ storage is empty | fail |
| No CO₂ in storage | every CO₂ injector that is on, while CO₂ storage is empty | warn (only the algae suffer) |
| O₂ tanks full / CO₂ tanks full (extraction paused) | every extractor that is on, while there is no free space | warn |
| Algae center missing water | algae tank, while `sim.water` is empty | fail |
| Algae center missing CO₂ | algae tank, while room CO₂ is below 10 % of the target | warn |
| Vent not connected to powered air pump | vent | fail |
| Room sealed by System Terminal (hull breach) | injector in the breached room | warn |
| System Terminal offline: breach isolation disabled | terminal, when it is unpowered or off. Also a ship warning when a breach exists and no network has a working terminal | fail |
| No System Terminal | ship warning, when a network with injectors has no terminal | warn |

**Tests:**
- With a working terminal, a breach in a room doesn't change tank storage.
- Without one, the tanks drain.
- Turning the terminal off while a breach exists starts the drain.

## 5. Phase 4: Crew conditions

Replace `hypoxia` in `ConditionId` (`crew.ts`) with two conditions.

**Suffocation** (sudden):
- Rises while O₂ is below `O2_SUFFOCATE` or CO₂ is above `CO2_SUFFOCATE`, or both.
  - Rate: `24 × max(lowO2, highCO2) × (2 − breathing) × gene factor` per day.
  - `lowO2 = 1 − o2 / O2_SUFFOCATE`
  - `highCO2 = (co2 − CO2_SUFFOCATE) / CO2_SUFFOCATE`, capped at 1
- Falls quickly in good air, like hypoxia today.
- Effects: lowers consciousness like hypoxia today (`× (1 − 0.8 × suffocation)`). Death at 1.

**Oxygen poisoning** (slow):
- Builds while O₂ stays above `O2_SAFE_MAX`, by about `0.15 × (o2 / O2_SAFE_MAX − 1) × 10` per day, so a full build-up takes several days.
- Falls slowly, about 0.05 per day, in normal air.
- Effects as it grows:
  - Breathing capacity falls, up to −40 %, since the lungs are damaged.
  - Consciousness falls, up to −30 %.
  - Death at 1.
- The crew panel shows it, so the player can find a stuck O₂ extractor or a missing one.

**Crew decisions** (`decide` in `crew.ts`):
- "Breathable" means O₂ is between `O2_SUFFOCATE` and `O2_SAFE_MAX`, and CO₂ is below `CO2_SUFFOCATE`.
- Crew leave a room that isn't breathable for the nearest breathable triangle, as they now do for low air.
- O₂-rich rooms only make them leave once poisoning has started, because it builds slowly.

**Saves:** a crew condition `hypoxia` loads as `suffocation`.

**Tests:**
- High CO₂ alone causes suffocation.
- Sustained high O₂ builds poisoning slowly and lowers breathing capacity.
- Crew walk out of a room with high CO₂.

## As built

- **Phases 1 and 2:** per room gas (`src/sim/air.ts`), two pipe networks, tanks, air pump and the four vents, as above.
- **Phase 3:** the System Terminal (`terminal`, 1 MW, on both networks, placed with the tanks and the pump). A working terminal (powered, active, pipe-connected) stops injection into a breached room; the gas stays in the tanks. Messages: "offline: breach isolation disabled", "No System Terminal on the … pipes", "Room sealed by System Terminal". The problems list is the existing issue list in the info panel, not a new panel.
- **Phase 4:** hypoxia is replaced by `suffocation` and `poisoning`. Saved crew with `hypoxia` load as `suffocation` (`migrateConditions`, no version bump). "Breathable" for crew is O2 between the suffocation and poisoning limits and CO2 below the suffocation limit.
- **Differences from the plan:** vents and O2 intakes draw 0.1 MW, not 0.5 (0.5 MW left the example ship short of power and the ice melter shed). Breathing capacity loss from poisoning applies to the suffocation rate only. No sprites yet for the new machines (fallback triangles). The CO2 vent is two machines (CO2 inlet and CO2 intake), as in decision 4.
- **Done later:** the design docs (`03-game-design.md`, `04-implementation-plan.md`, `Crew mechanics.md`), and sprites for the eight oxygen machines (SM6 phase 0).

## Postponed (after phase 4)

- **O₂ from water:** the algae recycler (or a new electrolysis machine) splits water into O₂ and feeds it back into the air loop, for example after a breach, when the tanks are empty.

## Order and branches

1. **Phases 1 and 2** on one branch (`oxygen-overhaul`). Merge into main once tests and build pass. This is the first point where the game works again.
2. **Phase 3**, its own branch.
3. **Phase 4**, its own branch.
4. **Docs:** update `03-game-design.md` (the air loop), `04-implementation-plan.md` (status), and `Crew mechanics.md` (hypoxia becomes suffocation and oxygen poisoning).

## Open questions

1. **Answered:** per closed room, by total internal size (see decision 1).
2. **Answered:** nitrogen is left out.
3. **Answered:** four separate machines (see decision 4).
4. **Answered:** the tanks, pump and terminal must stand **in the same room** as each other, and be connected by pipe. They no longer have to be in the Recycling room.
5. **Answered:** the water recycler takes part indirectly, because the algae need water to work. It does not split gas itself. Later step, not in this plan: split O₂ out of water to replace lost O₂ after a breach. See "Postponed" below.
