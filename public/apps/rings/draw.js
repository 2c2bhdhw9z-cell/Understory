/** Draws the trunk cross-section as SVG: one ring per day (oldest in the middle), thickness = how much happened. */
import { colorOf, parseDay } from './model.js';

const C = 300; // centre of the 600×600 drawing
const R = 258; // nominal radius of the wood
const PITH = 16;

export const WOOD = {
  dark: { core: '#3a2a1c', edge: '#5b452f', grain: '#22180f', bark: '#2a1c11', barkLine: '#6e4f34', ray: '#2a1d12', text: '#f1e6d2', halo: '#24190f' },
  light: { core: '#efdcb8', edge: '#dcc092', grain: '#a98a5e', bark: '#7a5536', barkLine: '#4f341f', ray: '#b89a6c', text: '#3a2a18', halo: '#f4e6c8' },
};

/** A gentle, per-person irregularity. Multiplying every radius by it keeps rings from ever crossing. */
export function shaper(seed) {
  let h = 2166136261;
  for (const c of String(seed)) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
  const p = [h % 628, (h >>> 8) % 628, (h >>> 16) % 628].map((n) => n / 100);
  return (a) => 1 + 0.032 * Math.sin(2 * a + p[0]) + 0.02 * Math.sin(3 * a + p[1]) + 0.011 * Math.sin(7 * a + p[2]);
}

const n = (v) => Math.round(v * 10) / 10;
const pt = (f, r, a) => `${n(C + Math.cos(a) * r * f(a))} ${n(C + Math.sin(a) * r * f(a))}`;
const loop = (f, r, a0, a1, steps) => Array.from({ length: steps + 1 }, (_, i) => pt(f, r, a0 + ((a1 - a0) * i) / steps));
export const circle = (f, r) => `M${loop(f, r, 0, Math.PI * 2, 120).join('L')}Z`;
export const annulus = (f, r0, r1) => circle(f, r1) + circle(f, r0);
const sector = (f, r0, r1, a0, a1) => {
  const steps = Math.max(2, Math.ceil((a1 - a0) * 20));
  return `M${loop(f, r1, a0, a1, steps).join('L')}L${loop(f, r0, a1, a0, steps).join('L')}Z`;
};

/** Ring boundaries: bounds[i]..bounds[i+1] is day i. */
export function ringBounds(counts) {
  const weight = counts.map((c) => (c ? 1.2 + 1.6 * Math.sqrt(c) : 0.5));
  const total = weight.reduce((a, b) => a + b, 0) || 1;
  const bounds = [PITH];
  for (const w of weight) bounds.push(bounds.at(-1) + ((R - PITH) * w) / total);
  return bounds;
}

/** Which ring is under a point given in drawing coordinates, or -1. */
export function ringAt(f, bounds, x, y) {
  const a = Math.atan2(y - C, x - C);
  const r = Math.hypot(x - C, y - C) / f(a);
  if (r < PITH * 0.6 || r > bounds.at(-1) + 6) return -1;
  for (let i = bounds.length - 2; i >= 0; i--) if (r >= bounds[i]) return i;
  return 0;
}

const shares = (items) => {
  const by = new Map();
  for (const it of items) by.set(it.app, (by.get(it.app) || 0) + 1);
  return [...by].sort((a, b) => a[0].localeCompare(b[0]));
};

const labelFor = (day, i, count) => {
  const d = parseDay(day);
  if (count <= 7) return d.toLocaleDateString([], { weekday: 'short' });
  if (count <= 31) return (count - 1 - i) % 7 === 0 ? d.toLocaleDateString([], { day: 'numeric', month: 'short' }) : '';
  return d.getDate() === 1 ? d.toLocaleDateString([], { month: 'short' }) : '';
};

/**
 * days: [{ day, items }] oldest first. only: highlight one app (others fade). upto: draw the tree as it stood after
 * that many days, with the bark around it (the rings keep their places, so a replay only adds to the outside).
 * Returns { markup (inside an <svg viewBox="0 0 600 600">), bounds, shape }.
 */
export function drawTrunk({ days, seed, theme, only = null, upto = days.length }) {
  const w = WOOD[theme] || WOOD.dark;
  const f = shaper(seed);
  const bounds = ringBounds(days.map((d) => d.items.length));
  const out = [];
  out.push(`<defs><radialGradient id="rings-wood-${theme}" cx="${C}" cy="${C}" r="${R}" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="${w.core}"/><stop offset="1" stop-color="${w.edge}"/></radialGradient></defs>`);
  const edge = bounds[Math.min(upto, days.length)];
  out.push(`<path d="${circle(f, edge + 11)}" fill="${w.bark}" stroke="${w.barkLine}" stroke-width="2.5" stroke-dasharray="17 4 5 3"/>`);
  out.push(`<path d="${circle(f, edge + 3)}" fill="url(#rings-wood-${theme})" stroke="${w.barkLine}" stroke-width="1.5"/>`);
  // medullary rays
  for (let i = 0; i < 11; i++) {
    const a = i * 0.5712 + (i % 3) * 0.13;
    const from = PITH + 6 + (i % 4) * 22;
    const to = edge - (i % 3) * 30;
    if (to > from) out.push(`<path d="M${pt(f, from, a)}L${pt(f, to, a + 0.012)}" stroke="${w.ray}" stroke-width="0.8" opacity="0.45" fill="none"/>`);
  }
  days.slice(0, upto).forEach((d, i) => {
    const r0 = bounds[i];
    const r1 = bounds[i + 1];
    const gap = Math.min(1.2, (r1 - r0) * 0.22);
    let a = -Math.PI / 2;
    const parts = shares(d.items);
    for (const [app, count] of parts) {
      const span = (count / d.items.length) * Math.PI * 2;
      const pad = parts.length > 1 ? Math.min(0.02, span * 0.2) : 0;
      const fade = only && only !== app ? 0.16 : 0.93;
      if (parts.length === 1) out.push(`<path d="${annulus(f, r0 + gap, r1 - gap)}" fill="${colorOf(app)}" fill-rule="evenodd" opacity="${fade}"/>`);
      else out.push(`<path d="${sector(f, r0 + gap, r1 - gap, a + pad, a + span - pad)}" fill="${colorOf(app)}" opacity="${fade}"/>`);
      a += span;
    }
    out.push(`<path d="${circle(f, r1)}" fill="none" stroke="${w.grain}" stroke-width="${days.length > 45 ? 0.6 : 1.1}" opacity="0.8"/>`);
  });
  out.push(`<path d="${circle(f, PITH * 0.45)}" fill="${w.grain}"/>`);
  days.forEach((d, i) => {
    const label = i < upto && labelFor(d.day, i, days.length);
    if (!label) return;
    const r = (bounds[i] + bounds[i + 1]) / 2;
    out.push(`<text x="${C}" y="${n(C + r * f(Math.PI / 2))}" font-family="Figtree, system-ui, sans-serif" font-size="10" font-weight="600" text-anchor="middle" dominant-baseline="central" fill="${w.text}" stroke="${w.halo}" stroke-width="3" paint-order="stroke" style="pointer-events:none">${label}</text>`);
  });
  return { markup: out.join(''), bounds, shape: f };
}

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/** A self-contained picture of the trunk with a title and a legend, for saving to Pictures. */
export function poster({ days, seed, theme, title, subtitle, legend }) {
  const bg = theme === 'light' ? '#fbfcf8' : '#17211c';
  const ink = theme === 'light' ? '#1d2a21' : '#e8efe4';
  const soft = theme === 'light' ? '#526457' : '#93a595';
  const { markup } = drawTrunk({ days, seed, theme });
  const rows = Math.ceil(legend.length / 4);
  const height = 710 + rows * 24 + 20;
  const keys = legend.map(([app, name, count], i) => {
    const x = 40 + (i % 4) * 135;
    const y = 712 + Math.floor(i / 4) * 24;
    return `<rect x="${x}" y="${y}" width="12" height="12" rx="3" fill="${colorOf(app)}"/><text x="${x + 18}" y="${y + 10}" font-size="13" fill="${ink}">${esc(name)} ${count}</text>`;
  }).join('');
  return { width: 600, height, svg: `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="${height}" viewBox="0 0 600 ${height}" font-family="Figtree, system-ui, sans-serif"><rect width="600" height="${height}" fill="${bg}"/><text x="300" y="42" font-family="Fraunces, Georgia, serif" font-size="24" font-weight="600" text-anchor="middle" fill="${ink}">${esc(title)}</text><text x="300" y="66" font-size="13" text-anchor="middle" fill="${soft}">${esc(subtitle)}</text><g transform="translate(0 86)">${markup}</g>${keys}</svg>` };
}
