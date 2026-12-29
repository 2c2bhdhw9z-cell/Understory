// Board elements: geometry, hit testing and one renderer that serves both the screen and SVG/PNG export.

export const INKS = [
  { id: 'ink', label: 'Ink' }, { id: 'grey', label: 'Grey', value: '#7f8c83' }, { id: 'moss', label: 'Moss', value: '#4f9c3c' },
  { id: 'lake', label: 'Lake', value: '#2b8bb5' }, { id: 'violet', label: 'Violet', value: '#8765d0' }, { id: 'berry', label: 'Berry', value: '#c53f76' },
  { id: 'red', label: 'Red', value: '#d94a3d' }, { id: 'clay', label: 'Clay', value: '#c4622f' }, { id: 'amber', label: 'Amber', value: '#d08f12' },
];
export const PAPERS = [
  { id: 'sun', label: 'Yellow', value: '#ffe48a' }, { id: 'leaf', label: 'Green', value: '#c8eaa8' }, { id: 'sky', label: 'Blue', value: '#bde2f6' },
  { id: 'rose', label: 'Pink', value: '#ffc8da' }, { id: 'lilac', label: 'Violet', value: '#dccfff' }, { id: 'peach', label: 'Orange', value: '#ffd0a3' },
];
export const PAPER_INK = '#1d2a1f';
export const FONT = 'Figtree, system-ui, sans-serif';
export const WIDTHS = { S: 2, M: 4, L: 8 };
export const HL_WIDTHS = { S: 12, M: 20, L: 32 };
export const TEXT_SIZES = { S: 16, M: 24, L: 40 };

export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
const inkValue = (id, theme) => INKS.find((c) => c.id === id)?.value || theme.ink;
export const paperValue = (id) => (PAPERS.find((c) => c.id === id) || PAPERS[0]).value;
export const BOXED = ['rect', 'ellipse', 'diamond', 'note', 'image', 'text', 'card'];
export const CARD_COLORS = { Note: '#5fa648', Task: '#d8941f', Event: '#3b93b8', Contact: '#9470d6', File: '#7b958a', Folder: '#b8733f', 'Journal entry': '#d15f8b', Board: '#2fa795' };
export const WRITABLE = ['rect', 'ellipse', 'diamond', 'note', 'text', 'arrow'];

// ------------------------------------------------------------------ text

let measurer;
export function textWidth(s, size, weight = 500) {
  measurer ||= document.createElement('canvas').getContext('2d');
  measurer.font = `${weight} ${size}px ${FONT}`;
  return measurer.measureText(s).width;
}

/** Word wrap; words longer than the line are split so nothing ever sticks out. */
export function wrap(text, width, size, weight) {
  const out = [];
  for (const para of String(text).split('\n')) {
    let line = '';
    for (const word of para.split(/(?<= )/)) {
      if (textWidth(line + word, size, weight) <= width + 0.5) { line += word; continue; }
      if (line) { out.push(line); line = ''; }
      let rest = word;
      while (textWidth(rest, size, weight) > width && rest.length > 1) {
        let n = rest.length - 1;
        while (n > 1 && textWidth(rest.slice(0, n), size, weight) > width) n--;
        out.push(rest.slice(0, n));
        rest = rest.slice(n);
      }
      line = rest;
    }
    out.push(line);
  }
  return out;
}

/** Font size a sticky note uses: it shrinks as the note fills up. */
export function noteLayout(el) {
  let size = 18;
  let lines = wrap(el.text || '', el.w - 24, size);
  while (size > 12 && lines.length * size * 1.3 > el.h - 24) { size -= 1; lines = wrap(el.text || '', el.w - 24, size); }
  return { size, lines };
}

/** Recomputes the size of an element after its text changed. */
export function fitElement(el) {
  if (el.type === 'text') {
    const w = el.auto === false ? el.w : Math.ceil(Math.min(640, Math.max(el.size * 2, ...String(el.text).split('\n').map((l) => textWidth(l, el.size) + 4))));
    return { ...el, w, h: Math.ceil(wrap(el.text, w, el.size).length * el.size * 1.3) };
  }
  if (el.type === 'note') {
    const { size, lines } = noteLayout(el);
    const need = Math.ceil(lines.length * size * 1.3 + 24);
    return need > el.h ? { ...el, h: need } : el;
  }
  return el;
}

// ------------------------------------------------------------------ geometry

export const centerOf = (el) => ({ x: el.x + el.w / 2, y: el.y + el.h / 2 });

/** Where a line from the middle of el towards `toward` leaves the shape, plus a small gap. */
export function edgePoint(el, toward, gap = 6) {
  const c = centerOf(el);
  const dx = toward.x - c.x;
  const dy = toward.y - c.y;
  const len = Math.hypot(dx, dy);
  if (!len) return c;
  const rx = Math.max(1, el.w / 2);
  const ry = Math.max(1, el.h / 2);
  let t;
  if (el.type === 'ellipse') t = 1 / Math.hypot(dx / rx, dy / ry);
  else if (el.type === 'diamond') t = 1 / (Math.abs(dx) / rx + Math.abs(dy) / ry);
  else t = Math.min(rx / (Math.abs(dx) || 1e-9), ry / (Math.abs(dy) || 1e-9));
  t = Math.min(1, t + gap / len);
  return { x: c.x + dx * t, y: c.y + dy * t };
}

/** The two drawn end points of a connector: bound ends follow their shapes. */
export function arrowEnds(el, byId) {
  const A = el.a.id && byId.get(el.a.id);
  const B = el.b.id && byId.get(el.b.id);
  const pa = A ? centerOf(A) : el.a;
  const pb = B ? centerOf(B) : el.b;
  return [A ? edgePoint(A, pb) : { x: el.a.x, y: el.a.y }, B ? edgePoint(B, pa) : { x: el.b.x, y: el.b.y }];
}

export function boundsOf(el, byId) {
  if (el.type === 'pen' || el.type === 'hl') {
    let x0 = Infinity; let y0 = Infinity; let x1 = -Infinity; let y1 = -Infinity;
    for (let i = 0; i < el.pts.length; i += 2) {
      x0 = Math.min(x0, el.pts[i]); x1 = Math.max(x1, el.pts[i]);
      y0 = Math.min(y0, el.pts[i + 1]); y1 = Math.max(y1, el.pts[i + 1]);
    }
    const p = el.sw / 2;
    return { x: x0 - p, y: y0 - p, w: x1 - x0 + p * 2, h: y1 - y0 + p * 2 };
  }
  if (el.type === 'arrow') {
    const [a, b] = arrowEnds(el, byId);
    return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) };
  }
  return { x: el.x, y: el.y, w: el.w, h: el.h };
}

export function unionBounds(els, byId) {
  if (!els.length) return null;
  let x0 = Infinity; let y0 = Infinity; let x1 = -Infinity; let y1 = -Infinity;
  for (const el of els) {
    const b = boundsOf(el, byId);
    x0 = Math.min(x0, b.x); y0 = Math.min(y0, b.y); x1 = Math.max(x1, b.x + b.w); y1 = Math.max(y1, b.y + b.h);
  }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

function segDist(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
}

/** 2 = on the ink or a filled area, 1 = inside an unfilled shape, 0 = miss. */
export function hitTest(el, p, tol, byId) {
  if (el.type === 'pen' || el.type === 'hl') {
    const q = el.pts;
    const reach = el.sw / 2 + tol;
    if (q.length === 2) return Math.hypot(p.x - q[0], p.y - q[1]) <= reach ? 2 : 0;
    for (let i = 0; i + 3 < q.length; i += 2) if (segDist(p.x, p.y, q[i], q[i + 1], q[i + 2], q[i + 3]) <= reach) return 2;
    return 0;
  }
  if (el.type === 'arrow') {
    const [a, b] = arrowEnds(el, byId);
    return segDist(p.x, p.y, a.x, a.y, b.x, b.y) <= el.sw / 2 + tol + 2 ? 2 : 0;
  }
  if (p.x < el.x - tol || p.y < el.y - tol || p.x > el.x + el.w + tol || p.y > el.y + el.h + tol) return 0;
  if (el.type === 'note' || el.type === 'image' || el.type === 'text' || el.type === 'card') return 2;
  const rx = el.w / 2;
  const ry = el.h / 2;
  const dx = p.x - el.x - rx;
  const dy = p.y - el.y - ry;
  let inside; let near;
  const band = tol + el.sw / 2 + 2;
  if (el.type === 'ellipse') {
    const r = Math.hypot(dx / (rx || 1), dy / (ry || 1));
    inside = r <= 1; near = Math.abs(r - 1) * Math.min(rx, ry) <= band;
  } else if (el.type === 'diamond') {
    const r = Math.abs(dx) / (rx || 1) + Math.abs(dy) / (ry || 1);
    inside = r <= 1; near = Math.abs(r - 1) * Math.min(rx, ry) * 0.7 <= band;
  } else {
    inside = Math.abs(dx) <= rx && Math.abs(dy) <= ry;
    near = Math.min(Math.abs(Math.abs(dx) - rx), Math.abs(Math.abs(dy) - ry)) <= band;
  }
  if (near || (inside && el.fill !== 'none')) return 2;
  return inside ? 1 : 0;
}

/** Topmost element under p; lines and filled things win over the empty inside of a frame. */
export function pick(els, p, tol, byId) {
  let inner = null;
  for (let i = els.length - 1; i >= 0; i--) {
    const h = hitTest(els[i], p, tol, byId);
    if (h === 2) return inner && smaller(inner, els[i], byId) ? inner : els[i];
    if (h === 1 && (!inner || smaller(els[i], inner, byId))) inner = els[i];
  }
  return inner;
}
const smaller = (a, b, byId) => { const A = boundsOf(a, byId); const B = boundsOf(b, byId); return A.x >= B.x && A.y >= B.y && A.x + A.w <= B.x + B.w && A.y + A.h <= B.y + B.h; };

/** Ramer–Douglas–Peucker, to keep freehand strokes small. */
export function simplify(pts, eps = 0.6) {
  const n = pts.length / 2;
  if (n < 3) return pts.map((v) => Math.round(v * 10) / 10);
  const keep = new Uint8Array(n);
  keep[0] = keep[n - 1] = 1;
  const stack = [[0, n - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    let far = 0; let at = -1;
    for (let i = a + 1; i < b; i++) {
      const d = segDist(pts[i * 2], pts[i * 2 + 1], pts[a * 2], pts[a * 2 + 1], pts[b * 2], pts[b * 2 + 1]);
      if (d > far) { far = d; at = i; }
    }
    if (far > eps) { keep[at] = 1; stack.push([a, at], [at, b]); }
  }
  const out = [];
  for (let i = 0; i < n; i++) if (keep[i]) out.push(Math.round(pts[i * 2] * 10) / 10, Math.round(pts[i * 2 + 1] * 10) / 10);
  return out;
}

export function strokePath(q) {
  if (q.length <= 2) return `M${q[0]} ${q[1]}l0.1 0`;
  let d = `M${q[0]} ${q[1]}`;
  for (let i = 2; i + 3 < q.length; i += 2) d += `Q${q[i]} ${q[i + 1]} ${(q[i] + q[i + 2]) / 2} ${(q[i + 1] + q[i + 3]) / 2}`;
  return d + `L${q[q.length - 2]} ${q[q.length - 1]}`;
}

// ------------------------------------------------------------------ drawing (a tiny virtual tree)

export const v = (tag, attrs, ...kids) => ({ tag, attrs: attrs || {}, kids: kids.flat().filter((k) => k !== null && k !== undefined && k !== false) });

export const toPreact = (node, h) => (typeof node === 'string' ? node : h(node.tag, node.attrs, ...node.kids.map((k) => toPreact(k, h))));

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '');
export function toMarkup(node) {
  if (typeof node === 'string') return esc(node);
  const attrs = Object.entries(node.attrs).filter(([k, val]) => k !== 'key' && !k.startsWith('data-') && val !== undefined && val !== null && val !== false)
    .map(([k, val]) => ` ${k}="${esc(val)}"`).join('');
  return `<${node.tag}${attrs}>${node.kids.map(toMarkup).join('')}</${node.tag}>`;
}

function textBlock(lines, { x, top, size, fill, anchor = 'start', weight = 500 }) {
  const lh = size * 1.3;
  return v('text', { 'font-family': FONT, 'font-size': size, 'font-weight': weight, fill, 'text-anchor': anchor, style: 'white-space:pre;user-select:none' },
    lines.map((line, i) => v('tspan', { x, y: Math.round((top + i * lh + size * 0.98) * 10) / 10 }, line)));
}

/**
 * theme: {ink, bg}. opts.editing hides the text being typed, opts.src(el) resolves a picture's address
 * (null = the file is gone).
 */
export function drawElement(el, byId, theme, opts = {}) {
  const color = inkValue(el.color, theme);
  const hideText = opts.editing === el.id;
  const common = { 'data-id': el.id, 'data-type': el.type, opacity: opts.fading?.has(el.id) ? 0.25 : undefined };
  if (el.type === 'pen' || el.type === 'hl') {
    return v('path', { ...common, d: strokePath(el.pts), fill: 'none', stroke: color, 'stroke-width': el.sw, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'stroke-opacity': el.type === 'hl' ? 0.38 : undefined });
  }
  if (el.type === 'arrow') {
    const [a, b] = arrowEnds(el, byId);
    const angle = Math.atan2(b.y - a.y, b.x - a.x);
    const size = 8 + el.sw * 2;
    const head = (s) => `M${b.x - size * Math.cos(angle - s)} ${b.y - size * Math.sin(angle - s)}L${b.x} ${b.y}`;
    const label = el.text && !hideText ? el.text.split('\n') : null;
    const lw = label ? Math.max(...label.map((l) => textWidth(l, 14))) + 12 : 0;
    const mx = (a.x + b.x) / 2;
    const my = (a.y + b.y) / 2;
    return v('g', common,
      v('path', { d: `M${a.x} ${a.y}L${b.x} ${b.y}${el.head ? head(0.5) + head(-0.5) : ''}`, fill: 'none', stroke: color, 'stroke-width': el.sw, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }),
      label && v('rect', { x: mx - lw / 2, y: my - label.length * 9.1 - 3, width: lw, height: label.length * 18.2 + 6, rx: 6, fill: theme.bg }),
      label && textBlock(label, { x: mx, top: my - label.length * 9.1, size: 14, fill: theme.ink, anchor: 'middle' }));
  }
  if (el.type === 'note') {
    const { size, lines } = noteLayout(el);
    return v('g', common,
      v('rect', { x: el.x + 2, y: el.y + 5, width: el.w, height: el.h, rx: 6, fill: '#000000', 'fill-opacity': 0.18 }),
      v('rect', { x: el.x, y: el.y, width: el.w, height: el.h, rx: 6, fill: paperValue(el.color) }),
      !hideText && textBlock(lines, { x: el.x + 12, top: el.y + 12, size, fill: PAPER_INK }));
  }
  if (el.type === 'text') {
    return v('g', common,
      v('rect', { x: el.x, y: el.y, width: el.w, height: el.h, fill: 'transparent' }),
      !hideText && textBlock(wrap(el.text, el.w, el.size), { x: el.x, top: el.y, size: el.size, fill: color }));
  }
  if (el.type === 'image') {
    const href = opts.src ? opts.src(el) : null;
    if (href) return v('image', { ...common, href, x: el.x, y: el.y, width: el.w, height: el.h, preserveAspectRatio: 'none' });
    return v('g', common,
      v('rect', { x: el.x, y: el.y, width: el.w, height: el.h, rx: 8, fill: theme.bg, stroke: theme.ink, 'stroke-dasharray': '6 6', 'stroke-opacity': 0.5 }),
      textBlock(wrap(`Picture not found: ${el.name}`, el.w - 16, 14), { x: el.x + el.w / 2, top: el.y + el.h / 2 - 18, size: 14, fill: theme.ink, anchor: 'middle' }));
  }
  if (el.type === 'card') {
    const accent = CARD_COLORS[el.label] || '#8c9a2e';
    const lines = wrap(el.title || '(untitled)', el.w - 32, 15, 600).slice(0, Math.max(1, Math.floor((el.h - 36) / 19.5)));
    return v('g', common,
      v('rect', { x: el.x, y: el.y, width: el.w, height: el.h, rx: 10, fill: theme.surface || theme.bg, stroke: accent, 'stroke-width': 1.5 }),
      v('rect', { x: el.x + 8, y: el.y + 10, width: 4, height: Math.max(4, el.h - 20), rx: 2, fill: accent }),
      textBlock([String(el.label).toUpperCase()], { x: el.x + 20, top: el.y + 10, size: 11, weight: 600, fill: accent }),
      textBlock(lines, { x: el.x + 20, top: el.y + 30, size: 15, weight: 600, fill: theme.ink }));
  }
  const fill = el.fill === 'solid' ? color : el.fill === 'tint' ? color : 'none';
  const paint = { fill, 'fill-opacity': el.fill === 'tint' ? 0.16 : undefined, stroke: color, 'stroke-width': el.sw, 'stroke-linejoin': 'round' };
  const cx = el.x + el.w / 2;
  const cy = el.y + el.h / 2;
  const shape = el.type === 'rect' ? v('rect', { x: el.x, y: el.y, width: el.w, height: el.h, rx: Math.min(10, el.w / 4, el.h / 4), ...paint })
    : el.type === 'ellipse' ? v('ellipse', { cx, cy, rx: el.w / 2, ry: el.h / 2, ...paint })
      : v('path', { d: `M${cx} ${el.y}L${el.x + el.w} ${cy}L${cx} ${el.y + el.h}L${el.x} ${cy}Z`, ...paint });
  let label = null;
  if (el.text && !hideText) {
    const lines = wrap(el.text, Math.max(30, el.w * (el.type === 'rect' ? 0.9 : 0.66)), 17, 600);
    const solidInk = el.color === 'ink' || !el.color ? theme.bg : '#ffffff';
    label = textBlock(lines, { x: cx, top: cy - (lines.length * 17 * 1.3) / 2, size: 17, weight: 600, anchor: 'middle', fill: el.fill === 'solid' ? solidInk : theme.ink });
  }
  return v('g', common, shape, label);
}
