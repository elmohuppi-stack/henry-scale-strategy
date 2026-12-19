// Indev 0.1: Schiff aus Dreiecken bauen – Boden, Wände, Türen, Räume, Speichern.

import { createDefaultShip, defaultShipCenter } from './sim/defaultShip';
import { cellKey, centroid, FIELD_AREA_M2, type Lattice, nearestEdge, nearestLattice, parseCell, pointToCell, type Pt, straightLine } from './sim/grid';
import { type Room, Ship, type ShipData } from './sim/ship';
import { type Camera, type Overlay, Renderer } from './view/renderer';
import './style.css';

type ToolId = 'auswahl' | 'boden' | 'boden-weg' | 'wand' | 'wand-weg' | 'tür' | 'tür-weg';
interface Tool { id: ToolId; name: string; key: string; color: string; hint: string }

const TOOLS: Tool[] = [
  { id: 'auswahl', name: 'Auswählen', key: '1', color: '#4fd1ff', hint: 'Klick auf einen Raum zeigt seine Daten.' },
  { id: 'boden', name: 'Boden legen', key: '2', color: '#5fe08a', hint: 'Ziehen malt Bodenfelder. Die Hülle entsteht automatisch.' },
  { id: 'boden-weg', name: 'Boden entfernen', key: '3', color: '#ff5d5d', hint: 'Ziehen entfernt Bodenfelder samt Wänden und Türen daran.' },
  { id: 'wand', name: 'Wand ziehen', key: '4', color: '#a0dcff', hint: 'Am Gitterpunkt anfangen und ziehen: gerade Wand in 3 Richtungen. Klick = eine Kante.' },
  { id: 'wand-weg', name: 'Wand entfernen', key: '5', color: '#ff8a6d', hint: 'Wie Wand ziehen, entfernt aber Wände und Türen entlang der Linie.' },
  { id: 'tür', name: 'Tür setzen', key: '6', color: '#e0b13a', hint: 'Klick auf eine Innenkante setzt eine Tür (ersetzt die Wand).' },
  { id: 'tür-weg', name: 'Tür entfernen', key: '7', color: '#ff8a6d', hint: 'Klick auf eine Tür entfernt sie. Es bleibt eine offene Kante.' },
];
const BRUSHES = [{ label: '1', r: 0 }, { label: 'S', r: 1 }, { label: 'M', r: 2.2 }, { label: 'L', r: 4 }];
const STORAGE_KEY = 'raumschiff-dreieck:schiff';

// ---------- Zustand ----------
let ship: Ship = loadStored() ?? createDefaultShip();
let tool: ToolId = 'auswahl';
let brush = 1;
const [cx0, cy0] = defaultShipCenter();
const cam: Camera = { x: cx0, y: cy0, scale: 12 };
const undoStack: ShipData[] = [];
const redoStack: ShipData[] = [];
let selectedCell: string | null = null;
let mouse: Pt | null = null; // Weltkoordinaten
let mouseScreen: Pt | null = null;
let spaceDown = false;
let pan: { sx: number; sy: number; cx: number; cy: number } | null = null;
let stroke: { before: ShipData; rev: number; last: Pt } | null = null;
let line: { start: Lattice; edges: string[] } | null = null;
let dirty = true;

const canvas = document.getElementById('view') as HTMLCanvasElement;
const renderer = new Renderer(canvas);
const $ = (id: string) => document.getElementById(id)!;

// ---------- Speicher ----------
function loadStored(): Ship | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? Ship.fromJSON(JSON.parse(raw)) : null;
  } catch { return null; }
}
function store(): void {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(ship.toJSON())); } catch { /* voll oder gesperrt */ }
}
function commit(before: ShipData): void {
  undoStack.push(before);
  if (undoStack.length > 200) undoStack.shift();
  redoStack.length = 0;
  store();
  refreshUi();
}
function replaceShip(next: Ship, recordUndo = true): void {
  if (recordUndo) commit(ship.toJSON());
  ship = next;
  selectedCell = null;
  store();
  refreshUi();
}
function undo(): void {
  const prev = undoStack.pop();
  if (!prev) return;
  redoStack.push(ship.toJSON());
  ship = Ship.fromJSON(prev);
  store(); refreshUi();
}
function redo(): void {
  const next = redoStack.pop();
  if (!next) return;
  undoStack.push(ship.toJSON());
  ship = Ship.fromJSON(next);
  store(); refreshUi();
}

// ---------- Werkzeuge ----------
function brushCells(p: Pt): string[] {
  const radius = BRUSHES[brush].r;
  const [c0, r0] = pointToCell(p[0], p[1]);
  if (radius === 0) return [cellKey(c0, r0)];
  const out: string[] = [];
  const dr = Math.ceil(radius / 0.86) + 1, dc = Math.ceil(radius * 2) + 2;
  for (let r = r0 - dr; r <= r0 + dr; r++) for (let c = c0 - dc; c <= c0 + dc; c++) {
    const [x, y] = centroid(c, r);
    if (Math.hypot(x - p[0], y - p[1]) <= radius) out.push(cellKey(c, r));
  }
  return out;
}
function paintAt(p: Pt): void {
  const on = tool === 'boden';
  for (const k of brushCells(p)) ship.setFloor(...parseCell(k), on);
}
function paintAlong(a: Pt, b: Pt): void {
  const steps = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.25));
  for (let i = 1; i <= steps; i++) paintAt([a[0] + ((b[0] - a[0]) * i) / steps, a[1] + ((b[1] - a[1]) * i) / steps]);
}
function applyEdges(edges: string[]): void {
  for (const e of edges) {
    if (tool === 'wand') ship.setWall(e, true);
    else { ship.setWall(e, false); ship.setDoor(e, false); }
  }
}
const isLineTool = () => tool === 'wand' || tool === 'wand-weg';
const isBrushTool = () => tool === 'boden' || tool === 'boden-weg';

function roomAtPoint(p: Pt | null): Room | null {
  if (!p) return null;
  return ship.roomAt(...pointToCell(p[0], p[1])) ?? null;
}

// ---------- Eingabe ----------
function worldFromEvent(e: MouseEvent): Pt {
  const rect = canvas.getBoundingClientRect();
  return renderer.screenToWorld(cam, e.clientX - rect.left, e.clientY - rect.top);
}

canvas.addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener('pointerdown', (e) => {
  canvas.setPointerCapture(e.pointerId);
  const p = worldFromEvent(e);
  mouse = p;
  if (e.button === 1 || e.button === 2 || (e.button === 0 && spaceDown)) {
    pan = { sx: e.clientX, sy: e.clientY, cx: cam.x, cy: cam.y };
    canvas.classList.add('pan');
    return;
  }
  if (e.button !== 0) return;
  if (tool === 'auswahl') {
    const room = roomAtPoint(p);
    selectedCell = room ? cellKey(...pointToCell(p[0], p[1])) : null;
    refreshUi();
    return;
  }
  stroke = { before: ship.toJSON(), rev: ship.revision, last: p };
  if (isBrushTool()) paintAt(p);
  else if (isLineTool()) line = { start: nearestLattice(p[0], p[1]), edges: [] };
  else if (tool === 'tür') ship.setDoor(nearestEdge(p[0], p[1]), true);
  else if (tool === 'tür-weg') ship.setDoor(nearestEdge(p[0], p[1]), false);
  dirty = true;
});
canvas.addEventListener('pointermove', (e) => {
  const rect = canvas.getBoundingClientRect();
  mouseScreen = [e.clientX - rect.left, e.clientY - rect.top];
  if (pan) {
    cam.x = pan.cx - (e.clientX - pan.sx) / cam.scale;
    cam.y = pan.cy - (e.clientY - pan.sy) / cam.scale;
    mouse = worldFromEvent(e);
    dirty = true;
    return;
  }
  const p = worldFromEvent(e);
  mouse = p;
  if (stroke && isBrushTool()) { paintAlong(stroke.last, p); stroke.last = p; }
  if (line) line.edges = straightLine(line.start, p[0], p[1]).edges;
  dirty = true;
  updateStatus();
});
function endPointer(e: PointerEvent): void {
  if (pan) { pan = null; canvas.classList.remove('pan'); return; }
  if (!stroke) return;
  if (line) {
    const p = worldFromEvent(e);
    applyEdges(line.edges.length ? line.edges : [nearestEdge(p[0], p[1])]);
    line = null;
  }
  if (ship.revision !== stroke.rev) commit(stroke.before);
  stroke = null;
  dirty = true;
}
canvas.addEventListener('pointerup', endPointer);
canvas.addEventListener('pointercancel', endPointer);
canvas.addEventListener('pointerleave', () => { if (!stroke && !pan) { mouse = null; dirty = true; } });
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  const rect = canvas.getBoundingClientRect();
  const sx = e.clientX - rect.left, sy = e.clientY - rect.top;
  const [wx, wy] = renderer.screenToWorld(cam, sx, sy);
  cam.scale = Math.max(3, Math.min(120, cam.scale * Math.exp(-e.deltaY * 0.0015)));
  cam.x = wx - (sx - renderer.w / 2) / cam.scale;
  cam.y = wy - (sy - renderer.h / 2) / cam.scale;
  dirty = true;
  updateStatus();
}, { passive: false });

window.addEventListener('keydown', (e) => {
  if ((e.target as HTMLElement).tagName === 'INPUT') return;
  const mod = e.metaKey || e.ctrlKey;
  if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return; }
  if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); return; }
  if (mod) return;
  if (e.key === ' ') { spaceDown = true; e.preventDefault(); return; }
  const t = TOOLS.find((x) => x.key === e.key);
  if (t) { setTool(t.id); return; }
  if (e.key === '[') setBrush(brush - 1);
  else if (e.key === ']') setBrush(brush + 1);
  else if (e.key.toLowerCase() === 'f') centerShip();
  else if (e.key === '?') toggleHelp();
  else if (e.key === 'Escape') { line = null; selectedCell = null; $('help').hidden = true; refreshUi(); }
});
window.addEventListener('keyup', (e) => { if (e.key === ' ') spaceDown = false; });

function centerShip(): void {
  if (!ship.floor.size) return;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const k of ship.floor) {
    const [x, y] = centroid(...parseCell(k));
    minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y);
  }
  cam.x = (minX + maxX) / 2; cam.y = (minY + maxY) / 2;
  cam.scale = Math.max(3, Math.min(60, Math.min((renderer.w - 40) / (maxX - minX + 4), (renderer.h - 160) / (maxY - minY + 4))));
  dirty = true;
}

// ---------- Oberfläche ----------
function setTool(id: ToolId): void { tool = id; line = null; refreshUi(); }
function setBrush(i: number): void { brush = Math.max(0, Math.min(BRUSHES.length - 1, i)); refreshUi(); }
function toggleHelp(): void { $('help').hidden = !$('help').hidden; }

$('tool-list').innerHTML = TOOLS.map((t) => `<button data-tool="${t.id}"><span class="sw" style="background:${t.color}"></span>${t.name}<kbd>${t.key}</kbd></button>`).join('');
$('brush-list').innerHTML = BRUSHES.map((b, i) => `<button data-brush="${i}">${b.label}</button>`).join('');
document.querySelectorAll<HTMLButtonElement>('[data-tool]').forEach((b) => (b.onclick = () => setTool(b.dataset.tool as ToolId)));
document.querySelectorAll<HTMLButtonElement>('[data-brush]').forEach((b) => (b.onclick = () => setBrush(Number(b.dataset.brush))));
$('undo').onclick = undo;
$('redo').onclick = redo;
$('new').onclick = () => { if (ship.floor.size === 0 || confirm('Leeres Schiff anfangen? (Rückgängig ist möglich.)')) replaceShip(new Ship()); };
$('example').onclick = () => { replaceShip(createDefaultShip()); centerShip(); };
$('export').onclick = () => {
  const blob = new Blob([JSON.stringify(ship.toJSON(), null, 1)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'schiff.json';
  a.click();
  URL.revokeObjectURL(a.href);
};
$('import').onclick = () => ($('file') as HTMLInputElement).click();
($('file') as HTMLInputElement).onchange = async (e) => {
  const input = e.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (!file) return;
  try { replaceShip(Ship.fromJSON(JSON.parse(await file.text()))); centerShip(); }
  catch (err) { alert(`Import fehlgeschlagen: ${(err as Error).message}`); }
};
$('help-btn').onclick = toggleHelp;
$('help-close').onclick = toggleHelp;

function refreshUi(): void {
  document.querySelectorAll<HTMLButtonElement>('[data-tool]').forEach((b) => b.classList.toggle('on', b.dataset.tool === tool));
  document.querySelectorAll<HTMLButtonElement>('[data-brush]').forEach((b) => {
    b.classList.toggle('on', Number(b.dataset.brush) === brush);
    b.disabled = !isBrushTool();
  });
  ($('undo') as HTMLButtonElement).disabled = undoStack.length === 0;
  ($('redo') as HTMLButtonElement).disabled = redoStack.length === 0;
  renderInfo();
  updateStatus();
  dirty = true;
}

function renderInfo(): void {
  const rooms = ship.rooms();
  const sel = selectedCell ? ship.roomAt(...parseCell(selectedCell)) : undefined;
  const noDoor = rooms.filter((r) => r.doors.length === 0);
  const hull = ship.hullEdges().length;
  let html = '';
  if (sel) {
    const idx = rooms.indexOf(sel) + 1;
    html += `<h3>Raum ${idx}</h3><div class="name">Typ: noch keiner</div><table>
      <tr><td>Bodenfelder</td><td>${sel.cells.length}</td></tr>
      <tr><td>Fläche</td><td>${(sel.cells.length * FIELD_AREA_M2).toFixed(0)} m²</td></tr>
      <tr><td>Türen</td><td>${sel.doors.length}</td></tr></table>
      ${sel.doors.length === 0 ? '<div class="warn">⚠ Kein Zugang: Raum hat keine Tür.</div>' : ''}
      <p>Raumtypen ergeben sich später aus den Maschinen darin (Meilenstein M2).</p><hr style="border:0;border-top:1px solid var(--line);margin:12px 0">`;
  }
  html += `<h3>Schiff</h3><table>
    <tr><td>Bodenfelder</td><td>${ship.floor.size}</td></tr>
    <tr><td>Fläche</td><td>${(ship.floor.size * FIELD_AREA_M2).toFixed(0)} m²</td></tr>
    <tr><td>Räume</td><td>${rooms.length}</td></tr>
    <tr><td>Wandkanten</td><td>${ship.walls.size}</td></tr>
    <tr><td>Türen</td><td>${ship.doors.size}</td></tr>
    <tr><td>Hüllenkanten</td><td>${hull}</td></tr></table>`;
  if (rooms.length > 1 && noDoor.length) html += `<div class="warn">⚠ ${noDoor.length} Raum/Räume ohne Tür</div>`;
  else if (rooms.length) html += '<div class="ok">✓ Alle Räume erreichbar über Türen</div>';
  if (!ship.floor.size) html += '<p>Wähle „Boden legen“ (2) und male los.</p>';
  $('info').innerHTML = html;
}

function updateStatus(): void {
  const t = TOOLS.find((x) => x.id === tool)!;
  let pos = '';
  if (mouse) {
    const [c, r] = pointToCell(mouse[0], mouse[1]);
    pos = ` · Feld <b>(${c}, ${r})</b>`;
  }
  const lineInfo = line && line.edges.length ? ` · Linie <b>${line.edges.length}</b> Kanten (${(line.edges.length * 1.4).toFixed(1)} m)` : '';
  $('status').innerHTML = `<b>${t.name}</b> – ${t.hint}${pos}${lineInfo} · Zoom ${cam.scale.toFixed(0)}`;
}

// ---------- Zeichnen ----------
function overlay(): Overlay {
  const ov: Overlay = { brushCells: [], brushMode: 'add', edgePreview: [], edgeMode: 'wall', latticeMarker: null, hoverRoom: null, selectedRoom: null };
  if (selectedCell) ov.selectedRoom = ship.roomAt(...parseCell(selectedCell)) ?? null;
  if (!mouse || pan) return ov;
  if (tool === 'auswahl') ov.hoverRoom = roomAtPoint(mouse);
  else if (isBrushTool()) { ov.brushCells = brushCells(mouse); ov.brushMode = tool === 'boden' ? 'add' : 'remove'; }
  else if (isLineTool()) {
    ov.edgeMode = tool === 'wand' ? 'wall' : 'remove';
    if (line) { ov.edgePreview = line.edges; ov.latticeMarker = line.start; }
    else { ov.latticeMarker = nearestLattice(mouse[0], mouse[1]); ov.edgePreview = [nearestEdge(mouse[0], mouse[1])]; }
  } else {
    ov.edgeMode = tool === 'tür' ? 'door' : 'remove';
    ov.edgePreview = [nearestEdge(mouse[0], mouse[1])];
  }
  return ov;
}

let lastRev = -1;
function frame(): void {
  if (ship.revision !== lastRev) { lastRev = ship.revision; renderInfo(); dirty = true; }
  if (dirty) { renderer.draw(ship, cam, overlay()); dirty = false; }
  requestAnimationFrame(frame);
}

function onResize(): void { renderer.resize(); dirty = true; }
window.addEventListener('resize', onResize);
onResize();
centerShip();
refreshUi();
void mouseScreen;
requestAnimationFrame(frame);
