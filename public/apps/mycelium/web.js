// The living web: a small force simulation drawn on a canvas, with glowing threads and travelling nutrients.
import { isPhone, isTouch } from '/core/device.js';

export const TYPE_COLORS = {
  Note: '#5fa648', Task: '#d8941f', Event: '#3b93b8', Contact: '#9470d6', File: '#7b958a', Folder: '#b8733f',
  'Journal entry': '#d15f8b', Board: '#2fa795',
};
const EXTRA = ['#8c9a2e', '#c4593f', '#5b7bd0', '#a95aa8', '#3f9f6f', '#b0842c'];
const hash = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; };
export const colorFor = (label) => TYPE_COLORS[label] || EXTRA[hash(label) % EXTRA.length];
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const quad = (a, c, b, u) => ({ x: (1 - u) * (1 - u) * a.x + 2 * (1 - u) * u * c.x + u * u * b.x, y: (1 - u) * (1 - u) * a.y + 2 * (1 - u) * u * c.y + u * u * b.y });

/**
 * on: {select(ref|null), open(ref), link(a, b), menu(event, ref), moved(ref, x, y), hover(ref|null)}
 */
export function createWeb(canvas, host, on) {
  const nodes = new Map();
  let edges = [];
  let view = { x: 0, y: 0, z: 1 };
  let width = 0; let height = 0;
  let hover = null; let selected = null; let matches = null; let path = null; let linking = null; let drag = null; let glide = null;
  let theme = {};
  let raf = 0;
  let fitted = false;
  let userMoved = false;
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const g = canvas.getContext('2d');

  const readTheme = () => {
    const cs = getComputedStyle(document.documentElement);
    const v = (n, f) => cs.getPropertyValue(n).trim() || f;
    const light = document.documentElement.dataset.theme === 'light';
    theme = { light, bg: v('--bg', '#101713'), text: v('--text', '#eee'), muted: v('--muted', '#999'), accent: v('--accent', '#8cc474'), food: light ? '#b87400' : '#ffd66b', thread: light ? '#5d6f55' : '#e9e2c9' };
  };
  const themeWatch = new MutationObserver(readTheme);
  themeWatch.observe(document.documentElement, { attributes: true });
  readTheme();

  const resize = () => {
    const r = host.getBoundingClientRect();
    if (!r.width || !r.height) return;
    if (!width) { view.x = r.width / 2; view.y = r.height / 2; }
    width = r.width; height = r.height;
    const d = devicePixelRatio || 1;
    canvas.width = width * d; canvas.height = height * d;
    g.setTransform(d, 0, 0, d, 0, 0);
    if ((!fitted || !userMoved) && nodes.size) { fit(false); fitted = true; }
    draw(performance.now());
  };
  const sizeWatch = new ResizeObserver(resize);

  // ---------------------------------------------------------------- physics
  function step() {
    const list = [...nodes.values()];
    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      for (let j = i + 1; j < list.length; j++) {
        const b = list[j];
        let dx = b.x - a.x; let dy = b.y - a.y;
        let d2 = dx * dx + dy * dy;
        if (d2 > 250000) continue;
        if (d2 < 1) { dx = Math.random() - 0.5; dy = Math.random() - 0.5; d2 = 1; }
        const d = Math.sqrt(d2);
        const gap = a.r + b.r + 34;
        const f = (a.ghost || b.ghost ? 1900 : 4200) / Math.max(d2, 400) + (d < gap ? (gap - d) * 0.04 : 0);
        a.vx -= (dx / d) * f; a.vy -= (dy / d) * f;
        b.vx += (dx / d) * f; b.vy += (dy / d) * f;
      }
    }
    for (const e of edges) {
      const dx = e.b.x - e.a.x; const dy = e.b.y - e.a.y;
      const d = Math.hypot(dx, dy) || 1;
      const f = (d - 120) * 0.011;
      e.a.vx += (dx / d) * f; e.a.vy += (dy / d) * f;
      e.b.vx -= (dx / d) * f; e.b.vy -= (dy / d) * f;
    }
    for (const n of list) {
      const pull = n.ghost ? 0.0022 : 0.0035;
      n.vx = (n.vx - n.x * pull) * 0.82 + (calm ? 0 : (Math.random() - 0.5) * 0.035);
      n.vy = (n.vy - n.y * pull * 1.5) * 0.82 + (calm ? 0 : (Math.random() - 0.5) * 0.035);
      if (n.pinned || drag?.node === n) { n.vx = 0; n.vy = 0; continue; }
      const speed = Math.hypot(n.vx, n.vy);
      if (speed > 14) { n.vx *= 14 / speed; n.vy *= 14 / speed; }
      n.x += n.vx; n.y += n.vy;
    }
  }

  // ---------------------------------------------------------------- geometry
  const toScreen = (p) => ({ x: p.x * view.z + view.x, y: p.y * view.z + view.y });
  const toWorld = (p) => ({ x: (p.x - view.x) / view.z, y: (p.y - view.y) / view.z });
  const control = (e, t) => {
    const dx = e.b.x - e.a.x; const dy = e.b.y - e.a.y;
    const d = Math.hypot(dx, dy) || 1;
    const bend = e.bend + (calm ? 0 : Math.sin(t * 0.0007 + e.phase * 7) * 3);
    return { x: (e.a.x + e.b.x) / 2 - (dy / d) * bend, y: (e.a.y + e.b.y) / 2 + (dx / d) * bend };
  };
  const neighbours = (ref) => new Set([ref, ...edges.filter((e) => e.a.ref === ref || e.b.ref === ref).flatMap((e) => [e.a.ref, e.b.ref])]);
  const budAt = (n) => { const p = toScreen(n); const r = n.r * view.z + (isTouch() ? 22 : 8); return { x: p.x + r * 0.72, y: p.y - r * 0.72 }; };
  // The "+" grows on the node under the mouse; a finger cannot hover, so there it grows on the selected node.
  const budNode = () => nodes.get(hover) || (isTouch() ? nodes.get(selected) : undefined);
  const nodeAt = (p, not) => {
    let best = null; let bd = Infinity;
    for (const n of nodes.values()) {
      if (n === not) continue;
      const s = toScreen(n);
      const d = Math.hypot(p.x - s.x, p.y - s.y);
      if (d <= Math.max(n.r * view.z, isTouch() ? 16 : 9) + 5 && d < bd) { best = n; bd = d; }
    }
    return best;
  };
  const onBud = (p) => { const n = budNode(); if (!n) return false; const b = budAt(n); return Math.hypot(p.x - b.x, p.y - b.y) <= (isTouch() ? 16 : 10); };

  // ---------------------------------------------------------------- drawing
  function draw(t) {
    if (!width) return;
    g.clearRect(0, 0, width, height);
    const pathRefs = path && new Set(path.refs);
    const focus = pathRefs || (linking ? null : hover ? neighbours(hover) : matches || (selected && nodes.has(selected) ? neighbours(selected) : null));
    const soft = !pathRefs && !hover && !matches;
    const dim = soft ? 0.34 : 0.16;
    g.save();
    g.translate(view.x, view.y);
    g.scale(view.z, view.z);
    g.lineCap = 'round';
    for (const e of edges) {
      const c = control(e, t);
      const lit = !focus || (focus.has(e.a.ref) && focus.has(e.b.ref) && (!hover || pathRefs || e.a.ref === hover || e.b.ref === hover));
      const alpha = lit ? 1 : dim;
      const curve = () => { g.beginPath(); g.moveTo(e.a.x, e.a.y); g.quadraticCurveTo(c.x, c.y, e.b.x, e.b.y); };
      g.strokeStyle = theme.food;
      g.globalAlpha = alpha * (theme.light ? 0.1 : 0.09); g.lineWidth = 9; curve(); g.stroke();
      g.strokeStyle = theme.thread;
      g.globalAlpha = alpha * (theme.light ? 0.6 : 0.46); g.lineWidth = 1.5; curve(); g.stroke();
      // fine hyphae branching off the thread
      g.lineWidth = 0.7; g.globalAlpha = alpha * 0.28;
      for (const [u, side] of [[0.28, 1], [0.66, -1]]) {
        const q = quad(e.a, c, e.b, u);
        const q2 = quad(e.a, c, e.b, u + 0.04);
        const ang = Math.atan2(q2.y - q.y, q2.x - q.x) + side * (0.8 + e.phase * 0.5);
        const len = 9 + e.phase * 12;
        g.beginPath(); g.moveTo(q.x, q.y);
        g.quadraticCurveTo(q.x + Math.cos(ang) * len * 0.6, q.y + Math.sin(ang) * len * 0.6, q.x + Math.cos(ang + side * 0.5) * len, q.y + Math.sin(ang + side * 0.5) * len);
        g.stroke();
      }
      if (!calm) {
        const length = Math.hypot(e.b.x - e.a.x, e.b.y - e.a.y) || 1;
        for (let k = 0; k < 2; k++) {
          let u = ((t * 0.022) / Math.max(60, length) + e.phase + k * 0.5) % 1;
          if (e.back) u = 1 - u;
          const q = quad(e.a, c, e.b, u);
          g.fillStyle = theme.food;
          g.globalAlpha = alpha * 0.22; g.beginPath(); g.arc(q.x, q.y, 5, 0, 7); g.fill();
          g.globalAlpha = alpha * 0.95; g.beginPath(); g.arc(q.x, q.y, 1.9, 0, 7); g.fill();
        }
      }
    }
    // the grown path, segment after segment
    if (path) {
      for (let i = 0; i + 1 < path.refs.length; i++) {
        const a = nodes.get(path.refs[i]); const b = nodes.get(path.refs[i + 1]);
        const e = a && b && edges.find((x) => (x.a === a && x.b === b) || (x.a === b && x.b === a));
        const grown = calm ? 1 : clamp((t - path.at) / 420 - i, 0, 1);
        if (!e || !grown) continue;
        const c = control(e, t);
        g.beginPath();
        for (let s = 0; s <= 24; s++) {
          const u = (s / 24) * grown;
          const q = quad(e.a, c, e.b, e.a === a ? u : 1 - u);
          if (s) g.lineTo(q.x, q.y); else g.moveTo(q.x, q.y);
        }
        g.strokeStyle = theme.food;
        g.globalAlpha = 0.25; g.lineWidth = 12; g.stroke();
        g.globalAlpha = 1; g.lineWidth = 3.5; g.stroke();
      }
    }
    if (linking) {
      const from = linking.node;
      const to = linking.over || toWorld(linking.at);
      g.globalAlpha = 1; g.strokeStyle = theme.food; g.lineWidth = 2.5; g.setLineDash([7, 6]);
      g.beginPath(); g.moveTo(from.x, from.y);
      g.quadraticCurveTo((from.x + to.x) / 2 + (to.y - from.y) * 0.15, (from.y + to.y) / 2 - (to.x - from.x) * 0.15, to.x, to.y);
      g.stroke(); g.setLineDash([]);
    }
    for (const n of nodes.values()) {
      const lit = !focus || focus.has(n.ref);
      const alpha = lit ? 1 : dim + 0.06;
      const age = clamp((t - n.born) / 500, 0.2, 1);
      const r = n.r * age;
      g.globalAlpha = alpha * (n.ghost ? 0.1 : theme.light ? 0.2 : 0.3);
      const halo = g.createRadialGradient(n.x, n.y, r * 0.5, n.x, n.y, r * 2.8);
      halo.addColorStop(0, n.color); halo.addColorStop(1, 'transparent');
      g.fillStyle = halo; g.beginPath(); g.arc(n.x, n.y, r * 2.8, 0, 7); g.fill();
      g.globalAlpha = alpha;
      g.beginPath(); g.arc(n.x, n.y, r, 0, 7);
      if (n.ghost) {
        g.fillStyle = theme.bg; g.fill();
        g.setLineDash([3, 3]); g.strokeStyle = n.color; g.lineWidth = 1.8; g.stroke(); g.setLineDash([]);
      } else {
        g.fillStyle = n.color; g.fill();
        g.globalAlpha = alpha * 0.4; g.fillStyle = '#ffffff'; g.beginPath(); g.arc(n.x - r * 0.28, n.y - r * 0.3, r * 0.32, 0, 7); g.fill();
      }
      if (n.ref === selected || linking?.over === n || (path && (n.ref === path.refs[0] || n.ref === path.refs.at(-1)))) {
        g.globalAlpha = 1; g.strokeStyle = theme.food; g.lineWidth = 2.5; g.beginPath(); g.arc(n.x, n.y, r + 5, 0, 7); g.stroke();
      }
    }
    g.restore();
    // labels in screen pixels so they stay readable at any zoom; busy spots skip the less important ones
    g.font = '500 12px Figtree, system-ui, sans-serif';
    g.textAlign = 'center'; g.textBaseline = 'top'; g.lineJoin = 'round';
    const taken = [];
    const rank = (n) => (n.ref === hover || n.ref === selected ? 100 : focus?.has(n.ref) ? 50 : n.ghost ? 0 : 1 + n.deg);
    for (const n of [...nodes.values()].sort((a, b) => rank(b) - rank(a))) {
      const strong = rank(n) >= 50;
      if (!strong && (view.z < (isPhone() ? 0.3 : 0.5) || (focus && !focus.has(n.ref)))) continue;
      const p = toScreen(n);
      const label = n.title.length > 28 ? n.title.slice(0, 27) + '…' : n.title;
      const w = g.measureText(label).width;
      const box = { x: p.x - w / 2 - 2, y: p.y + n.r * view.z + 4, w: w + 4, h: 15 };
      if (!strong && taken.some((o) => box.x < o.x + o.w && box.x + box.w > o.x && box.y < o.y + o.h && box.y + box.h > o.y)) continue;
      taken.push(box);
      g.globalAlpha = n.ghost && !strong ? 0.7 : 1;
      g.strokeStyle = theme.bg; g.lineWidth = 3.5; g.strokeText(label, p.x, box.y + 1);
      g.fillStyle = n.ghost ? theme.muted : theme.text; g.fillText(label, p.x, box.y + 1);
    }
    const h = budNode();
    if (h && !drag && !linking) {
      const b = budAt(h);
      g.globalAlpha = 1; g.fillStyle = theme.food; g.beginPath(); g.arc(b.x, b.y, isTouch() ? 11 : 8, 0, 7); g.fill();
      g.strokeStyle = '#1c1606'; g.lineWidth = 1.8; g.beginPath(); g.moveTo(b.x - 4, b.y); g.lineTo(b.x + 4, b.y); g.moveTo(b.x, b.y - 4); g.lineTo(b.x, b.y + 4); g.stroke();
    }
    g.globalAlpha = 1;
  }

  function frame(t) {
    raf = requestAnimationFrame(frame);
    if (!canvas.offsetParent) return;
    step();
    if (glide) {
      view.x += (glide.x - view.x) * 0.18; view.y += (glide.y - view.y) * 0.18; view.z += (glide.z - view.z) * 0.18;
      if (Math.abs(glide.x - view.x) + Math.abs(glide.y - view.y) < 0.6 && Math.abs(glide.z - view.z) < 0.004) { view = glide; glide = null; }
    }
    draw(t);
  }

  function fit(animate = true) {
    if (!width || !nodes.size) return;
    const list = [...nodes.values()];
    const x0 = Math.min(...list.map((n) => n.x)) - 60; const x1 = Math.max(...list.map((n) => n.x)) + 60;
    const y0 = Math.min(...list.map((n) => n.y)) - 40; const y1 = Math.max(...list.map((n) => n.y)) + 50;
    // On a phone the tip sits above the web and the two control pills below it: fit between them.
    const upright = isPhone() && width < 600;
    const top = upright ? 30 : 0;
    const room = height - top - (upright ? 100 : isPhone() ? 40 : 0);
    const z = clamp(Math.min(width / (x1 - x0), room / (y1 - y0)), 0.2, 1.5);
    const next = { z, x: width / 2 - ((x0 + x1) / 2) * z, y: top + room / 2 - ((y0 + y1) / 2) * z };
    if (animate) glide = next; else view = next;
  }

  const zoomBy = (k, p = { x: width / 2, y: height / 2 }) => {
    glide = null; userMoved = true;
    const z = clamp(view.z * k, 0.15, 4);
    view = { z, x: p.x - ((p.x - view.x) * z) / view.z, y: p.y - ((p.y - view.y) * z) / view.z };
  };

  // ---------------------------------------------------------------- input
  const local = (e) => { const r = canvas.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  const setHover = (ref) => { if (ref !== hover) { hover = ref; on.hover?.(ref); } };
  // Two fingers zoom and pan the web.
  const fingers = new Map();
  let pinch = null;
  const spread = () => {
    const [a, b] = [...fingers.values()];
    return { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  };
  const liftFinger = (e) => {
    if (e.pointerType !== 'touch') return false;
    fingers.delete(e.pointerId);
    if (!pinch) return false;
    if (fingers.size < 2) pinch = null;
    return true;
  };
  canvas.addEventListener('pointerdown', (e) => {
    if (e.button === 2) return;
    e.preventDefault();
    canvas.focus({ preventScroll: true });
    canvas.setPointerCapture(e.pointerId);
    const p = local(e);
    glide = null;
    if (e.pointerType === 'touch') {
      if (e.isPrimary) { fingers.clear(); pinch = null; }
      fingers.set(e.pointerId, p);
      if (fingers.size > 1) {
        if (fingers.size === 2) {
          const s = spread();
          pinch = { d: s.d, z: view.z, at: toWorld(s) };
          drag = null; linking = null; userMoved = true;
        }
        return;
      }
    }
    if (budNode() && onBud(p)) { linking = { node: budNode(), at: p, over: null }; return; }
    const n = nodeAt(p);
    if (n && e.shiftKey) { linking = { node: n, at: p, over: null }; return; }
    drag = n ? { node: n, p, moved: false, dx: n.x - toWorld(p).x, dy: n.y - toWorld(p).y } : { pan: true, p, moved: false, view: { ...view } };
  });
  canvas.addEventListener('pointermove', (e) => {
    const p = local(e);
    if (e.pointerType === 'touch' && fingers.has(e.pointerId)) {
      fingers.set(e.pointerId, p);
      if (pinch) {
        if (fingers.size > 1) {
          const s = spread();
          const z = clamp((pinch.z * s.d) / pinch.d, 0.15, 4);
          view = { z, x: s.x - pinch.at.x * z, y: s.y - pinch.at.y * z };
        }
        return;
      }
    }
    if (linking) {
      linking.at = p;
      linking.over = nodeAt(p, linking.node);
      return;
    }
    if (drag) {
      if (!drag.moved && Math.hypot(p.x - drag.p.x, p.y - drag.p.y) < (e.pointerType === 'touch' ? 9 : 4)) return;
      drag.moved = true; userMoved = true;
      if (drag.pan) view = { ...drag.view, x: drag.view.x + p.x - drag.p.x, y: drag.view.y + p.y - drag.p.y };
      else { const w = toWorld(p); drag.node.x = w.x + drag.dx; drag.node.y = w.y + drag.dy; }
      return;
    }
    if (!(nodes.has(hover) && onBud(p))) setHover(nodeAt(p)?.ref || null);
    canvas.style.cursor = hover ? 'pointer' : 'grab';
  });
  const release = (e) => {
    if (liftFinger(e)) return;
    if (linking) {
      const { node, over } = linking;
      linking = null;
      if (over) on.link(node.ref, over.ref);
      return;
    }
    const d = drag;
    drag = null;
    if (!d) return;
    if (d.pan) { if (!d.moved) on.select(null); }
    else if (d.moved) { d.node.pinned = true; on.moved(d.node.ref, Math.round(d.node.x), Math.round(d.node.y)); }
    else { userMoved = true; on.select(d.node.ref); }
  };
  canvas.addEventListener('pointerup', release);
  canvas.addEventListener('pointercancel', (e) => { liftFinger(e); drag = null; linking = null; });
  canvas.addEventListener('pointerleave', () => { if (!drag && !linking) setHover(null); });
  canvas.addEventListener('dblclick', (e) => { const n = nodeAt(local(e)); if (n) on.open(n.ref); else { userMoved = false; fit(); } });
  canvas.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    if (pinch) return;
    const n = nodeAt(local(e));
    if (n && isTouch()) drag = null; // the held finger asked for a menu: lifting it must not select as well
    if (n) on.menu(e, n.ref);
  });
  canvas.addEventListener('wheel', (e) => { e.preventDefault(); zoomBy(Math.exp(-clamp(e.deltaY, -100, 100) * 0.0022), local(e)); }, { passive: false });

  sizeWatch.observe(host);
  raf = requestAnimationFrame(frame);

  return {
    setData(items, links, pins) {
      const now = performance.now();
      const deg = new Map();
      for (const l of links) for (const end of [l.a, l.b]) deg.set(end, (deg.get(end) || 0) + 1);
      const keep = new Set(items.map((i) => i.ref));
      for (const ref of [...nodes.keys()]) if (!keep.has(ref)) nodes.delete(ref);
      let fresh = 0;
      items.forEach((item, i) => {
        let n = nodes.get(item.ref);
        if (!n) {
          const l = links.find((x) => (x.a === item.ref && nodes.has(x.b)) || (x.b === item.ref && nodes.has(x.a)));
          const near = l && nodes.get(l.a === item.ref ? l.b : l.a);
          const angle = i * 2.39996;
          const radius = near ? 90 : 40 * Math.sqrt(i + 1) + (item.ghost ? 80 : 0);
          n = { ref: item.ref, x: (near?.x || 0) + Math.cos(angle) * radius * 1.3, y: (near?.y || 0) + Math.sin(angle) * radius * 0.8, vx: 0, vy: 0, born: now };
          if (pins[item.ref]) { [n.x, n.y] = pins[item.ref]; n.pinned = true; }
          nodes.set(item.ref, n);
          fresh++;
        }
        n.title = item.title; n.ghost = !!item.ghost; n.deg = deg.get(item.ref) || 0; n.color = colorFor(item.label);
        n.r = n.ghost ? 6 : Math.min(20, 7 + Math.sqrt(n.deg) * 3.4);
        n.pinned = !!pins[item.ref];
      });
      edges = links.filter((l) => nodes.has(l.a) && nodes.has(l.b)).map((l) => {
        const h = hash(l.id);
        return { id: l.id, a: nodes.get(l.a), b: nodes.get(l.b), bend: (h % 46) - 23 || 12, phase: (h % 1000) / 1000, back: !!(h & 1) };
      });
      if (hover && !nodes.has(hover)) setHover(null);
      if (fresh && (!fitted || !userMoved)) {
        for (let i = 0; i < (fitted ? 40 : 260); i++) step();
        fit(fitted);
        fitted = !!width;
      }
    },
    setState(next) {
      selected = next.selected; matches = next.matches;
      if (next.path?.join() !== path?.refs.join()) path = next.path ? { refs: next.path, at: performance.now() } : null;
    },
    /** Glides the view to one node (or the whole web). */
    center(ref, inset = 0, below = 0) {
      const n = nodes.get(ref);
      if (!n) return;
      userMoved = true;
      const z = Math.max(view.z, 1);
      glide = { z, x: (width - inset) / 2 - n.x * z, y: (height - below) / 2 - n.y * z };
    },
    /** Glides to a node only if it is outside the visible part of the canvas. */
    reveal(ref, below = 0) {
      const n = nodes.get(ref);
      if (!n) return;
      const p = toScreen(n);
      if (p.x < 30 || p.x > width - 30 || p.y < 30 || p.y > height - below - 40) this.center(ref, 0, below);
    },
    fit: () => { userMoved = false; fit(); },
    zoomBy,
    unpin(ref) { const n = nodes.get(ref); if (n) n.pinned = false; },
    /** The web as it looks now, on an opaque background, as a PNG blob. */
    snapshot() {
      const out = Object.assign(document.createElement('canvas'), { width: canvas.width, height: canvas.height });
      const o = out.getContext('2d');
      o.fillStyle = theme.bg;
      o.fillRect(0, 0, out.width, out.height);
      o.drawImage(canvas, 0, 0);
      return new Promise((resolve, reject) => out.toBlob((b) => (b ? resolve(b) : reject(new Error('The picture could not be made.'))), 'image/png'));
    },
    /** Where a node is on the page (used by tests and menus). */
    pointOf(ref) { const n = nodes.get(ref); if (!n) return null; const r = canvas.getBoundingClientRect(); const p = toScreen(n); return { x: r.left + p.x, y: r.top + p.y }; },
    destroy() { cancelAnimationFrame(raf); themeWatch.disconnect(); sizeWatch.disconnect(); },
  };
}
