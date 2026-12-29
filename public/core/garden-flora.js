/** One plant drawing per item: SVG in an 80 × 96 box rooted at (40, 92). The same item always looks the same. */
import { hashText, seeded } from './garden-scene.js';

const f = (n) => n.toFixed(1);
const soil = '<ellipse cx="40" cy="92" rx="23" ry="4" fill="#000" opacity=".32"/>';

/** A pointed leaf from (x, y) towards angle a. */
function leaf(x, y, len, wid, a, fill, edge = '') {
  const dx = Math.cos(a);
  const dy = Math.sin(a);
  const mx = x + dx * len * 0.5;
  const my = y + dy * len * 0.5;
  const tx = x + dx * len;
  const ty = y + dy * len;
  return `<path d="M${f(x)} ${f(y)}Q${f(mx - dy * wid)} ${f(my + dx * wid)} ${f(tx)} ${f(ty)}Q${f(mx + dy * wid)} ${f(my - dx * wid)} ${f(x)} ${f(y)}Z" fill="${fill}"${edge}/>`;
}

const stroke = (d, color, width) => `<path d="${d}" fill="none" stroke="${color}" stroke-width="${width}" stroke-linecap="round"/>`;

/** One arching frond: a rib with paired leaflets that shrink towards the tip. */
function frond(cx, cy, x, y, size, color, rib) {
  const at = (t) => [(1 - t) ** 2 * 40 + 2 * (1 - t) * t * cx + t * t * x, (1 - t) ** 2 * 91 + 2 * (1 - t) * t * cy + t * t * y];
  const slope = (t) => Math.atan2(2 * (1 - t) * (cy - 91) + 2 * t * (y - cy), 2 * (1 - t) * (cx - 40) + 2 * t * (x - cx));
  const edge = ` stroke="${rib}" stroke-width=".55"`;
  let out = '';
  for (let t = 0.17; t < 0.96; t += 0.082) {
    const [px, py] = at(t);
    const l = size * (1 - t * 0.7);
    out += leaf(px, py, l, l * 0.34, slope(t) + 1.18, color, edge) + leaf(px, py, l, l * 0.34, slope(t) - 1.18, color, edge);
  }
  return out + leaf(x, y, size * 0.45, size * 0.14, slope(1), color, edge) + stroke(`M40 91Q${f(cx)} ${f(cy)} ${f(x)} ${f(y)}`, rib, 1.4);
}

function fern(r) {
  const greens = ['#7fc453', '#a3da6c', '#66b046'];
  let out = '';
  // Outer fronds first, so that the upright ones sit in front of them.
  for (const [i, u] of [0, 1, 0.2, 0.8, 0.5].entries()) {
    const a = -Math.PI / 2 + (u - 0.5) * 2.3 + r.between(-0.08, 0.08);
    const len = r.between(56, 68) * (1 - Math.abs(u - 0.5) * 0.14);
    const x = 40 + Math.cos(a) * len * 0.8;
    const y = 91 + Math.sin(a) * len + Math.abs(Math.cos(a)) * len * 0.56;
    out += frond(40 + Math.cos(a) * len * 0.18, 91 + Math.sin(a) * len * 1.3, x, y, 13.5, greens[i % greens.length], '#2f6b2c');
  }
  // A young fiddlehead still unrolling: the mark of a note.
  const side = r() < 0.5 ? -1 : 1;
  const curl = `M40 90C${40 + side * 3} 70 ${40 + side * 2} 46 ${40 + side * 11} 42s${side * 11} 7 ${side * 3} 11-${side * 9}-4-${side * 2}-5`;
  return out + stroke(curl, '#2f6b2c', 4.4) + stroke(curl, '#dcf5a2', 2.4);
}

function toadstool(x, y, s, cap, dots, r, done = false) {
  const top = y - s * 1.02;
  let out = `<path d="M${f(x - s * 0.17)} ${y}C${f(x - s * 0.06)} ${f(y - s * 0.4)} ${f(x - s * 0.14)} ${f(y - s * 0.7)} ${f(x - s * 0.13)} ${f(top + 4)}H${f(x + s * 0.13)}C${f(x + s * 0.14)} ${f(y - s * 0.7)} ${f(x + s * 0.06)} ${f(y - s * 0.4)} ${f(x + s * 0.17)} ${y}Z" fill="#efe4c8"/>`;
  out += `<ellipse cx="${f(x)}" cy="${f(top + 2)}" rx="${f(s * 0.46)}" ry="${f(s * 0.09)}" fill="#c9b893"/>`;
  out += `<path d="M${f(x - s * 0.62)} ${f(top + 2)}C${f(x - s * 0.62)} ${f(top - s * 0.78)} ${f(x + s * 0.62)} ${f(top - s * 0.78)} ${f(x + s * 0.62)} ${f(top + 2)}Q${f(x)} ${f(top + s * 0.14)} ${f(x - s * 0.62)} ${f(top + 2)}Z" fill="${cap}" stroke="rgba(40,20,10,.35)" stroke-width="1"/>`;
  out += `<path d="M${f(x - s * 0.42)} ${f(top - s * 0.3)}Q${f(x - s * 0.1)} ${f(top - s * 0.52)} ${f(x + s * 0.2)} ${f(top - s * 0.46)}" fill="none" stroke="#fff" stroke-opacity=".35" stroke-width="2" stroke-linecap="round"/>`;
  if (!done) for (let i = 0; i < dots; i++) out += `<ellipse cx="${f(x + r.between(-s * 0.4, s * 0.4))}" cy="${f(top - r.between(s * 0.06, s * 0.4))}" rx="${f(r.between(1.4, 2.8))}" ry="${f(r.between(1, 2))}" fill="#fbf3df" opacity=".9"/>`;
  return out;
}

function mushroom(r, item) {
  const done = !!item.doc?.done;
  const cap = done ? '#8ea684' : ['#c07c52', '#d19c3f', '#e0803a', '#d5553d'][item.doc?.priority || 0] || '#c07c52';
  const side = r() < 0.5 ? -1 : 1;
  let out = toadstool(40 + side * 19, 91, 20, cap, 3, r, done) + toadstool(40 - side * 5, 92, r.between(36, 42), cap, 5, r, done);
  if (done) out += stroke(`M${f(40 - side * 5 - 9)} 42l6 6 12-12`, '#f6eedb', 4);
  return out;
}

const PETALS = { '.png': '#7cc4dc', '.jpg': '#7cc4dc', '.jpeg': '#7cc4dc', '.gif': '#7cc4dc', '.svg': '#7cc4dc', '.webp': '#7cc4dc', '.mp3': '#e58bac', '.wav': '#e58bac', '.ogg': '#e58bac', '.md': '#f6eedb', '.txt': '#f6eedb', '.js': '#b4a3ee', '.json': '#b4a3ee', '.html': '#b4a3ee', '.css': '#b4a3ee', '.py': '#b4a3ee', '.csv': '#a9d68b', '.pdf': '#f0936a' };

function bloom(x, y, size, color, r) {
  let out = '';
  const turn = r() * 6;
  for (let i = 0; i < 6; i++) out += leaf(x, y, size, size * 0.52, turn + (i / 6) * Math.PI * 2, color, ' stroke="rgba(60,30,30,.28)" stroke-width=".8"');
  return `${out}<circle cx="${f(x)}" cy="${f(y)}" r="${f(size * 0.3)}" fill="#ffc94d" stroke="#8a5a14" stroke-width=".9"/>`;
}

function flower(r, item) {
  const color = PETALS[item.ext] || '#f2b552';
  const lean = r.between(-9, 9);
  let out = '';
  for (const [dx, top, size] of [[lean, 34 + r.between(-4, 6), 15], [-17 - r.between(0, 5), 56 + r.between(-4, 6), 10], [18 + r.between(0, 4), 62 + r.between(-4, 6), 9]]) {
    out += stroke(`M40 91Q${f(40 + dx * 0.2)} ${f((91 + top) / 2)} ${f(40 + dx)} ${f(top)}`, '#5f9a4a', 2.2);
    out += bloom(40 + dx, top, size, color, r);
  }
  return out + leaf(40, 88, 22, 6.5, -2.55, '#6fb057') + leaf(40, 84, 20, 6, -0.55, '#5c9a4a');
}

function bush(r, item) {
  const berry = /^#[0-9a-f]{6}$/i.test(item.doc?.color || '') ? item.doc.color : '#d4577f';
  let out = stroke('M40 92C39 82 34 74 26 68M40 90c2-10 8-16 16-22M40 92V62', '#7a5538', 2.6);
  const greens = ['#4f8f46', '#66a852', '#7fbb60'];
  for (let i = 0; i < 34; i++) {
    const a = r() * Math.PI * 2;
    const d = Math.sqrt(r());
    out += leaf(40 + Math.cos(a) * d * 25, 64 + Math.sin(a) * d * 17, r.between(10, 15), r.between(4, 6), a + r.between(-0.6, 0.6), greens[i % 3]);
  }
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + r.between(-0.3, 0.3);
    const d = r.between(0.3, 0.95);
    const x = 40 + Math.cos(a) * d * 25;
    const y = 63 + Math.sin(a) * d * 17;
    out += `<circle cx="${f(x)}" cy="${f(y)}" r="4" fill="${berry}" stroke="rgba(30,0,10,.45)" stroke-width=".9"/><circle cx="${f(x - 1.2)}" cy="${f(y - 1.3)}" r="1.1" fill="#fff" opacity=".75"/>`;
  }
  return out;
}

function moss(r) {
  let out = '';
  for (let i = 0; i < 6; i++) {
    const x = 40 + r.between(-20, 20);
    const top = r.between(52, 68);
    const tip = x + r.between(-6, 6);
    out += stroke(`M${f(x)} 86Q${f(x + r.between(-4, 4))} ${f((86 + top) / 2)} ${f(tip)} ${f(top)}`, '#a8743c', 1.3) + `<ellipse cx="${f(tip)}" cy="${f(top - 2)}" rx="2.3" ry="3.6" fill="#e0a548"/>`;
  }
  const greens = ['#5c8c3c', '#76a847', '#92c257'];
  for (const [x, y, rad] of [[24, 87, 10], [56, 87, 11], [33, 82, 12], [48, 81, 13], [40, 88, 13]]) {
    out += `<ellipse cx="${x}" cy="${y}" rx="${rad}" ry="${f(rad * 0.66)}" fill="${greens[Math.floor(r() * 3)]}"/>`;
    for (let i = 0; i < 14; i++) out += `<circle cx="${f(x + r.between(-rad, rad) * 0.85)}" cy="${f(y + r.between(-rad, rad) * 0.5)}" r="1.3" fill="#c3e48c" opacity=".8"/>`;
  }
  return out;
}

function pebbles(r, item) {
  const tint = /^#[0-9a-f]{6}$/i.test(item.doc?.color || '') ? item.doc.color : r.pick(['#a9b4a8', '#b9aa93', '#9fadb6']);
  const stone = (cx, cy, rx, ry) => `<ellipse cx="${f(cx)}" cy="${f(cy)}" rx="${rx}" ry="${ry}" fill="${tint}" stroke="rgba(20,30,25,.5)" stroke-width="1.2"/><ellipse cx="${f(cx - rx * 0.25)}" cy="${f(cy - ry * 0.4)}" rx="${f(rx * 0.45)}" ry="${f(ry * 0.25)}" fill="#fff" opacity=".35"/>`;
  return stone(40, 83, 19, 9) + stone(40 + r.between(-4, 4), 70, 14, 7) + stone(40 + r.between(-4, 4), 60, 9, 5.5)
    + leaf(52, 89, 14, 5, -0.7, '#76a847') + leaf(27, 89, 13, 5, -2.4, '#8fbf58');
}

const DRAW = { note: fern, task: mushroom, file: flower, event: bush, moss, pebble: pebbles };

export function drawPlant(item) {
  const r = seeded(hashText(item.key));
  return `<svg viewBox="0 0 80 96" width="100%" height="100%">${soil}<g class="garden-growth">${(DRAW[item.kind] || moss)(r, item)}</g></svg>`;
}
