# Milestone 5.6: Visual overhaul

Status: plan only. Nothing implemented yet. Based on the code as of the M5.5 commit (`src/view/renderer.ts`, `src/view/spriteCache.ts`, the SVG sprites in `src/view/sprites/`, `src/sim/defaultShip.ts` and the walking code in `src/sim/crew.ts`).

## The rule behind it

Every element gets a fixed place in a drawing order, and a look that matches its place. The floor is quiet and dark. Machines and walls are solid shapes on top of it. Light and glow sit on top of those. Grid lines are only extra help that you can turn on.

**Drawing order, bottom to top:**

1. Space background (no grid)
2. Hull shadow and outer rim
3. **Floor texture**, saved as an image
4. View colour wash (air pressure, room colour)
5. Cables and pipes, in their views
6. **Grid lines**, only when turned on
7. Machine shadows
8. **Machines** (solid sprites)
9. Walls, hull, doors
10. Crew, corpses, carried items
11. Glows and lights
12. Holograms, selection, build previews

Today the grid is drawn first across the whole screen, the floor has its own triangle lines, and machines get a see-through colour over them. All of these have about the same visual weight, which is why it reads like a diagram.

## Phase 1: Crew glide instead of jumping (bug fix)

**Cause:** `crew.ts` already counts each crew member's progress toward the next triangle (`progress` from 0 to 1, with `path[0]` as the next triangle). The renderer ignores it and draws them at the centre of their current triangle.

- **Position:** draw each crew member between the centre of their current triangle and the centre of `path[0]`, according to `progress`. The crew list the renderer receives gets `x, y` values instead of only a triangle name.
- **Between simulation steps:** the simulation only updates a fixed number of times per second, so the movement would still look jerky. Save each crew member's position before every step, and blend between the last two positions by how far the clock is toward the next step (`simAcc / DT`). This also keeps movement smooth at 9× and 15×.
- **Zigzag:** every square is four triangles, so a path through their centres zigzags. For drawing only, round off the path corners (pass through the middle of the shared edge, or cut the corners). The simulation itself doesn't change.
- **Facing and walking:** turn the figure toward the direction it walks, add a small bob while it moves, and draw what it carries in its hands.
- **Tests:** the blending and corner rounding are small pure functions, so they can be unit-tested.

## Phase 2: Floor texture and grid on demand

- **Floor image:** draw all floor once into an offscreen image in world coordinates, as the mockup does with its pre-drawn ship. Redraw it only when the ship changes (`ship.revision`) or the zoom level jumps to a new size.
  - Each square gets a slight brightness and hue variation from a hash of its position.
  - Each panel gets a bevel: a light edge at the top left and a dark edge at the bottom right.
  - Now and then a square gets a small detail, chosen the same way every time from its position: a vent, bolts, a hatch, a light strip in corridors.
  - A soft dark shading runs along the walls, like the mockup's depth.
- **Outside the hull:** no grid at all, only the starfield.
- **Grid toggle:** a keybinding action, "Show grid". The grid also appears automatically while a building tool is selected. It then fades out with distance from the pointer and sits below machines.
- **Remove** the always-on `drawGrid` and the extra triangle lines on the floor.

## Phase 3: Solid machines with shapes

- **Remove the colour fill in the normal view.** At the moment a see-through colour is drawn over each machine's triangles. Without it, the sprite is the machine.
- **Sprites follow the real shape.** A radius-1 machine covers a plus of five squares, but its sprite is a 3×3 box, so it covers floor that isn't its own. Redraw each SVG to its real outline, with see-through corners: round tanks, a plus-shaped engine block, long beds, consoles with a chair. The mockup's furniture is the reference.
- **Depth:** each machine has a soft shadow below and to the right, a lighter top face and a darker side, and its accent colour on the screen or core part.
- **Other views:** instead of colouring the whole machine, show the sprite slightly faded with a coloured outline or status ring: green for powered, red for unpowered, orange for a warning. A shaped machine stays readable this way.
- **Option (needs a decision):** give machines footprints you can define freely, such as 1×2 for a bed or 2×2, instead of the radius. This changes the simulation and old saves, so it would be a separate step.

## Phase 4: Rooms and hull

- **Hull as one outline:** join the hull edges into closed outlines and draw each in one go with rounded joins. Add a dark outer shadow, a lighter rim, and plating segments. Do the same for inner walls, so walls of neighbouring rooms join cleanly without seams.
- **Rooms without seams:** drop the outline drawn around each room in its own colour. Colour differences between rooms come from the floor image instead.
- **New example ship:** `defaultShip.ts` builds every room with `rect()`. Rebuild it from polygons, like the mockup's `trap()`:
  - Rooms of different heights.
  - Cut corners. The grid has 45° diagonals, so these are possible.
  - A narrowing bow and stern, so the hull has a smooth outline.
- **Your own ships:** the shape tools can already make rounded and diagonal shapes. A "cut corners" option could be added to the rectangle tool.

## Phase 5: Light and materials

- **Gradients in the SVGs.** Gradients survive the conversion to images, so they cost nothing extra when drawing.
- **Glow layer:** active, powered machines light up with an additive glow, such as the reactor core, algae tanks and screens. The glow pulses with game time, so it freezes when paused.
- **Corridor light strips** as part of the floor image, plus a faint glow along the bridge windows.
- **Darker rooms without power:** an unpowered room gets darker. This looks good and also shows a problem at a glance.

## Speed and checks

- The floor image, machine images and wall outlines are all saved, so each frame only copies them.
- Glows and crew are the only things drawn fresh every frame.
- At each phase, compare screenshots in the browser against `mockups/ship-topdown.png` at the same zoom.

## Order

Phase 1 first, because it's a bug that every crew member shows on every step. Then the floor and grid (2), machines (3), rooms and hull (4), and light (5). Each phase gets its own branch, merged into main once tests and build pass.

## Open questions

1. Should the grid also appear automatically with building tools, or only with the toggle?
2. Should the grid toggle have a default key? Suggested: G.
3. Should machines get freely defined footprints (phase 3 option), or keep the current sizes?
4. Should the example ship be redrawn with mockup-style rooms, or will you build that ship yourself?
