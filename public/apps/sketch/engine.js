// Pure canvas logic for Sketch: documents, layers, strokes, shapes, flood fill and symmetry.
let seq = 0;
export const newKey = () => `${Date.now().toString(36)}-${(++seq).toString(36)}${Math.random().toString(36).slice(2, 5)}`;

export function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}
export function cloneCanvas(src) {
  const c = makeCanvas(src.width, src.height);
  c.getContext('2d').drawImage(src, 0, 0);
  return c;
}
/** Layers are immutable once in history: every change makes a new layer object. */
export function makeLayer(w, h, name, fill) {
  const canvas = makeCanvas(w, h);
  if (fill) {
    const g = canvas.getContext('2d');
    g.fillStyle = fill;
    g.fillRect(0, 0, w, h);
  }
  return { key: newKey(), rev: newKey(), name, visible: true, opacity: 1, canvas };
}
export const touched = (layer, patch) => ({ ...layer, ...patch, rev: patch?.canvas ? newKey() : layer.rev });

export function newDoc(w, h) {
  const layers = [makeLayer(w, h, 'Background', '#ffffff'), makeLayer(w, h, 'Layer 1')];
  return { w, h, layers, active: layers[1].key };
}
export const snapshot = (d) => ({ w: d.w, h: d.h, active: d.active, layers: d.layers.slice() });

/** Draws the visible layers. `swap(layer)` may supply another canvas for a layer (live previews). */
export function composite(doc, g, swap) {
  for (const l of doc.layers) {
    if (!l.visible) continue;
    g.globalAlpha = l.opacity;
    g.drawImage((swap && swap(l)) || l.canvas, 0, 0);
  }
  g.globalAlpha = 1;
}
export function flatten(doc, swap) {
  const c = makeCanvas(doc.w, doc.h);
  composite(doc, c.getContext('2d'), swap);
  return c;
}

// ------------------------------------------------------------- symmetry

export const SYMMETRY = [
  { value: 'off', label: 'No symmetry' },
  { value: 'leaf', label: 'Leaf (mirror)' },
  { value: 'cross', label: 'Cross (4-way)' },
  { value: 'mandala', label: 'Mandala (radial)' },
];
export function transforms(mode, segments, w, h) {
  const cx = w / 2;
  const cy = h / 2;
  const id = new DOMMatrix();
  const mx = new DOMMatrix([-1, 0, 0, 1, w, 0]);
  if (mode === 'leaf') return [id, mx];
  if (mode === 'cross') return [id, mx, new DOMMatrix([1, 0, 0, -1, 0, h]), new DOMMatrix([-1, 0, 0, -1, w, h])];
  if (mode === 'mandala') {
    const out = [];
    for (let k = 0; k < segments; k++) {
      const r = new DOMMatrix().translate(cx, cy).rotate((360 * k) / segments).translate(-cx, -cy);
      out.push(r, r.multiply(mx));
    }
    return out;
  }
  return [id];
}

// ------------------------------------------------------------- freehand strokes

/** Paints a freehand stroke into its own full-strength buffer, so overlaps never darken it. */
export class Stroke {
  constructor({ tool, size, color, w, h, maps }) {
    Object.assign(this, { tool, size, color, maps });
    this.buf = makeCanvas(w, h);
    this.g = this.buf.getContext('2d');
    this.last = null;
    this.mid = null;
    this.width = size;
  }

  each(fn) {
    for (const m of this.maps) {
      this.g.setTransform(m);
      fn(this.g);
    }
    this.g.setTransform(1, 0, 0, 1, 0, 0);
  }

  style(g) {
    g.fillStyle = g.strokeStyle = this.tool === 'eraser' ? '#000' : this.color;
    g.lineCap = g.lineJoin = 'round';
  }

  dot(p) {
    if (this.tool === 'pencil') return this.grain(p, p);
    if (this.tool === 'marker') return this.nib(p, p);
    this.each((g) => {
      this.style(g);
      g.beginPath();
      g.arc(p.x, p.y, Math.max(0.5, this.widthFor(p) / 2), 0, Math.PI * 2);
      g.fill();
    });
  }

  widthFor(p) {
    if (this.tool !== 'brush') return this.size;
    if (p.pressure !== undefined) return this.size * (0.25 + p.pressure * 0.75);
    return this.width;
  }

  add(p) {
    if (!this.last) {
      this.last = this.mid = p;
      return this.dot(p);
    }
    const a = this.last;
    const dist = Math.hypot(p.x - a.x, p.y - a.y);
    if (dist < 0.3) return;
    if (this.tool === 'pencil') this.grain(a, p);
    else if (this.tool === 'marker') this.nib(a, p);
    else {
      // The brush thins a little when the hand moves fast, like a loaded bristle.
      if (this.tool === 'brush') this.width += (this.size * Math.max(0.6, 1 - dist / 140) - this.width) * 0.35;
      const mid = { x: (a.x + p.x) / 2, y: (a.y + p.y) / 2 };
      const from = this.mid;
      this.each((g) => {
        this.style(g);
        g.lineWidth = this.widthFor(p);
        g.beginPath();
        g.moveTo(from.x, from.y);
        g.quadraticCurveTo(a.x, a.y, mid.x, mid.y);
        g.stroke();
      });
      this.mid = mid;
    }
    this.last = p;
  }

  /** Grainy graphite: many small specks inside the tip. */
  grain(a, b) {
    const r = Math.max(0.7, this.size / 2);
    const dist = Math.hypot(b.x - a.x, b.y - a.y);
    const steps = Math.max(1, Math.ceil(dist / Math.max(0.7, r * 0.3)));
    const count = Math.min(48, Math.ceil(r * r * 0.7) + 2);
    const dot = Math.max(1, r / 7);
    const specks = [];
    for (let i = 1; i <= steps; i++) {
      const x = a.x + ((b.x - a.x) * i) / steps;
      const y = a.y + ((b.y - a.y) * i) / steps;
      for (let n = 0; n < count; n++) {
        const t = Math.random() * Math.PI * 2;
        const d = Math.sqrt(Math.random()) * r;
        specks.push(x + Math.cos(t) * d - dot / 2, y + Math.sin(t) * d - dot / 2, 0.3 + Math.random() * 0.65);
      }
      specks.push(x - dot / 2, y - dot / 2, 1);
    }
    this.each((g) => {
      this.style(g);
      for (let i = 0; i < specks.length; i += 3) {
        g.globalAlpha = specks[i + 2];
        g.fillRect(specks[i], specks[i + 1], dot, dot);
      }
      g.globalAlpha = 1;
    });
  }

  /** Chisel-tipped marker: the area swept by a slanted nib. */
  nib(a, b) {
    const k = this.size / 2 / Math.SQRT2;
    this.each((g) => {
      this.style(g);
      g.beginPath();
      g.moveTo(a.x - k, a.y + k);
      g.lineTo(a.x + k, a.y - k);
      g.lineTo(b.x + k, b.y - k);
      g.lineTo(b.x - k, b.y + k);
      g.closePath();
      g.fill();
      // A thin spine keeps the line alive when the hand moves along the slant of the nib.
      g.lineWidth = Math.max(1, this.size * 0.25);
      g.beginPath();
      if (a === b) { g.moveTo(a.x - k, a.y + k); g.lineTo(a.x + k, a.y - k); }
      else { g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); }
      g.stroke();
    });
  }

  finish() {
    if (this.tool === 'brush' || this.tool === 'eraser') {
      const { mid, last } = this;
      if (mid && last && mid !== last) {
        this.each((g) => {
          this.style(g);
          g.lineWidth = this.widthFor(last);
          g.beginPath();
          g.moveTo(mid.x, mid.y);
          g.lineTo(last.x, last.y);
          g.stroke();
        });
      }
    }
  }

  /** How the buffer goes onto a layer. */
  get blend() {
    if (this.tool === 'eraser') return { op: 'destination-out', scale: 1 };
    if (this.tool === 'marker') return { op: 'source-over', scale: 0.55 };
    return { op: 'source-over', scale: 1 };
  }
}

export function applyBuffer(target, buf, opacity, op = 'source-over') {
  const g = target.getContext('2d');
  g.save();
  g.globalAlpha = opacity;
  g.globalCompositeOperation = op;
  g.drawImage(buf, 0, 0);
  g.restore();
}

// ------------------------------------------------------------- shapes

export function constrain(kind, a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  if (kind === 'line') {
    const step = Math.PI / 4;
    const ang = Math.round(Math.atan2(dy, dx) / step) * step;
    const len = Math.hypot(dx, dy);
    return { x: a.x + Math.cos(ang) * len, y: a.y + Math.sin(ang) * len };
  }
  const s = Math.max(Math.abs(dx), Math.abs(dy));
  return { x: a.x + s * Math.sign(dx || 1), y: a.y + s * Math.sign(dy || 1) };
}

export function drawShape(g, kind, a, b, { size, color, filled, maps }) {
  for (const m of maps) {
    g.setTransform(m);
    g.fillStyle = g.strokeStyle = color;
    g.lineWidth = size;
    g.lineCap = 'round';
    g.lineJoin = kind === 'rect' ? 'miter' : 'round';
    g.beginPath();
    if (kind === 'line') {
      g.moveTo(a.x, a.y);
      g.lineTo(b.x, b.y);
    } else if (kind === 'rect') g.rect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y));
    else g.ellipse((a.x + b.x) / 2, (a.y + b.y) / 2, Math.abs(b.x - a.x) / 2, Math.abs(b.y - a.y) / 2, 0, 0, Math.PI * 2);
    if (filled && kind !== 'line') g.fill();
    else g.stroke();
  }
  g.setTransform(1, 0, 0, 1, 0, 0);
}

// ------------------------------------------------------------- flood fill

/**
 * Returns a canvas painted with `color` over every region of `source` reachable from the seeds
 * (within `tolerance` per channel), grown by one pixel so no pale halo is left beside lines.
 */
export function floodFill(source, seeds, color, tolerance = 40) {
  const w = source.width;
  const h = source.height;
  const data = source.getContext('2d').getImageData(0, 0, w, h).data;
  const mask = new Uint8Array(w * h);
  for (const seed of seeds) {
    const sx = Math.floor(seed.x);
    const sy = Math.floor(seed.y);
    if (sx < 0 || sy < 0 || sx >= w || sy >= h || mask[sy * w + sx]) continue;
    const i0 = (sy * w + sx) * 4;
    const r = data[i0], gr = data[i0 + 1], b = data[i0 + 2], a = data[i0 + 3];
    const match = (p) => {
      const i = p * 4;
      return !mask[p] && Math.abs(data[i + 3] - a) <= tolerance
        && (a === 0 || (Math.abs(data[i] - r) <= tolerance && Math.abs(data[i + 1] - gr) <= tolerance && Math.abs(data[i + 2] - b) <= tolerance));
    };
    const stack = [sy * w + sx];
    while (stack.length) {
      let p = stack.pop();
      if (!match(p)) continue;
      const row = Math.floor(p / w) * w;
      while (p > row && match(p - 1)) p--;
      let up = false;
      let down = false;
      for (; p < row + w && match(p); p++) {
        mask[p] = 1;
        if (p >= w) {
          const m = match(p - w);
          if (m && !up) stack.push(p - w);
          up = m;
        }
        if (p < w * (h - 1)) {
          const m = match(p + w);
          if (m && !down) stack.push(p + w);
          down = m;
        }
      }
    }
  }
  const out = makeCanvas(w, h);
  const og = out.getContext('2d');
  const img = og.createImageData(w, h);
  const [cr, cg, cb] = hexToRgb(color);
  for (let y = 0, p = 0; y < h; y++) {
    for (let x = 0; x < w; x++, p++) {
      if (mask[p] || (x > 0 && mask[p - 1]) || (x < w - 1 && mask[p + 1]) || (y > 0 && mask[p - w]) || (y < h - 1 && mask[p + w])) {
        const i = p * 4;
        img.data[i] = cr;
        img.data[i + 1] = cg;
        img.data[i + 2] = cb;
        img.data[i + 3] = 255;
      }
    }
  }
  og.putImageData(img, 0, 0);
  return out;
}

export function hexToRgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
export const rgbToHex = (r, g, b) => '#' + [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('');
