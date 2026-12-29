// Board and the file system: pictures coming in, PNG and SVG going out, and starter templates.
import { drawElement, toMarkup, unionBounds, uid, fitElement, v } from './shapes.js';

export const IMAGE_EXTS = ['.png', '.jpg', '.jpeg', '.webp', '.gif', '.svg'];

export const safeName = (name) => String(name).replace(/[/\\:*?"<>|\x00-\x1f]+/g, ' ').trim().slice(0, 80) || 'Board';

export async function freePath(ctx, dir, base, ext) {
  for (let i = 1; ; i++) {
    const path = `${dir}/${base}${i > 1 ? ` (${i})` : ''}${ext}`;
    if (!(await ctx.fs.exists(path))) return path;
  }
}

export const naturalSize = (src) => new Promise((resolve, reject) => {
  const img = new Image();
  img.onload = () => resolve({ w: img.naturalWidth || 320, h: img.naturalHeight || 240 });
  img.onerror = () => reject(new Error('That file is not a picture this browser can show.'));
  img.src = src;
});

const dataUrl = (blob) => new Promise((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(r.result);
  r.onerror = () => reject(r.error);
  r.readAsDataURL(blob);
});

/** A self-contained SVG of the whole board: pictures and the font travel inside it. */
export async function boardSvg(ctx, els, theme) {
  const byId = new Map(els.map((e) => [e.id, e]));
  const b = unionBounds(els, byId);
  const pad = 48;
  const box = { x: Math.floor(b.x - pad), y: Math.floor(b.y - pad), w: Math.ceil(b.w + pad * 2), h: Math.ceil(b.h + pad * 2) };
  const pictures = new Map();
  for (const el of els) {
    if (el.type !== 'image' || pictures.has(el.path)) continue;
    try { pictures.set(el.path, await dataUrl(await ctx.fs.readBlob(el.path))); } catch { pictures.set(el.path, null); }
  }
  let fonts = '';
  for (const weight of [500, 600]) {
    try {
      const res = await fetch(`/vendor/fonts/figtree-latin-${weight}-normal.woff2`);
      if (res.ok) fonts += `@font-face{font-family:Figtree;font-weight:${weight};src:url(${await dataUrl(await res.blob())})}`;
    } catch {}
  }
  const root = v('svg', { xmlns: 'http://www.w3.org/2000/svg', width: box.w, height: box.h, viewBox: `${box.x} ${box.y} ${box.w} ${box.h}` },
    fonts && v('style', {}, fonts),
    v('rect', { x: box.x, y: box.y, width: box.w, height: box.h, fill: theme.bg }),
    els.map((el) => drawElement(el, byId, theme, { src: (e) => pictures.get(e.path) })));
  return { svg: toMarkup(root), width: box.w, height: box.h };
}

export async function svgToPng({ svg, width, height }) {
  const scale = Math.min(2, 6000 / Math.max(width, height));
  const img = new Image();
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  await img.decode();
  const canvas = Object.assign(document.createElement('canvas'), { width: Math.round(width * scale), height: Math.round(height * scale) });
  canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('The picture could not be made.'))), 'image/png'));
}

// ------------------------------------------------------------------ templates

const box = (type, x, y, w, h, text, extra = {}) => ({ id: uid(), type, x, y, w, h, text, color: 'ink', fill: 'none', sw: 2, ...extra });
const note = (x, y, text, color) => ({ id: uid(), type: 'note', x, y, w: 170, h: 130, text, color });
const label = (x, y, text, size = 28, color = 'ink') => fitElement({ id: uid(), type: 'text', x, y, w: 0, h: 0, text, size, color });
const arrow = (from, to, text = '') => ({ id: uid(), type: 'arrow', a: { id: from.id, x: from.x, y: from.y }, b: { id: to.id, x: to.x, y: to.y }, color: 'ink', sw: 2, head: true, text });

export const TEMPLATES = [
  {
    id: 'kanban', name: 'Kanban', make: () => [['To do', 'amber', 'sun'], ['Doing', 'lake', 'sky'], ['Done', 'moss', 'leaf']].flatMap(([title, ink, paper], i) => [
      box('rect', i * 240, 0, 220, 460, '', { color: ink, fill: 'tint' }), label(i * 240 + 20, 18, title, 24), note(i * 240 + 25, 70, i ? '' : 'Double-click to write', paper),
    ]),
  },
  {
    id: 'mindmap', name: 'Mind map', make: () => {
      const mid = box('ellipse', 0, 0, 220, 110, 'Main idea', { color: 'moss', fill: 'solid' });
      const arms = [[-280, -150, 'lake'], [330, -150, 'violet'], [-280, 190, 'amber'], [330, 190, 'berry']]
        .map(([x, y, color], i) => box('rect', x, y, 170, 70, `Branch ${i + 1}`, { color, fill: 'tint' }));
      return [mid, ...arms, ...arms.map((a) => ({ ...arrow(mid, a), color: a.color, head: false, sw: 4 }))];
    },
  },
  {
    id: 'retro', name: 'Retrospective', make: () => [['Went well', 'leaf'], ['To improve', 'peach'], ['Ideas', 'lilac']].flatMap(([title, paper], i) => [
      label(i * 220, 0, title, 26), note(i * 220, 52, '', paper), note(i * 220, 196, '', paper),
    ]),
  },
  {
    id: 'flow', name: 'Flowchart', make: () => {
      const start = box('ellipse', 20, 0, 160, 70, 'Start', { color: 'moss', fill: 'tint' });
      const step = box('rect', 20, 140, 160, 80, 'Do the step');
      const ask = box('diamond', 10, 300, 180, 120, 'Worked?', { color: 'amber', fill: 'tint' });
      const fix = box('rect', 290, 320, 160, 80, 'Adjust', { color: 'berry' });
      const end = box('ellipse', 20, 500, 160, 70, 'Done', { color: 'moss', fill: 'tint' });
      return [start, step, ask, fix, end, arrow(start, step), arrow(step, ask), arrow(ask, fix, 'no'), arrow(fix, step), arrow(ask, end, 'yes')];
    },
  },
];
