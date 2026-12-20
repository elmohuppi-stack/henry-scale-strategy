# Milestone 5.5: Revamps

**Core idea: the player orders, the crew builds.** Almost nothing is done directly by the player. Every change to the ship (floors, walls, doors, machines, cables, pipes) is an order: it appears as a ghost, and a crew member carries it out. The player's direct actions are: select, look, pan, zoom, pause and set the speed, and give orders.

Status: plan only. Nothing implemented yet.

## Decisions

| Question | Decision |
|---|---|
| Do floors, walls and doors need building by the crew? | **Yes.** Same as machines: planned ones are ghosts, and the crew builds them. |
| Is removing a built cable or pipe a crew job or instant? | **Crew job** (deconstruct). |
| Which keys do the build tools use once 1–4 are speeds? | **None for now.** Build tools get no hotkeys until the system is working. They are reached with the mouse (build menu). The keybinding system must allow actions without a key. |
| Should any machine that uses power show the power view? | **Yes, every machine that uses or produces power.** The view shows where power is, not only which machines are on. |
| Is space-to-pan still wanted? | **No.** Space is pause. Pan with right-drag or middle-drag. |

## 1. SVG sprites and animations

**Now:** machines are coloured triangles in `src/view/renderer.ts`.

- **One SVG per machine type** in `src/view/sprites/`. The style follows the mockup: dark metal `#4b535c`, outlines `#1d2126`, the machine's colour as the accent. The art fills its footprint: one square for small machines, 3×3 for the reactor, engine and algae tank.
- **Rasterise once per zoom level** (for example 32, 64, 128 and 256 px per square) into offscreen canvases. Draw those rotated by `facing × 45°`. This is faster than putting SVG elements on the page, which would slow down panning with many machines.
- **Animations:** each SVG has a still base and named moving parts (for example `id="spin"` for a radar dish, a glow on the reactor core, bubbles in an algae tank). A **sim clock** drives them, so they freeze when paused and run faster at 9× and 15×. A machine animates only while it is active and powered.
- **Crew sprites:** a top-down figure with a small walking bob, and the carried item drawn on top. Ice chunks use the lumpy rock shape from the mockup.
- **Other views** (power, water, problems): draw the sprite, then a colour wash on top. Replaces the flat triangles.
- **Render loop:** the renderer currently redraws only when something changes. Animations need redraws while moving parts are visible, capped at about 30 frames per second. When zoomed far out, fall back to simple triangles.

## 2. Crew builds floors, walls, doors, cables and pipes

**Now:** painting a cable, pipe, floor, wall or door applies it at once (`ship.setCable`, `setFloor`, and so on). Only machines are crew jobs.

- **All construction becomes a planned order.** Painting adds the triangle or edge to a planned set (`plannedFloor`, `plannedWalls`, `plannedDoors`, `plannedCables`, `plannedPipes`). These are saved and can be undone. They are not in the real ship yet.
- **Not one job per triangle.** A large floor would flood the job list. Instead, the crew's job search picks the nearest planned triangle or edge of a kind and works on it. Quick items (cable, pipe, floor, wall) take about 1 second at construction skill. The Jobs tab shows one line per kind with a count, for example "Lay cable · 37 left".
- **Walkability:** a planned floor is not walkable until it is built. Crew paths only use built floor.
- **Shift-paint over a planned item** cancels the order. Shift-paint over a built item creates a deconstruct order.
- **Order of building:** floor before walls and doors, and doors before anything that needs access. Otherwise a room can be walled off before its floor exists. The job search should respect this, or the order check is done when the plan is made.
- **Removal is a crew job too** (decision 2): "Deconstruct" for floor, walls, doors, cables, pipes and machines. Deconstruct a floor triangle also removes what is on it, as now, but only when the crew gets there.
- **Test tools** (breach hull, cut cable, seal breaches, fill ice): these are debug tools. They move behind a debug toggle so they don't clutter the play view. Cutting a cable stays instant, because it is a test of the grid, not a player order.
- **Grab ice:** open question. The current design says "click an ice chunk within reach", which is a direct action. Under the "crew does everything" rule it should become a crew hauling job. I have assumed this, but it needs your confirmation.

## 3. Views that switch on by themselves

**Rule:** the power view shows when anything that uses or produces power is selected or equipped. The air view shows when anything in the oxygen network is selected or equipped.

- **Power view triggers:** the cable tool or cut tool equipped; or a selected machine that uses or produces power (every machine with a power load or supply: reactor, cooler, battery, bunk, engine and so on). Power view shows the power network, and for every powered machine shows whether it is reached by power. The unpowered ones are red.
- **Air view triggers:** the pipe tool equipped; or a selected pipe, oxygen outlet or algae tank.
- **Priority:** if both apply, the air view wins. Oxygen outlets and algae tanks also use power, so the more specific view should win.
- **Override:** while a trigger applies, the automatic view replaces `viewMode`. When it stops applying, the player's chosen view comes back. If the player changes the view by hand while a trigger applies, their choice wins until the selection changes.

## 4. Select machines, order relocation

**Now:** the Relocate tool (key M) picks a machine, then a square.

- **Select tool, click order:** crew member, then machine, then room. A selected machine gets an outline and its own section in the info panel.
- **Command bar** at the bottom centre, shown when a machine is selected: Relocate, Rotate, State (off / ready / active), Deconstruct, and Cancel relocation when a move is planned. Mouse only, no hotkeys yet.
- **Relocate flow:** click Relocate. A ghost of the machine follows the pointer: green where it fits, red where it doesn't. R rotates it. A click places the order with the chosen facing. Esc or right-click cancels.
- **Marker:** a small "relocation planned" icon on the machine until the move is done. While the machine is selected, a dashed line joins it to its target.
- **The Relocate tool and key M go away.** Deconstruct replaces the remove-machine tool.
- **Build menu:** a mouse-driven menu (categories: structure, machines, networks) replaces the toolbar buttons for building. Selecting an entry gives the same ghost-and-click flow as Relocate.
- **Bug to fix on the way:** placement only checks for another build on the same square. A planned build and a planned relocation can claim overlapping squares. Placement must count squares reserved by orders, except the machine's own current spot when relocating.

## 5. Holograms for orders

- The renderer gets a list of **ghosts** from build jobs, relocation targets, and planned floor, walls, doors, cables and pipes.
- **Look:** the sprite in grey, about 35% see-through, with a faint cyan tint and a slow shimmer. While the crew works on it, a progress fill rises from the bottom.
- **Relocation:** the original stays solid with its icon, and the ghost appears at the target. Once the crew lifts the machine, only the ghost is left.
- **Planned floor, walls, doors, cables and pipes:** faint dashed outlines, visible in every view. Deconstruct orders show a red outline over the item.
- **Grey versions** are made when the sprites are first drawn, not with a canvas filter, because older Safari versions don't support canvas filters.

## 6. Adjustable hotkeys

- **One list of actions** in `src/ui/keybindings.ts`: each has an id, a name and a default key (or none). The `keydown` handler looks up the action, not a hard-coded key. Saved in browser storage.
- **Settings window:** lists every action. Click one, press the new key, and a clash with another action is shown with an option to swap. A "reset to defaults" button. The help window shows the current keys.
- **Actions with no key** are allowed. Build tools start like this (decision 3).
- **Match by letter, not key position.** On a German keyboard Z and Y are swapped; the letter typed decides the action, so the labels on screen match.
- **Clashes with the new speed keys:**
  - 1–4 become speeds, so the current tool keys (1–9) need new defaults or none.
  - Space becomes pause, so space-to-pan is removed (decision 5). Pan is right-drag or middle-drag.
  - P and T are no longer needed for pause and speed.

## 7. RimWorld-style speed

- **Speeds:** pause, 1× (regular), 3× (fast), 9× (very fast), 15× (ultra).
  - 1, 2, 3, 4 pick 1×, 3×, 9×, 15×. Pressing one while paused also unpauses at that speed.
  - Space toggles between pause and the last non-paused speed. The baseline is 1×, so the first Space starts at 1×.
  - The game starts paused.
- **Top bar:** five icon buttons: pause, 1×, 3×, 9×, 15×. The current one is lit.
- **Limits:** at 15× the simulation takes many more steps per frame. The step cap in `frame()` (currently 500 per frame) and the crew pathfinding cost must be checked at 15×. If needed, the sim runs in a fixed time budget per frame instead of a fixed step count.

## Open points

1. **Grab ice** becoming a crew job (section 2). Assumed yes; to confirm.
2. **Debug tools** (breach, cut cable, seal breaches, fill ice): kept behind a debug toggle. To confirm.
3. **Build hotkeys:** none for now. Revisit once the build menu works.
4. **Ghost cost:** whether a planned item blocks a crew member's path, or only an unfinished build does. Current assumption: planned items don't block anything; unbuilt floor simply isn't walkable.

## Suggested order

1. **Keybindings and speed** (section 6 and 7). Small, and it clears the key clashes first.
2. **Orders and the crew build queue** (section 2), starting with floor, walls and doors, then cables and pipes. Ghosts are plain grey outlines at this stage.
3. **Machine selection, command bar, relocation and build menu** (section 4), including the reservation fix.
4. **Automatic views** (section 3). Needs the selection from step 3.
5. **Holograms** (section 5), with the proper ghost style.
6. **SVG sprites and animations** (section 1): drawing system first, then the art for each machine, then the animations.

Each step gets its own branch and tests, like the earlier milestones. Sim changes stay in `src/sim/` with no DOM code.
