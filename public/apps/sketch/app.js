// Sketch: layered painting with leaf and mandala symmetry. The draft autosaves to the server.
import { html, render, useState, useEffect, useLayoutEffect, useRef, usePref, useAutosave, Button, IconButton, Icon, cls, fmt, downloadBlob } from '@os/ui';
import {
  makeCanvas, cloneCanvas, makeLayer, newDoc, newKey, snapshot, composite, flatten, transforms, SYMMETRY,
  Stroke, applyBuffer, constrain, drawShape, floodFill, rgbToHex,
} from './engine.js';
import { draftStore } from './draft.js';
import { isPhone, isTouch } from '/core/device.js';

const IMAGES = ['.png', '.jpg', '.jpeg', '.webp', '.gif'];
const MAX_SIDE = 3000;
const TOOLS = [
  ['brush', 'brush', 'Brush', 'b'], ['pencil', 'pencil', 'Pencil', 'p'], ['marker', 'pen-tool', 'Marker', 'm'], ['eraser', 'eraser', 'Eraser', 'e'],
  ['fill', 'paint-bucket', 'Fill bucket', 'f'], ['eyedropper', 'pipette', 'Eyedropper', 'i'], ['line', 'minus', 'Line', 'l'], ['rect', 'square', 'Rectangle', 'r'],
  ['ellipse', 'circle', 'Ellipse', 'o'], ['text', 'type', 'Text', 't'], ['select', 'mouse-pointer', 'Select and move', 's'], ['hand', 'hand', 'Pan', 'h'],
];
const PAINT = ['brush', 'pencil', 'marker', 'eraser'];
const SHAPES = ['line', 'rect', 'ellipse'];
const SIZED = [...PAINT, ...SHAPES];
const SIZES = { brush: 12, pencil: 4, marker: 28, eraser: 40, line: 6, rect: 6, ellipse: 6 };
const PALETTE = [
  '#111111', '#4b5563', '#9ca3af', '#ffffff', '#7a4a2a', '#b7791f', '#f2c14e', '#f7e8a4',
  '#1f4d36', '#2f6b45', '#6aa84f', '#b7d97a', '#0f4c5c', '#2a7f9e', '#7cc4d8', '#cfeaf2',
  '#33415c', '#5b5fc7', '#9b72cf', '#e3c6ee', '#8e2f4f', '#c6486f', '#e2643b', '#f4a48a',
];
const PRESETS = [[1200, 800], [800, 600], [1080, 1080], [1600, 1200], [1920, 1080], [800, 1200]];

// Fonts that ship with Understory, so each choice looks the same on every computer.
const FONTS = [["Figtree, sans-serif", 'Sans serif'], ["Fraunces, Georgia, serif", 'Serif'], ["'JetBrains Mono', monospace", 'Monospace']];

const stem = (p) => p.split('/').pop().replace(/\.[^.]+$/, '');

function SizeDialog({ close, title, ok, w, h }) {
  const [size, setSize] = useState({ w: String(w), h: String(h) });
  const valid = (v) => Number.isInteger(+v) && +v >= 16 && +v <= MAX_SIDE;
  return html`<form class="col" onSubmit=${(e) => { e.preventDefault(); if (valid(size.w) && valid(size.h)) close({ w: +size.w, h: +size.h }); }}>
    <h3>${title}</h3>
    <div class="row wrap">${PRESETS.map(([a, b]) => html`<button type="button" class="btn btn-small" onClick=${() => setSize({ w: String(a), h: String(b) })}>${a} × ${b}</button>`)}</div>
    <div class="row">
      <label class="col grow">Width<input class="input" type="number" min="16" max=${MAX_SIDE} value=${size.w} onInput=${(e) => setSize({ ...size, w: e.target.value })} /></label>
      <label class="col grow">Height<input class="input" type="number" min="16" max=${MAX_SIDE} value=${size.h} onInput=${(e) => setSize({ ...size, h: e.target.value })} /></label>
    </div>
    <div class="muted small">Between 16 and ${MAX_SIDE} pixels.</div>
    <div class="actions"><button type="button" class="btn" onClick=${() => close(null)}>Cancel</button><button class="btn btn-primary" disabled=${!valid(size.w) || !valid(size.h)}>${ok}</button></div>
  </form>`;
}

function Sketch({ ctx }) {
  const S = useRef({ doc: null, undo: [], redo: [], path: null, dirty: false, floating: null, sel: null, live: null, drag: null, fitted: true, text: null, scratch: null, raf: 0, space: false }).current;
  const [, setTick] = useState(0);
  const refresh = () => setTick((t) => t + 1);
  const [tool, setToolPref] = usePref(ctx, 'tool', 'brush');
  const [sizes, setSizes] = usePref(ctx, 'sizes', SIZES);
  const [opacity, setOpacity] = usePref(ctx, 'opacity', 100);
  const [color, setColor] = usePref(ctx, 'color', '#2f6b45');
  const [recent, setRecent] = usePref(ctx, 'recent', []);
  const [filled, setFilled] = usePref(ctx, 'filled', false);
  const [tolerance, setTolerance] = usePref(ctx, 'tolerance', 40);
  const [fontPref, setFont] = usePref(ctx, 'font', { size: 48, family: FONTS[0][0] });
  const font = FONTS.some(([f]) => f === fontPref.family) ? fontPref : { ...fontPref, family: FONTS[0][0] };
  const [sym, setSym] = usePref(ctx, 'sym', { mode: 'off', segments: 8 });
  const [view, setView] = useState({ z: 1, x: 0, y: 0 });
  const [text, setText] = useState(null);
  const [hexText, setHexText] = useState(null);
  const [drawer, setDrawer] = useState(false);
  const [narrow, setNarrow] = useState(false);
  const rootRef = useRef();
  const stageRef = useRef();
  const canvasRef = useRef();
  const cursorRef = useRef();
  const posRef = useRef();
  const textBox = useRef();
  const draft = useRef(null);
  draft.current ||= draftStore(ctx);
  const size = sizes[tool] ?? SIZES[tool] ?? 8;
  const live = useRef({});
  live.current = { tool, size, color, opacity, font, sym, filled, tolerance, view };

  const floatingFlat = () => {
    if (!S.floating) return null;
    const layer = S.doc.layers.find((l) => l.key === S.floating.key);
    const canvas = cloneCanvas(layer.canvas);
    canvas.getContext('2d').drawImage(S.floating.canvas, S.floating.x, S.floating.y);
    return { key: layer.key, canvas };
  };
  const saver = useAutosave(ctx, async () => {
    if (!S.doc) return;
    await draft.current.save({ doc: snapshot(S.doc), path: S.path, dirty: S.dirty, floating: floatingFlat(), text: S.text });
  }, 200);

  // ---------------------------------------------------------------- painting the screen

  const paint = () => {
    S.raf = 0;
    const c = canvasRef.current;
    const d = S.doc;
    if (!c || !d) return;
    if (c.width !== d.w || c.height !== d.h) { c.width = d.w; c.height = d.h; }
    const g = c.getContext('2d');
    g.clearRect(0, 0, d.w, d.h);
    composite(d, g, (layer) => {
      const stroke = S.live && layer.key === d.active;
      const lifted = S.floating && layer.key === S.floating.key;
      if (!stroke && !lifted) return null;
      const t = (S.scratch ||= makeCanvas(d.w, d.h));
      if (t.width !== d.w || t.height !== d.h) { t.width = d.w; t.height = d.h; }
      const tg = t.getContext('2d');
      tg.clearRect(0, 0, d.w, d.h);
      tg.drawImage(layer.canvas, 0, 0);
      if (lifted) tg.drawImage(S.floating.canvas, S.floating.x, S.floating.y);
      if (stroke) applyBuffer(t, S.live.buf, S.live.opacity, S.live.op);
      return t;
    });
  };
  const repaint = () => { S.raf ||= requestAnimationFrame(paint); };

  const changed = () => {
    S.dirty = true;
    saver.queue(true);
    repaint();
    refresh();
  };
  const pushHistory = () => {
    S.undo.push(snapshot(S.doc));
    // Forty steps on everyday sizes, fewer on very large pictures so memory stays in hand.
    const limit = Math.max(8, Math.min(40, Math.floor(8e7 / (S.doc.w * S.doc.h))));
    while (S.undo.length > limit) S.undo.shift();
    S.redo = [];
  };
  const replaceLayer = (key, fn) => {
    S.doc.layers = S.doc.layers.map((l) => (l.key === key ? fn(l) : l));
  };
  const redrawn = (layer, fn) => {
    const canvas = cloneCanvas(layer.canvas);
    fn(canvas.getContext('2d'), canvas);
    return { ...layer, canvas, rev: newKey() };
  };
  /** Every pixel change goes through here: undo step, then a fresh copy of the active layer. */
  const change = (fn) => {
    pushHistory();
    replaceLayer(S.doc.active, (l) => redrawn(l, fn));
    changed();
  };
  const activeLayer = () => S.doc?.layers.find((l) => l.key === S.doc.active);
  const canPaint = () => {
    if (activeLayer()?.visible) return true;
    ctx.toast('This layer is hidden. Show it (eye icon) or pick another layer.');
    return false;
  };
  const useColour = () => setRecent((r) => [live.current.color, ...r.filter((c) => c !== live.current.color)].slice(0, 12));

  const dropFloating = () => {
    const f = S.floating;
    if (!f) return;
    replaceLayer(f.key, (l) => redrawn(l, (g) => g.drawImage(f.canvas, f.x, f.y)));
    S.floating = null;
    changed();
  };
  const deselect = () => { dropFloating(); S.sel = null; repaint(); refresh(); };

  /** The box is always in the page, so it can take the keyboard at once: no first letter is lost. */
  const sizeBox = (box) => {
    box.style.height = 'auto';
    box.style.height = box.scrollHeight + 'px';
    box.cols = Math.max(12, ...box.value.split('\n').map((l) => l.length + 2));
  };
  const openText = (t) => {
    const box = textBox.current;
    const { view: v, font: f, color: c } = live.current;
    S.text = t;
    box.value = t.value;
    Object.assign(box.style, { display: 'block', left: v.x + t.x * v.z + 'px', top: v.y + t.y * v.z + 'px', font: `${f.size * v.z}px/1.25 ${f.family}`, color: c });
    sizeBox(box);
    box.focus({ preventScroll: true });
    setText(t);
  };
  /** After a click in the side panel the keyboard goes back to the text being typed. */
  const backToText = () => setTimeout(() => { if (S.text && !document.activeElement?.matches('input:not([type=range]), select')) textBox.current?.focus({ preventScroll: true }); });
  // A font that has just been chosen keeps the menu focused, where further letters would be lost.
  const fontChosen = () => { if (S.text) setTimeout(() => textBox.current?.focus({ preventScroll: true })); };
  const placeText = () => {
    const t = S.text;
    if (!t) return;
    S.text = null;
    setText(null);
    textBox.current.style.display = 'none';
    stageRef.current?.focus({ preventScroll: true });
    if (!t.value.trim() || !canPaint()) return saver.queue(true);
    const { font: f, color: c, opacity: o } = live.current;
    change((g) => {
      g.font = `${f.size}px ${f.family}`;
      g.textBaseline = 'top';
      g.fillStyle = c;
      g.globalAlpha = o / 100;
      t.value.split('\n').forEach((line, i) => g.fillText(line, t.x, t.y + i * f.size * 1.25 + f.size * 0.1));
    });
    useColour();
  };
  const settle = () => { placeText(); dropFloating(); };
  const setTool = (t) => {
    settle();
    if (t !== 'select') S.sel = null;
    setToolPref(t);
    refresh();
  };

  const travel = (from, to) => {
    settle();
    if (!from().length) return;
    const { w, h } = S.doc;
    to().push(snapshot(S.doc));
    S.doc = from().pop();
    S.sel = null;
    changed();
    // Stepping back over a "Canvas size" change puts the picture back in the middle.
    if (S.doc.w !== w || S.doc.h !== h) requestAnimationFrame(fit);
  };
  const undo = () => travel(() => S.undo, () => S.redo);
  const redo = () => travel(() => S.redo, () => S.undo);

  // ---------------------------------------------------------------- view

  const fit = () => {
    const st = stageRef.current;
    if (!st || !S.doc) return;
    const z = Math.min((st.clientWidth - 32) / S.doc.w, (st.clientHeight - 32) / S.doc.h, 1) || 1;
    S.fitted = true;
    setView({ z: Math.max(0.02, z), x: (st.clientWidth - S.doc.w * z) / 2, y: (st.clientHeight - S.doc.h * z) / 2 });
  };
  const zoomTo = (z, cx, cy) => {
    const st = stageRef.current;
    S.fitted = false;
    setView((v) => {
      const nz = Math.min(32, Math.max(0.05, typeof z === 'function' ? z(v.z) : z));
      const px = cx ?? st.clientWidth / 2;
      const py = cy ?? st.clientHeight / 2;
      return { z: nz, x: px - ((px - v.x) * nz) / v.z, y: py - ((py - v.y) * nz) / v.z };
    });
  };

  // ---------------------------------------------------------------- documents

  const reset = (doc, path = null) => {
    S.doc = doc;
    S.path = path;
    S.undo = [];
    S.redo = [];
    S.sel = S.floating = S.live = S.text = null;
    S.dirty = false;
    setText(null);
    saver.queue(true);
    refresh();
    requestAnimationFrame(() => { fit(); paint(); });
  };

  const writePng = async (path) => {
    const blob = await new Promise((r) => flatten(S.doc).toBlob(r, 'image/png'));
    await ctx.fs.write(path, blob, { snapshot: true });
    S.path = path;
    S.dirty = false;
    saver.queue(true);
    refresh();
    ctx.toast(`Saved to ${path}`, { action: 'Show in Gallery', onAction: () => ctx.openApp('gallery', { path }) });
  };
  const save = async (as) => {
    settle();
    try {
      let path = !as && S.path && ctx.paths.extname(S.path) === '.png' ? S.path : null;
      if (!path) {
        path = await ctx.saveFile({
          defaultName: `${S.path ? stem(S.path) : 'Sketch ' + fmt.iso()}.png`, extensions: ['.png'],
          folder: S.path ? ctx.paths.dirname(S.path) : '/Pictures',
        });
      }
      if (!path) return false;
      await writePng(path);
      return true;
    } catch (e) {
      ctx.toast('Could not save: ' + e.message);
      return false;
    }
  };
  /** Asks before an unsaved drawing is replaced. */
  const mayReplace = async () => {
    settle();
    if (!S.dirty) return true;
    const answer = await ctx.modal(({ close }) => html`<h3>Unsaved drawing</h3>
      <div>This drawing has changes that are not saved to a file yet.</div>
      <div class="actions"><button class="btn" onClick=${() => close(null)}>Cancel</button>
        <button class="btn btn-danger" onClick=${() => close('discard')}>Discard</button>
        <button class="btn btn-primary" onClick=${() => close('save')}>Save first</button></div>`);
    if (answer === 'save') return save(false);
    return answer === 'discard';
  };

  /** createImageBitmap cannot decode SVG, so vector pictures (sent here by Gallery) go through an <img>. */
  const decodeImage = async (path) => {
    const blob = await ctx.fs.readBlob(path);
    if (ctx.paths.extname(path) !== '.svg') return createImageBitmap(blob);
    const url = URL.createObjectURL(new Blob([blob], { type: 'image/svg+xml' }));
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      // A small or size-less vector drawing is rasterised at a comfortable editing size.
      const k = Math.max(1, 1200 / Math.max(img.naturalWidth, img.naturalHeight, 1));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(img.naturalWidth * k) || 1200;
      canvas.height = Math.round(img.naturalHeight * k) || 800;
      canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
      return canvas;
    } finally { URL.revokeObjectURL(url); }
  };

  const openImage = async (path) => {
    try {
      const bmp = await decodeImage(path);
      const scale = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
      const layer = makeLayer(Math.round(bmp.width * scale), Math.round(bmp.height * scale), 'Picture');
      layer.canvas.getContext('2d').drawImage(bmp, 0, 0, layer.canvas.width, layer.canvas.height);
      if (scale < 1) ctx.toast(`Large picture scaled down to fit ${MAX_SIDE} px.`);
      reset({ w: layer.canvas.width, h: layer.canvas.height, layers: [layer], active: layer.key }, path);
    } catch (e) {
      ctx.toast(`Could not open ${path}: ${e.message || 'not a readable image'}`);
    }
  };
  const pickOpen = async () => {
    if (!(await mayReplace())) return;
    const path = await ctx.pickFile({ extensions: IMAGES, folder: '/Pictures' });
    if (path) await openImage(path);
  };
  const askNew = async () => {
    settle();
    const r = await ctx.modal(({ close }) => html`<${SizeDialog} close=${close} title="New drawing" ok="Create" w=${1200} h=${800} />`);
    if (r && (await mayReplace())) reset(newDoc(r.w, r.h));
  };
  const askResize = async () => {
    settle();
    const r = await ctx.modal(({ close }) => html`<${SizeDialog} close=${close} title="Canvas size" ok="Resize" w=${S.doc.w} h=${S.doc.h} />`);
    if (!r) return;
    pushHistory();
    const dx = Math.round((r.w - S.doc.w) / 2);
    const dy = Math.round((r.h - S.doc.h) / 2);
    S.doc.layers = S.doc.layers.map((l, i) => {
      const canvas = makeCanvas(r.w, r.h);
      const g = canvas.getContext('2d');
      if (i === 0 && l.name === 'Background') { g.fillStyle = '#ffffff'; g.fillRect(0, 0, r.w, r.h); }
      g.drawImage(l.canvas, dx, dy);
      return { ...l, canvas, rev: newKey() };
    });
    S.doc.w = r.w;
    S.doc.h = r.h;
    S.sel = null;
    changed();
    requestAnimationFrame(fit);
  };
  const download = () => {
    settle();
    flatten(S.doc).toBlob((b) => downloadBlob(`${S.path ? stem(S.path) : 'Sketch ' + fmt.iso()}.png`, b, 'image/png'), 'image/png');
  };

  // ---------------------------------------------------------------- layers

  const structural = (fn) => { if (!S.doc) return; settle(); pushHistory(); fn(S.doc); S.sel = null; changed(); };
  const addLayer = () => structural((d) => {
    let n = d.layers.length;
    while (d.layers.some((l) => l.name === `Layer ${n}`)) n++;
    const layer = makeLayer(d.w, d.h, `Layer ${n}`);
    const at = d.layers.findIndex((l) => l.key === d.active) + 1;
    d.layers = [...d.layers.slice(0, at), layer, ...d.layers.slice(at)];
    d.active = layer.key;
  });
  const copyLayer = () => structural((d) => {
    const at = d.layers.findIndex((l) => l.key === d.active);
    const src = d.layers[at];
    const layer = { ...src, key: newKey(), rev: newKey(), name: `${src.name} copy`, canvas: cloneCanvas(src.canvas) };
    d.layers = [...d.layers.slice(0, at + 1), layer, ...d.layers.slice(at + 1)];
    d.active = layer.key;
  });
  const deleteLayer = () => {
    if (S.doc.layers.length < 2) return;
    structural((d) => {
      const at = d.layers.findIndex((l) => l.key === d.active);
      d.layers = d.layers.filter((l) => l.key !== d.active);
      d.active = d.layers[Math.max(0, at - 1)].key;
    });
  };
  const moveLayer = (dir) => {
    const at = S.doc.layers.findIndex((l) => l.key === S.doc.active);
    const to = at + dir;
    if (to < 0 || to >= S.doc.layers.length) return;
    structural((d) => {
      const next = d.layers.slice();
      [next[at], next[to]] = [next[to], next[at]];
      d.layers = next;
    });
  };
  const mergeDown = () => {
    const at = S.doc.layers.findIndex((l) => l.key === S.doc.active);
    if (at < 1) return;
    structural((d) => {
      const top = d.layers[at];
      const below = d.layers[at - 1];
      const canvas = makeCanvas(d.w, d.h);
      const g = canvas.getContext('2d');
      g.globalAlpha = below.opacity;
      g.drawImage(below.canvas, 0, 0);
      if (top.visible) { g.globalAlpha = top.opacity; g.drawImage(top.canvas, 0, 0); }
      const merged = { ...below, canvas, opacity: 1, visible: true, rev: newKey() };
      d.layers = [...d.layers.slice(0, at - 1), merged, ...d.layers.slice(at + 1)];
      d.active = merged.key;
    });
  };
  const toggleLayer = (key) => structural(() => replaceLayer(key, (l) => ({ ...l, visible: !l.visible })));
  const renameLayer = async (layer) => {
    const name = await ctx.prompt('Layer name', { title: 'Rename layer', value: layer.name, ok: 'Rename' });
    if (name?.trim()) structural(() => replaceLayer(layer.key, (l) => ({ ...l, name: name.trim() })));
  };
  const fadeLayer = (value) => {
    if (!S.fading) { S.fading = true; pushHistory(); }
    replaceLayer(S.doc.active, (l) => ({ ...l, opacity: value / 100 }));
    changed();
  };

  // ---------------------------------------------------------------- clipboard and placed pictures

  /** The selected pixels of the active layer as their own canvas. */
  const selected = () => {
    if (!S.sel) return null;
    if (S.floating) return cloneCanvas(S.floating.canvas);
    const { x, y, w, h } = S.sel;
    const piece = makeCanvas(w, h);
    piece.getContext('2d').drawImage(activeLayer().canvas, x, y, w, h, 0, 0, w, h);
    return piece;
  };
  const copy = () => {
    const piece = selected();
    if (!piece) return ctx.toast('Select an area first (the arrow tool).');
    S.clip = piece;
    piece.toBlob((b) => navigator.clipboard?.write?.([new ClipboardItem({ 'image/png': b })]).catch(() => {}));
    ctx.toast('Copied');
  };
  const cut = () => { if (!S.sel) return; copy(); clearSelection(); };
  /** Lays a picture on a new layer as a floating selection, ready to be dragged into place. */
  const place = (source, name) => {
    settle();
    const d = S.doc;
    const k = Math.min(1, d.w / source.width, d.h / source.height);
    const piece = makeCanvas(source.width * k, source.height * k);
    piece.getContext('2d').drawImage(source, 0, 0, piece.width, piece.height);
    pushHistory();
    let n = 1;
    while (d.layers.some((l) => l.name === (n > 1 ? `${name} ${n}` : name))) n++;
    const layer = makeLayer(d.w, d.h, n > 1 ? `${name} ${n}` : name);
    const at = d.layers.findIndex((l) => l.key === d.active) + 1;
    d.layers = [...d.layers.slice(0, at), layer, ...d.layers.slice(at)];
    d.active = layer.key;
    const x = Math.round((d.w - piece.width) / 2);
    const y = Math.round((d.h - piece.height) / 2);
    S.floating = { key: layer.key, canvas: piece, x, y };
    S.sel = { x, y, w: piece.width, h: piece.height };
    setToolPref('select');
    changed();
    stageRef.current.focus({ preventScroll: true });
  };
  const placeFile = async (blob, name = 'Picture') => {
    try { place(await createImageBitmap(blob), name); } catch { ctx.toast('That file is not a readable picture.'); }
  };
  const addPicture = async () => {
    const path = await ctx.pickFile({ extensions: IMAGES, folder: '/Pictures' });
    if (path) await placeFile(await ctx.fs.readBlob(path), stem(path));
  };
  const clearLayer = () => { settle(); if (!canPaint()) return; S.sel = null; change((g, c) => g.clearRect(0, 0, c.width, c.height)); };

  // ---------------------------------------------------------------- pointer

  const toDoc = (e) => {
    const r = canvasRef.current.getBoundingClientRect();
    const p = { x: ((e.clientX - r.left) * S.doc.w) / r.width, y: ((e.clientY - r.top) * S.doc.h) / r.height };
    if (e.pointerType === 'pen' && e.pressure > 0) p.pressure = e.pressure;
    return p;
  };
  const maps = () => transforms(live.current.sym.mode, live.current.sym.segments, S.doc.w, S.doc.h);
  const inSel = (p) => S.sel && p.x >= S.sel.x && p.y >= S.sel.y && p.x <= S.sel.x + S.sel.w && p.y <= S.sel.y + S.sel.h;

  const pick = (p) => {
    const c = makeCanvas(1, 1);
    const g = c.getContext('2d', { willReadFrequently: true });
    for (const l of S.doc.layers) {
      if (!l.visible) continue;
      g.globalAlpha = l.opacity;
      g.drawImage(l.canvas, -Math.floor(p.x), -Math.floor(p.y));
    }
    const [r, gr, b, a] = g.getImageData(0, 0, 1, 1).data;
    if (a) setColor(rgbToHex(r, gr, b));
  };

  // Two fingers on the picture zoom and pan it; whatever the first finger had begun is dropped.
  const fingers = (S.fingers ||= new Map());
  const pinchState = () => {
    const [a, b] = [...fingers.values()];
    const box = stageRef.current.getBoundingClientRect();
    return { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, x: (a.x + b.x) / 2 - box.left, y: (a.y + b.y) / 2 - box.top };
  };
  const startPinch = () => {
    const drag = S.drag;
    S.drag = null;
    if (drag?.kind === 'stroke' || drag?.kind === 'shape') S.live = null;
    else if (drag?.kind === 'select') S.sel = null;
    else if (drag?.kind === 'move') changed();
    const p = pinchState();
    const v = live.current.view;
    S.pinch = { d: p.d, z: v.z, x: (p.x - v.x) / v.z, y: (p.y - v.y) / v.z };
    S.fitted = false;
    if (cursorRef.current) cursorRef.current.style.display = 'none';
    repaint();
    refresh();
  };
  const pinchMove = () => {
    const p = pinchState();
    const z = Math.min(32, Math.max(0.05, (S.pinch.z * p.d) / S.pinch.d));
    setView({ z, x: p.x - S.pinch.x * z, y: p.y - S.pinch.y * z });
  };

  const down = (e) => {
    if (!S.doc || e.target.closest('textarea, .sketch-textbar')) return;
    if (e.button !== 0 && e.button !== 1) return;
    e.preventDefault();
    if (e.pointerType === 'touch') {
      if (e.isPrimary) { fingers.clear(); S.pinch = null; }
      fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (fingers.size > 1) {
        if (fingers.size === 2) startPinch();
        return;
      }
    }
    stageRef.current.focus({ preventScroll: true });
    const o = live.current;
    if (e.button === 1 || o.tool === 'hand' || S.space) {
      S.drag = { kind: 'pan', x: e.clientX, y: e.clientY, view: o.view };
    } else {
      placeText();
      const p = toDoc(e);
      if (o.tool === 'eyedropper' || (e.altKey && PAINT.includes(o.tool))) {
        pick(p);
        S.drag = { kind: 'pick' };
      } else if (PAINT.includes(o.tool)) {
        if (!canPaint()) return;
        dropFloating();
        const stroke = new Stroke({ tool: o.tool, size: o.size, color: o.color, w: S.doc.w, h: S.doc.h, maps: maps() });
        const { op, scale } = stroke.blend;
        S.live = { buf: stroke.buf, op, opacity: (o.opacity / 100) * scale };
        stroke.add(p);
        S.drag = { kind: 'stroke', stroke };
      } else if (SHAPES.includes(o.tool)) {
        if (!canPaint()) return;
        const buf = makeCanvas(S.doc.w, S.doc.h);
        S.live = { buf, op: 'source-over', opacity: o.opacity / 100 };
        S.drag = { kind: 'shape', a: p, b: p, buf, maps: maps() };
      } else if (e.pointerType === 'touch' && (o.tool === 'fill' || o.tool === 'text')) {
        // Wait for the finger to lift: it may be the first of two, and the keyboard only opens then.
        S.drag = { kind: 'tap', tool: o.tool, p, x: e.clientX, y: e.clientY };
      } else if (o.tool === 'fill') {
        fillAt(p);
        return;
      } else if (o.tool === 'text') {
        openText({ x: p.x, y: p.y, value: '' });
        return;
      } else if (o.tool === 'select') {
        if (inSel(p)) {
          if (!S.floating) {
            if (!canPaint()) return;
            const { x, y, w, h } = S.sel;
            const piece = makeCanvas(w, h);
            piece.getContext('2d').drawImage(activeLayer().canvas, x, y, w, h, 0, 0, w, h);
            change((g) => g.clearRect(x, y, w, h));
            S.floating = { key: S.doc.active, canvas: piece, x, y };
          }
          S.drag = { kind: 'move', start: p, x: S.sel.x, y: S.sel.y };
        } else {
          deselect();
          S.drag = { kind: 'select', a: p };
        }
      }
      repaint();
    }
    try { stageRef.current.setPointerCapture(e.pointerId); } catch { /* synthetic pointer */ }
  };

  const fillAt = (p) => {
    const o = live.current;
    if (!canPaint()) return;
    const seeds = maps().map((m) => m.transformPoint({ x: p.x, y: p.y }));
    if (p.x < 0 || p.y < 0 || p.x >= S.doc.w || p.y >= S.doc.h) return;
    const area = floodFill(flatten(S.doc), seeds, o.color, o.tolerance);
    change((g, c) => applyBuffer(c, area, o.opacity / 100));
    useColour();
  };

  const showCursor = (e) => {
    const ring = cursorRef.current;
    if (!ring || !S.doc) return;
    const o = live.current;
    const box = stageRef.current.getBoundingClientRect();
    const on = PAINT.includes(o.tool) && !S.space;
    ring.style.display = on ? 'block' : 'none';
    const d = Math.max(4, o.size * o.view.z);
    Object.assign(ring.style, { width: d + 'px', height: d + 'px', left: e.clientX - box.left - d / 2 + 'px', top: e.clientY - box.top - d / 2 + 'px' });
    const p = toDoc(e);
    if (posRef.current) posRef.current.textContent = `${Math.floor(p.x)}, ${Math.floor(p.y)}`;
  };

  const move = (e) => {
    if (!S.doc) return;
    if (e.pointerType === 'touch' && fingers.has(e.pointerId)) {
      fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (S.pinch) { if (fingers.size > 1) pinchMove(); return; }
    }
    showCursor(e);
    const drag = S.drag;
    if (!drag) return;
    if (drag.kind === 'pan') {
      S.fitted = false;
      setView({ ...drag.view, x: drag.view.x + e.clientX - drag.x, y: drag.view.y + e.clientY - drag.y });
      return;
    }
    const p = toDoc(e);
    if (drag.kind === 'pick') pick(p);
    else if (drag.kind === 'stroke') {
      const events = e.getCoalescedEvents?.() || [];
      for (const ev of events.length ? events : [e]) drag.stroke.add(toDoc(ev));
    } else if (drag.kind === 'shape') {
      const o = live.current;
      drag.b = e.shiftKey ? constrain(o.tool, drag.a, p) : p;
      const g = drag.buf.getContext('2d');
      g.clearRect(0, 0, S.doc.w, S.doc.h);
      drawShape(g, o.tool, drag.a, drag.b, { size: o.size, color: o.color, filled: o.filled, maps: drag.maps });
    } else if (drag.kind === 'select') {
      const x1 = Math.round(Math.max(0, Math.min(drag.a.x, p.x)));
      const y1 = Math.round(Math.max(0, Math.min(drag.a.y, p.y)));
      const x2 = Math.round(Math.min(S.doc.w, Math.max(drag.a.x, p.x)));
      const y2 = Math.round(Math.min(S.doc.h, Math.max(drag.a.y, p.y)));
      S.sel = { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
      refresh();
    } else if (drag.kind === 'move') {
      const x = Math.round(drag.x + p.x - drag.start.x);
      const y = Math.round(drag.y + p.y - drag.start.y);
      S.floating = { ...S.floating, x, y };
      S.sel = { ...S.sel, x, y };
      refresh();
    }
    repaint();
  };

  const up = (e) => {
    if (e.pointerType === 'touch') {
      fingers.delete(e.pointerId);
      if (cursorRef.current) cursorRef.current.style.display = 'none';
      if (S.pinch) { if (fingers.size < 2) S.pinch = null; return; }
    }
    const drag = S.drag;
    S.drag = null;
    if (!drag || !S.doc) return;
    if (drag.kind === 'tap') {
      if (e.type !== 'pointerup' || Math.hypot(e.clientX - drag.x, e.clientY - drag.y) > 12) return;
      if (drag.tool === 'fill') fillAt(drag.p);
      else openText({ x: drag.p.x, y: drag.p.y, value: '' });
    } else if (drag.kind === 'stroke') {
      drag.stroke.finish();
      const { buf, op, opacity: a } = S.live;
      S.live = null;
      change((g, c) => applyBuffer(c, buf, a, op));
      if (drag.stroke.tool !== 'eraser') useColour();
    } else if (drag.kind === 'shape') {
      const { buf, opacity: a } = S.live;
      S.live = null;
      if (Math.hypot(drag.b.x - drag.a.x, drag.b.y - drag.a.y) > 1) {
        change((g, c) => applyBuffer(c, buf, a));
        useColour();
      } else repaint();
    } else if (drag.kind === 'select') {
      if (!S.sel || S.sel.w < 2 || S.sel.h < 2) S.sel = null;
      refresh();
    } else if (drag.kind === 'move') changed();
  };

  const clearSelection = () => {
    if (S.floating) {
      S.floating = null;
      S.sel = null;
      changed();
    } else if (S.sel) {
      const { x, y, w, h } = S.sel;
      change((g) => g.clearRect(x, y, w, h));
    }
  };

  // ---------------------------------------------------------------- right-click menus

  const selectAll = () => { setTool('select'); S.sel = { x: 0, y: 0, w: S.doc.w, h: S.doc.h }; refresh(); };
  const canvasMenu = (e) => {
    e.preventDefault();
    // A finger held still on the picture is painting, not asking for a menu.
    if (!S.doc || e.target.closest('textarea') || (isTouch() && fingers.size)) return;
    ctx.contextMenu(e, [
      { label: 'Undo', icon: 'undo-2', hint: 'Ctrl+Z', disabled: !S.undo.length, onClick: undo },
      { label: 'Redo', icon: 'redo-2', hint: 'Ctrl+Shift+Z', disabled: !S.redo.length, onClick: redo },
      'separator',
      { label: 'Cut', icon: 'scissors', hint: 'Ctrl+X', disabled: !S.sel, onClick: cut },
      { label: 'Copy', icon: 'copy', hint: 'Ctrl+C', disabled: !S.sel, onClick: copy },
      { label: 'Paste', icon: 'clipboard', hint: 'Ctrl+V', disabled: !S.clip, onClick: () => place(S.clip, 'Pasted') },
      { label: 'Select all', icon: 'mouse-pointer', hint: 'Ctrl+A', onClick: selectAll },
      'separator',
      { label: 'Clear layer', icon: 'x-circle', onClick: clearLayer },
      { label: 'Fit to window', icon: 'maximize-2', onClick: fit },
    ]);
  };
  const layerMenu = (e, layer) => {
    settle();
    S.sel = null;
    S.doc.active = layer.key;
    refresh();
    const at = S.doc.layers.findIndex((l) => l.key === layer.key);
    ctx.contextMenu(e, [
      { label: 'Rename…', icon: 'pencil', onClick: () => renameLayer(layer) },
      { label: 'Duplicate', icon: 'copy', onClick: copyLayer },
      { label: layer.visible ? 'Hide' : 'Show', icon: layer.visible ? 'eye-off' : 'eye', onClick: () => toggleLayer(layer.key) },
      { label: 'Move up', icon: 'arrow-up', disabled: at >= S.doc.layers.length - 1, onClick: () => moveLayer(1) },
      { label: 'Move down', icon: 'arrow-down', disabled: at === 0, onClick: () => moveLayer(-1) },
      { label: 'Merge down', icon: 'layers', disabled: at === 0, onClick: mergeDown },
      'separator',
      { label: 'Delete layer', icon: 'trash-2', danger: true, disabled: S.doc.layers.length < 2, onClick: deleteLayer },
    ]);
  };

  // ---------------------------------------------------------------- start up, keys, size

  // The canvas only draws a web font that has finished loading.
  useEffect(() => { for (const [family] of FONTS) document.fonts?.load(`48px ${family}`).catch(() => {}); }, []);

  useEffect(() => {
    let alive = true;
    const openArgs = async (args) => {
      if (args?.path && !(args.path === S.path && S.dirty)) {
        if (await mayReplace()) await openImage(args.path);
      }
      ctx.remember({});
    };
    let off = null;
    (async () => {
      let found = null;
      try { found = await draft.current.load(); } catch (e) { ctx.toast('The draft could not be restored: ' + e.message); }
      if (!alive) return;
      if (found) {
        Object.assign(S, { doc: found.doc, path: found.path, dirty: found.dirty });
        if (found.text) { S.text = found.text; setText(found.text); textBox.current.value = found.text.value; }
      } else S.doc = newDoc(1200, 800);
      refresh();
      requestAnimationFrame(() => { fit(); paint(); });
      await openArgs(ctx.args);
      off = ctx.onArgs(openArgs);
    })();
    const root = rootRef.current;
    const resize = new ResizeObserver(() => {
      if (!root.isConnected) return;
      setNarrow(isPhone() || root.clientWidth < 720);
      if (S.fitted) fit();
    });
    resize.observe(root);
    resize.observe(stageRef.current);
    const wheel = (e) => {
      e.preventDefault();
      const box = stageRef.current.getBoundingClientRect();
      if (e.ctrlKey || e.metaKey) zoomTo((z) => z * Math.exp(-e.deltaY * 0.0022), e.clientX - box.left, e.clientY - box.top);
      else {
        S.fitted = false;
        setView((v) => ({ ...v, x: v.x - (e.shiftKey ? e.deltaY : e.deltaX), y: v.y - (e.shiftKey ? 0 : e.deltaY) }));
      }
    };
    stageRef.current.addEventListener('wheel', wheel, { passive: false });
    const offClose = ctx.onClose(() => { settle(); return saver.flush(); });
    return () => { alive = false; off?.(); offClose(); resize.disconnect(); };
  }, []);

  const keys = useRef();
  keys.current = (e) => {
    const typing = e.target.closest?.('input:not([type=range]):not([type=checkbox]), textarea, select');
    const mod = e.ctrlKey || e.metaKey;
    const k = e.key.toLowerCase();
    if (mod && k === 's') { e.preventDefault(); save(e.shiftKey); return; }
    if (typing || !S.doc) return;
    // Text is being typed but the keyboard wandered off (a colour was clicked): send the key back to the box.
    if (S.text && !mod) { textBox.current.focus(); if (e.key === 'Escape') placeText(); return; }
    if (mod && k === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); }
    else if (mod && k === 'y') { e.preventDefault(); redo(); }
    else if (mod && k === 'a') { e.preventDefault(); selectAll(); }
    else if (mod && k === 'c') { e.preventDefault(); copy(); }
    else if (mod && k === 'x') { e.preventDefault(); cut(); }
    else if (mod) return; // Ctrl+V arrives as a paste event
    else if (e.key === ' ') { e.preventDefault(); S.space = true; }
    else if (e.key === 'Escape') deselect();
    else if (e.key === 'Enter' && S.floating) deselect();
    else if ((e.key === 'Delete' || e.key === 'Backspace') && S.sel) { e.preventDefault(); clearSelection(); }
    else if (e.key.startsWith('Arrow') && S.sel && tool === 'select') {
      e.preventDefault();
      const step = e.shiftKey ? 10 : 1;
      const dx = k === 'arrowleft' ? -step : k === 'arrowright' ? step : 0;
      const dy = k === 'arrowup' ? -step : k === 'arrowdown' ? step : 0;
      if (!S.floating) {
        if (!canPaint()) return;
        const { x, y, w, h } = S.sel;
        const piece = makeCanvas(w, h);
        piece.getContext('2d').drawImage(activeLayer().canvas, x, y, w, h, 0, 0, w, h);
        change((g) => g.clearRect(x, y, w, h));
        S.floating = { key: S.doc.active, canvas: piece, x, y };
      }
      S.floating = { ...S.floating, x: S.floating.x + dx, y: S.floating.y + dy };
      S.sel = { ...S.sel, x: S.floating.x, y: S.floating.y };
      changed();
    } else if (k === '[' || k === ']') {
      if (SIZED.includes(tool)) setSizes({ ...sizes, [tool]: Math.min(200, Math.max(1, size + (k === ']' ? 1 : -1) * Math.max(1, Math.round(size / 6)))) });
    } else {
      const t = TOOLS.find((x) => x[3] === k);
      if (t) setTool(t[0]);
    }
  };
  useEffect(() => {
    // A button that turns disabled drops the focus to the page; shortcuts must keep working then.
    const mine = (e) => ctx.window.el.contains(e.target) || (e.target === document.body && ctx.window.isFocused() && !document.querySelector('.modal-back, .menu'));
    const onKey = (e) => { if (mine(e)) keys.current(e); };
    const onUp = (e) => { if (e.key === ' ') S.space = false; };
    document.addEventListener('keydown', onKey);
    document.addEventListener('keyup', onUp);
    return () => { document.removeEventListener('keydown', onKey); document.removeEventListener('keyup', onUp); };
  }, []);

  const pasted = useRef();
  pasted.current = (e) => {
    if (e.target.closest?.('input, textarea') || !S.doc) return;
    const file = [...(e.clipboardData?.items || [])].find((i) => i.type.startsWith('image/'))?.getAsFile();
    // Our own copy wins while the system clipboard holds nothing newer we can read.
    if (file) placeFile(file, 'Pasted');
    else if (S.clip) place(S.clip, 'Pasted');
    else return;
    e.preventDefault();
  };
  useEffect(() => {
    const onPaste = (e) => { if (ctx.window.isFocused()) pasted.current(e); };
    document.addEventListener('paste', onPaste);
    return () => document.removeEventListener('paste', onPaste);
  }, []);

  useEffect(() => { ctx.setTitle(S.doc ? `${S.dirty ? '• ' : ''}${S.path ? stem(S.path) : 'Untitled'}` : ''); }, [S.path, S.dirty, !!S.doc]);
  // A new style (pan, zoom, colour) wipes the measured height, so measure again after every draw.
  useLayoutEffect(() => { if (S.text && textBox.current) sizeBox(textBox.current); });
  useEffect(repaint);

  // ---------------------------------------------------------------- view tree

  const d = S.doc;
  const act = d && activeLayer();
  const index = d ? d.layers.findIndex((l) => l.key === d.active) : 0;
  const setHex = (v) => {
    setHexText(v);
    const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(v.trim());
    if (m) setColor('#' + (m[1].length === 3 ? m[1].replace(/./g, '$&$&') : m[1]).toLowerCase());
  };
  const guides = () => {
    if (!d || sym.mode === 'off') return null;
    const cx = d.w / 2;
    const cy = d.h / 2;
    const R = Math.hypot(cx, cy);
    const lines = sym.mode === 'leaf' ? [[cx, 0, cx, d.h]]
      : sym.mode === 'cross' ? [[cx, 0, cx, d.h], [0, cy, d.w, cy]]
        : Array.from({ length: sym.segments }, (_, i) => {
          const a = (i / sym.segments) * Math.PI * 2 - Math.PI / 2;
          return [cx, cy, cx + Math.cos(a) * R, cy + Math.sin(a) * R];
        });
    return lines.map(([x1, y1, x2, y2]) => html`<line class="sketch-guide" x1=${x1} y1=${y1} x2=${x2} y2=${y2} />`);
  };

  const swatch = (c) => html`<button type="button" key=${c} class=${cls('sketch-swatch', c === color && 'active')} style=${`background:${c}`} title=${c} aria-label=${'Colour ' + c} onClick=${() => { setColor(c); setHexText(null); }}></button>`;

  const symmetrySelects = () => html`<select class="input sketch-sym" aria-label="Symmetry" title="Symmetry drawing" value=${sym.mode} onChange=${(e) => { setSym({ ...sym, mode: e.target.value }); stageRef.current.focus({ preventScroll: true }); }}>${SYMMETRY.map((s) => html`<option value=${s.value}>${s.label}</option>`)}</select>
      ${sym.mode === 'mandala' && html`<select class="input sketch-sym" aria-label="Mandala petals" value=${sym.segments} onChange=${(e) => { setSym({ ...sym, segments: +e.target.value }); stageRef.current.focus({ preventScroll: true }); }}>${[3, 4, 5, 6, 8, 10, 12, 16].map((n) => html`<option value=${n}>${n} petals</option>`)}</select>`}`;
  const phone = isPhone();
  const touch = isTouch();

  const panel = html`<div class=${cls('sketch-side', narrow && 'floating')} onPointerUp=${backToText} onChange=${backToText}>
    ${phone && html`<div class="sketch-sheethead">${symmetrySelects()}<div class="spacer"></div><${IconButton} icon="x" title="Close colours and layers" onClick=${() => setDrawer(false)} /></div>`}
    <div class="side-title">${TOOLS.find((t) => t[0] === tool)?.[2]}</div>
    ${SIZED.includes(tool) && html`<label class="sketch-slider"><span>Size</span><input type="range" aria-label="Size" min="1" max="200" value=${size} onInput=${(e) => setSizes({ ...sizes, [tool]: +e.target.value })} /><output>${size}</output></label>`}
    ${!['select', 'hand', 'eyedropper'].includes(tool) && html`<label class="sketch-slider"><span>Opacity</span><input type="range" aria-label="Opacity" min="1" max="100" value=${opacity} onInput=${(e) => setOpacity(+e.target.value)} /><output>${opacity}%</output></label>`}
    ${(tool === 'rect' || tool === 'ellipse') && html`<label class="switch"><input type="checkbox" checked=${filled} onChange=${(e) => setFilled(e.target.checked)} /><span>Filled shape</span></label>`}
    ${!touch && SHAPES.includes(tool) && html`<div class="muted small">Hold Shift for straight angles, squares and circles.</div>`}
    ${tool === 'fill' && html`<label class="sketch-slider"><span>Tolerance</span><input type="range" aria-label="Tolerance" min="0" max="150" value=${tolerance} onInput=${(e) => setTolerance(+e.target.value)} /><output>${tolerance}</output></label>`}
    ${tool === 'text' && html`<label class="sketch-slider"><span>Text size</span><input type="range" aria-label="Text size" min="12" max="240" value=${font.size} onInput=${(e) => setFont({ ...font, size: +e.target.value })} /><output>${font.size}</output></label>
      <select class="input" aria-label="Font" value=${font.family} onChange=${(e) => { setFont({ ...font, family: e.target.value }); fontChosen(); }}>${FONTS.map(([v, label]) => html`<option value=${v}>${label}</option>`)}</select>
      <div class="muted small">${touch ? 'Tap the picture, type, then tap Done.' : 'Click the picture, type, press Enter. Shift+Enter starts a new line.'}</div>`}
    ${tool === 'select' && touch && html`<div class="row wrap"><${Button} small onClick=${selectAll}>Select all<//><${Button} small disabled=${!S.sel} onClick=${copy}>Copy<//><${Button} small disabled=${!S.sel} onClick=${cut}>Cut<//><${Button} small disabled=${!S.clip} onClick=${() => place(S.clip, 'Pasted')}>Paste<//></div>`}
    ${tool === 'select' && html`<div class="muted small">${touch ? 'Drag a box, then drag inside it to move those pixels.' : 'Drag a box, then drag inside it to move those pixels. Arrows nudge, Delete clears, Esc drops.'}</div>
      <div class="row"><${Button} small disabled=${!S.sel} onClick=${clearSelection}>Delete selection<//><${Button} small disabled=${!S.sel} onClick=${deselect}>Deselect<//></div>`}

    <div class="side-title">Colour</div>
    <div class="row">
      <input type="color" class="sketch-picker" aria-label="Custom colour" title="Custom colour" value=${color} onInput=${(e) => { setColor(e.target.value); setHexText(null); }} />
      <input class="input grow mono" aria-label="Hex colour" value=${hexText ?? color} onInput=${(e) => setHex(e.target.value)} onBlur=${() => setHexText(null)} onKeyDown=${(e) => e.key === 'Enter' && e.target.blur()} />
    </div>
    <div class="sketch-swatches" role="group" aria-label="Palette">${PALETTE.map(swatch)}</div>
    ${recent.length > 0 && html`<div class="muted small">Recent</div><div class="sketch-swatches" role="group" aria-label="Recent colours">${recent.map(swatch)}</div>`}

    <div class="side-title">Layers</div>
    <div class="sketch-layerbar">
      <${IconButton} icon="plus" title="Add layer" onClick=${addLayer} />
      <${IconButton} icon="copy" title="Duplicate layer" onClick=${copyLayer} />
      <${IconButton} icon="arrow-up" title="Move layer up" disabled=${!d || index >= d.layers.length - 1} onClick=${() => moveLayer(1)} />
      <${IconButton} icon="arrow-down" title="Move layer down" disabled=${index <= 0} onClick=${() => moveLayer(-1)} />
      <${IconButton} icon="layers" title="Merge down" disabled=${index <= 0} onClick=${mergeDown} />
      <${IconButton} icon="trash-2" title="Delete layer" disabled=${!d || d.layers.length < 2} onClick=${deleteLayer} />
    </div>
    <div class="row wrap">
      <${Button} small icon="image" title="Put a picture from your files on a new layer" onClick=${addPicture}>Add picture<//>
      <${Button} small icon="x-circle" title="Erase everything on this layer" onClick=${clearLayer}>Clear layer<//>
    </div>
    ${act && html`<label class="sketch-slider"><span>Layer</span><input type="range" aria-label="Layer opacity" min="0" max="100" value=${Math.round(act.opacity * 100)} onInput=${(e) => fadeLayer(+e.target.value)} onChange=${() => { S.fading = false; }} /><output>${Math.round(act.opacity * 100)}%</output></label>`}
    <div class="sketch-layers">${d && d.layers.slice().reverse().map((l) => html`
      <div class=${cls('sketch-layer', l.key === d.active && 'active')} key=${l.key} data-layer=${l.name} onContextMenu=${(e) => layerMenu(e, l)}>
        <${IconButton} icon=${l.visible ? 'eye' : 'eye-off'} title=${l.visible ? 'Hide layer' : 'Show layer'} onClick=${() => toggleLayer(l.key)} />
        <button type="button" class="sketch-layername" onClick=${() => { settle(); S.sel = null; d.active = l.key; saver.queue(true); refresh(); }} onDblClick=${() => renameLayer(l)} title=${touch ? 'Tap to draw on it, double-tap to rename' : 'Click to draw on it, double-click to rename'}>
          <canvas width="44" height="32" ref=${(c) => { if (!c) return; const g = c.getContext('2d'); g.clearRect(0, 0, 44, 32); const k = Math.min(44 / d.w, 32 / d.h); g.drawImage(l.canvas, (44 - d.w * k) / 2, (32 - d.h * k) / 2, d.w * k, d.h * k); }}></canvas>
          <span class="ellipsis">${l.name}</span>
        </button>
      </div>`)}</div>
  </div>`;

  const moreMenu = (e) => ctx.contextMenu(e, [
    { label: 'New drawing…', icon: 'file-plus', onClick: askNew },
    { label: 'Open a picture…', icon: 'folder-open', onClick: pickOpen },
    { label: 'Save as a new file…', icon: 'copy', onClick: () => save(true) },
    { label: 'Download PNG', icon: 'download', onClick: download },
    'separator',
    { label: 'Canvas size…', icon: 'crop', onClick: askResize },
    { label: 'Actual size', icon: 'zoom-in', onClick: () => zoomTo(1) },
  ]);
  const phoneBar = () => html`
      <${IconButton} icon="undo-2" title="Undo" disabled=${!S.undo.length} onClick=${undo} />
      <${IconButton} icon="redo-2" title="Redo" disabled=${!S.redo.length} onClick=${redo} />
      <button type="button" class="btn btn-small btn-ghost sketch-zoom" title="Fit to screen" onClick=${fit}>${Math.round(view.z * 100)}%</button>
      <div class="spacer"></div>
      <button type="button" class=${cls('iconbtn', drawer && 'active')} title="Colours and layers" aria-label="Colours and layers" onClick=${() => setDrawer(!drawer)}><span class="sketch-dot" style=${`background:${color}`}></span></button>
      <${Button} icon="save" small variant="primary" onClick=${() => save(false)} title="Save as PNG">Save<//>
      <${IconButton} icon="more-horizontal" title="More" onClick=${moreMenu} />`;
  const desktopBar = () => html`
      <${Button} icon="file-plus" small onClick=${askNew} title="New drawing">New<//>
      <${Button} icon="folder-open" small onClick=${pickOpen} title="Open a picture">Open<//>
      <${Button} icon="save" small variant="primary" onClick=${() => save(false)} title="Save as PNG (Ctrl+S)">Save<//>
      <${IconButton} icon="copy" title="Save as a new file" onClick=${() => save(true)} />
      <${IconButton} icon="download" title="Download PNG" onClick=${download} />
      <div class="sep"></div>
      <${IconButton} icon="undo-2" title="Undo (Ctrl+Z)" disabled=${!S.undo.length} onClick=${undo} />
      <${IconButton} icon="redo-2" title="Redo (Ctrl+Shift+Z)" disabled=${!S.redo.length} onClick=${redo} />
      <div class="sep"></div>
      ${symmetrySelects()}
      <div class="spacer"></div>
      <${IconButton} icon="zoom-out" title="Zoom out" onClick=${() => zoomTo((z) => z / 1.25)} />
      <button type="button" class="btn btn-small btn-ghost sketch-zoom" title="Actual size" onClick=${() => zoomTo(1)}>${Math.round(view.z * 100)}%</button>
      <${IconButton} icon="zoom-in" title="Zoom in" onClick=${() => zoomTo((z) => z * 1.25)} />
      <${IconButton} icon="maximize-2" title="Fit to window" onClick=${fit} />
      <${IconButton} icon="crop" title="Canvas size" onClick=${askResize} />
      ${narrow && html`<${IconButton} icon="sliders-horizontal" title="Colours and layers" active=${drawer} onClick=${() => setDrawer(!drawer)} />`}
`;

  return html`<div class="app sketch" ref=${rootRef}>
    <div class="toolbar">${phone ? phoneBar() : desktopBar()}</div>
    <div class="app-row">
      <div class="sketch-tools" role="toolbar" aria-label="Tools">
        ${TOOLS.map(([id, icon, label, key]) => html`<${IconButton} key=${id} icon=${icon} title=${`${label} (${key.toUpperCase()})`} active=${tool === id} onClick=${() => setTool(id)} />`)}
        <span class="sketch-current" style=${`background:${color}`} title=${'Current colour ' + color} onClick=${() => { if (isTouch()) setDrawer(!drawer); }}></span>
      </div>
      <div class=${cls('sketch-stage', 'tool-' + tool)} ref=${stageRef} tabindex="0" data-no-longpress onPointerDown=${down}
        onDragOver=${(e) => { if ([...e.dataTransfer.types].includes('Files')) { e.preventDefault(); e.stopPropagation(); } }}
        onDrop=${(e) => { e.preventDefault(); e.stopPropagation(); const f = e.dataTransfer.files[0]; if (f && S.doc) placeFile(f, f.name.replace(/\.[^.]+$/, '')); }} onPointerMove=${move} onPointerUp=${up} onPointerCancel=${up}
        onPointerLeave=${() => { if (cursorRef.current) cursorRef.current.style.display = 'none'; }} onContextMenu=${canvasMenu}>
        <div class="sketch-paper" style=${d ? `width:${d.w}px;height:${d.h}px;transform:translate(${view.x}px,${view.y}px) scale(${view.z})` : 'display:none'}>
          <canvas ref=${canvasRef} class=${view.z > 3 ? 'pixels' : ''} aria-label="Drawing"></canvas>
          ${d && html`<svg viewBox=${`0 0 ${d.w} ${d.h}`} width=${d.w} height=${d.h}>${guides()}
            ${S.sel && html`<rect class="sketch-sel under" x=${S.sel.x} y=${S.sel.y} width=${S.sel.w} height=${S.sel.h} /><rect class="sketch-sel" x=${S.sel.x} y=${S.sel.y} width=${S.sel.w} height=${S.sel.h} />`}</svg>`}
        </div>
        <div class="sketch-ring" ref=${cursorRef}></div>
        ${touch && text && html`<div class="sketch-textbar"><button type="button" class="btn btn-primary" onClick=${placeText}>Done</button></div>`}
        <textarea class="sketch-text" ref=${textBox} aria-label="Text to add" rows="1" spellcheck="false"
          style=${text ? `display:block;left:${view.x + text.x * view.z}px;top:${view.y + text.y * view.z}px;font:${font.size * view.z}px/1.25 ${font.family};color:${color}` : 'display:none'}
          onInput=${(e) => { if (!S.text) return; S.text = { ...S.text, value: e.target.value }; sizeBox(e.target); saver.queue(true); }}
          onKeyDown=${(e) => { if ((e.key === 'Enter' && !e.shiftKey) || e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); placeText(); } }}></textarea>
      </div>
      ${(!narrow || drawer) && panel}
    </div>
    <div class="statusbar">
      <span>${d ? `${d.w} × ${d.h} px` : 'Loading…'}</span>
      <span ref=${posRef}></span>
      <div class="spacer"></div>
      <span class="ellipsis">${S.path || 'Not saved to a file'}${S.path && S.dirty ? ' (edited)' : ''}</span>
      <span>${saver.status === 'saved' ? 'Draft saved' : saver.status === 'error' ? 'Draft not saved' : 'Saving draft…'}</span>
    </div>
  </div>`;
}

export default function mount(el, ctx) {
  if (!document.getElementById('css-sketch')) document.head.append(Object.assign(document.createElement('link'), { id: 'css-sketch', rel: 'stylesheet', href: '/apps/sketch/style.css' }));
  render(html`<${Sketch} ctx=${ctx} />`, el);
  return () => render(null, el);
}
