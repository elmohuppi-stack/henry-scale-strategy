// Halbrealistischer Weltraum-Hintergrund (Bildschirmkoordinaten, gecacht pro Größe).

export function rng(seed: number): () => number {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function makeBackground(w: number, h: number, dpr: number): HTMLCanvasElement {
  const cv = document.createElement('canvas');
  cv.width = Math.ceil(w * dpr); cv.height = Math.ceil(h * dpr);
  const g = cv.getContext('2d')!;
  g.scale(dpr, dpr);
  const base = g.createLinearGradient(0, 0, w, h);
  base.addColorStop(0, '#04060b'); base.addColorStop(1, '#070a12');
  g.fillStyle = base; g.fillRect(0, 0, w, h);

  for (const [x, y, rad, col] of [[0.2, 0.25, 0.45, '60,40,110'], [0.75, 0.15, 0.35, '20,80,110'], [0.55, 0.7, 0.4, '90,40,70']] as const) {
    const n = g.createRadialGradient(w * x, h * y, 0, w * x, h * y, w * rad);
    n.addColorStop(0, `rgba(${col},.16)`); n.addColorStop(1, `rgba(${col},0)`);
    g.fillStyle = n; g.fillRect(0, 0, w, h);
  }
  const r = rng(11);
  const count = Math.round((w * h) / 900);
  for (let i = 0; i < count; i++) {
    const x = r() * w, y = r() * h, s = r() ** 3 * 1.6 + 0.3, a = 0.25 + r() * 0.75, t = r();
    g.fillStyle = t < 0.1 ? `rgba(255,210,170,${a})` : t < 0.2 ? `rgba(170,200,255,${a})` : `rgba(255,255,255,${a})`;
    g.fillRect(x, y, s, s);
  }
  // Gasriese unten rechts
  const px = w * 0.9, py = h * 1.02, pr = Math.min(w, h) * 0.38;
  const atm = g.createRadialGradient(px, py, pr * 0.95, px, py, pr * 1.12);
  atm.addColorStop(0, 'rgba(255,190,130,.22)'); atm.addColorStop(1, 'rgba(255,190,130,0)');
  g.fillStyle = atm; g.beginPath(); g.arc(px, py, pr * 1.12, 0, 7); g.fill();
  g.save(); g.beginPath(); g.arc(px, py, pr, 0, 7); g.clip();
  g.fillStyle = '#7a4f34'; g.fillRect(px - pr, py - pr, pr * 2, pr * 2);
  const br = rng(17);
  for (let i = 0; i < 26; i++) {
    const y = py - pr + br() * pr * 2, hh = pr * (0.02 + br() * 0.08);
    g.fillStyle = ['rgba(214,170,120,.4)', 'rgba(120,70,45,.4)', 'rgba(240,210,170,.28)', 'rgba(90,55,40,.4)'][i % 4];
    g.beginPath(); g.ellipse(px, y, pr * 1.2, hh, -0.18, 0, 7); g.fill();
  }
  const sh = g.createRadialGradient(px - pr * 0.55, py - pr * 0.55, pr * 0.1, px - pr * 0.2, py - pr * 0.2, pr * 1.35);
  sh.addColorStop(0, 'rgba(0,0,0,0)'); sh.addColorStop(0.55, 'rgba(0,0,0,.3)'); sh.addColorStop(1, 'rgba(0,0,0,.94)');
  g.fillStyle = sh; g.fillRect(px - pr, py - pr, pr * 2, pr * 2);
  g.restore();
  return cv;
}
