// The menu background (M2, Main menu plan §6.2). The example ship is drawn by the game's own renderer on a second
// canvas, with a slow camera drift. It has no game state behind it, so it cannot be clicked, and it stops when the menu is hidden.
// Decision: this uses the game renderer, not a port of mockups/ship-topdown.html (plan §6.2 asks for the port; see the M2 notes).

import { createDefaultShip, defaultShipCenter } from '../sim/defaultShip';
import { Renderer, type Overlay } from '../view/renderer';
import type { Ship } from '../sim/ship';

/** Real seconds for one camera drift cycle (plan §3) */
export const DRIFT_PERIOD_S = 40;
/** The background's frame cap (plan §3) */
export const MENU_FPS = 30;
/** The canvas renders at half resolution; the browser's upscaling softens it (plan §3) */
export const BACKDROP_SCALE = 0.5;

export interface Backdrop {
  start(): void;
  stop(): void;
  /** Frees the canvas and its sprites: called when the game starts (plan §6.2) */
  dispose(): void;
}

/** An overlay with nothing selected or drawn on top of the ship. */
function emptyOverlay(): Overlay {
  return {
    brushCells: [], brushMode: 'add', edgePreview: [], edgeMode: 'wall', latticeMarker: null,
    hoverRoom: null, selectedRoom: null, selectedMachine: null, machinePreview: null,
    roomFlags: new Map(), openEdges: [], vacuumRooms: [], exposedRooms: [],
    mode: 'normal', powered: new Set(), unpowered: new Set(),
    air: () => 101, co2: () => 0.04, issues: new Map(), breaches: [],
    unstable: [], bursts: [], airlockDoors: [], worn: [], looks: new Map(), maintaining: [], fire: {}, scorch: {},
    sealedDoors: [], ventOpen: [], orders: [], ghosts: [], simTime: 0, tanks: {}, ventOn: {}, relocations: [],
    chunks: [], corpses: [], crew: [], dim: false, highlightChunk: null, highlightCrew: null,
  } as unknown as Overlay;
}

/** Makes a backdrop on the given canvas. Nothing draws until start(). */
export function makeBackdrop(canvas: HTMLCanvasElement, reduceMotion: boolean): Backdrop {
  let renderer: Renderer | null = null;
  let ship: Ship | null = null;
  let raf = 0;
  let lastDraw = 0;
  let t0 = 0;
  let running = false;

  const draw = (now: number): void => {
    if (!renderer || !ship) return;
    const w = renderer.w;
    const h = renderer.h;
    // Fixed framing: the ship fills 70 % of the height, centred at 62 % of the width (plan §6.2)
    const bounds = shipBounds(ship);
    const s = (h * 0.7) / Math.max(1, bounds.h);
    const phase = reduceMotion ? 0 : ((now - t0) / 1000) * (2 * Math.PI / DRIFT_PERIOD_S);
    const zoom = reduceMotion ? 1 : 1 + 0.025 * (1 - Math.cos(phase)); // between 1.00 and 1.05
    const driftX = reduceMotion ? 0 : Math.sin(phase) * 0.02 * w / (s * zoom);
    const driftY = reduceMotion ? 0 : Math.sin(phase * 0.8 + 1.3) * 0.015 * h / (s * zoom);
    const cam = {
      x: bounds.cx - ((0.62 - 0.5) * w) / (s * zoom) + driftX,
      y: bounds.cy + driftY,
      scale: s * zoom,
    };
    renderer.draw(ship, cam, emptyOverlay());
  };

  const loop = (now: number): void => {
    if (!running) return;
    raf = requestAnimationFrame(loop);
    if (now - lastDraw < 1000 / MENU_FPS) return;
    lastDraw = now;
    draw(now);
  };

  return {
    start(): void {
      if (running) return;
      if (!renderer) {
        renderer = new Renderer(canvas);
        renderer.dpr = 1;
        ship = createDefaultShip();
        renderer.onAsset = () => { if (running) draw(performance.now()); };
      }
      resize();
      running = true;
      t0 = performance.now();
      if (reduceMotion) draw(t0); // one still frame
      else raf = requestAnimationFrame(loop);
    },
    stop(): void {
      running = false;
      cancelAnimationFrame(raf);
    },
    dispose(): void {
      this.stop();
      renderer = null;
      ship = null;
    },
  };

  function resize(): void {
    if (!renderer) return;
    canvas.width = Math.max(1, Math.round(window.innerWidth * BACKDROP_SCALE));
    canvas.height = Math.max(1, Math.round(window.innerHeight * BACKDROP_SCALE));
    renderer.resize();
  }
}

/** The example ship's centre and height in world units (fixed: the menu always shows the example ship). */
function shipBounds(_ship: Ship): { cx: number; cy: number; h: number } {
  const [cx, cy] = defaultShipCenter();
  return { cx, cy, h: 26 };
}
