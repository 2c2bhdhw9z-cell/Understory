// Board: an endless whiteboard. State lives in one mutable object; `redraw` paints it, `commit` records undo and saves.
import { html, render, h, useState, useEffect, useRef, useLayoutEffect, useAutosave, SaveState, Icon, IconButton, cls } from '@os/ui';
import { Roots, docRef } from '/core/roots.js';
import { isPhone, isTouch } from '/core/device.js';
import {
  INKS, PAPERS, PAPER_INK, FONT, WIDTHS, HL_WIDTHS, TEXT_SIZES, BOXED, WRITABLE, uid, fitElement, noteLayout, wrap, paperValue,
  arrowEnds, boundsOf, unionBounds, hitTest, pick, simplify, drawElement, toPreact,
} from './shapes.js';
import { IMAGE_EXTS, TEMPLATES, safeName, freePath, naturalSize, boardSvg, svgToPng } from './files.js';

const DRAG_TYPE = 'application/x-understory-files';
const CLIP_TYPE = 'application/x-understory-board';
let clipboard = null; // {stamp, els}, shared by every Board window on this page

const GLYPHS = {
  hl: '<path d="m9 11-5 5v4h4l5-5"/><path d="m8 12 7-9 6 6-9 7z"/><path d="M14 21h8"/>',
  eraser: '<path d="m7 21-4-4a2 2 0 0 1 0-3L13 4a2 2 0 0 1 3 0l5 5a2 2 0 0 1 0 3l-9 9"/><path d="M22 21H7M6 11l8 8"/>',
  diamond: '<path d="M12 2 22 12 12 22 2 12Z"/>',
  ellipse: '<ellipse cx="12" cy="12" rx="10" ry="7"/>',
  arrow: '<path d="M4 20 20 4M9 4h11v11"/>',
  line: '<path d="M4 20 20 4"/>',
};
const Glyph = ({ name, size = 17 }) => (GLYPHS[name]
  ? html`<svg width=${size} height=${size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" dangerouslySetInnerHTML=${{ __html: GLYPHS[name] }}></svg>`
  : html`<${Icon} name=${name} size=${size} />`);

const TOOLS = [
  ['select', 'v', 'Select', 'mouse-pointer'], ['hand', 'h', 'Hand: drag to move around', 'hand'], null,
  ['pen', 'p', 'Pen', 'pencil'], ['hl', 'm', 'Highlighter', 'hl'], ['eraser', 'e', 'Eraser', 'eraser'], null,
  ['rect', 'r', 'Rectangle', 'square'], ['ellipse', 'o', 'Ellipse', 'ellipse'], ['diamond', 'd', 'Diamond', 'diamond'],
  ['arrow', 'a', 'Arrow connector', 'arrow'], ['line', 'l', 'Line connector', 'line'], null,
  ['note', 'n', 'Sticky note', 'sticky-note'], ['text', 't', 'Text', 'type'], ['image', 'i', 'Picture from Files', 'image'],
  ['card', 'k', 'Card for a note, task, event or file', 'link'],
];
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const isTyping = (el) => !!el?.closest?.('input, textarea, select, [contenteditable="true"]');
const mapById = (els) => new Map(els.map((e) => [e.id, e]));

/** New copies of elements; connectors between copied shapes stay between the copies. */
function copies(source, byId, dx, dy) {
  const ids = new Map(source.map((e) => [e.id, uid()]));
  return source.map((e) => {
    const c = { ...e, id: ids.get(e.id) };
    if (e.pts) c.pts = e.pts.map((n, i) => n + (i % 2 ? dy : dx));
    else if (e.type === 'arrow') {
      const at = arrowEnds(e, byId);
      for (const [k, i] of [['a', 0], ['b', 1]]) {
        c[k] = ids.has(e[k].id) ? { x: e[k].x + dx, y: e[k].y + dy, id: ids.get(e[k].id) } : { x: at[i].x + dx, y: at[i].y + dy };
      }
    } else { c.x += dx; c.y += dy; }
    return c;
  });
}

const refOf = (item) => (item.type === 'file' ? `file:${item.id}` : `doc:${item.collection}:${item.id}`);

function ItemPicker({ ctx, not, close }) {
  const [q, setQ] = useState('');
  const [found, setFound] = useState(null);
  const input = useRef();
  useEffect(() => input.current.focus(), []);
  useEffect(() => {
    let alive = true;
    if (!q.trim()) { setFound(null); return undefined; }
    const t = setTimeout(() => ctx.api.get(`/api/search?q=${encodeURIComponent(q)}`).then((r) => alive && setFound(r.filter((x) => x.id !== not))), 120);
    return () => { alive = false; clearTimeout(t); };
  }, [q]);
  return html`<h3>Put an item on the board</h3>
    <input ref=${input} class="input" aria-label="Search for an item" placeholder="Search notes, tasks, events, files…" value=${q} onInput=${(e) => setQ(e.target.value)} onKeyDown=${(e) => { if (e.key === 'Enter' && found?.[0]) { e.preventDefault(); close(found[0]); } }} />
    <div class="file-picker">
      ${(found || []).map((r) => html`<button type="button" class="list-item" key=${r.type + r.id} onClick=${() => close(r)}><span class="grow ellipsis">${r.title}</span><span class="chip">${r.label}</span></button>`)}
      ${!found && html`<p class="muted pad">Type a few letters. The card stays linked to this board, so it shows up in Mycelium too.</p>`}
      ${found && !found.length && html`<p class="muted pad">Nothing found.</p>`}
    </div>
    <div class="actions"><button type="button" class="btn" onClick=${() => close(null)}>Cancel</button></div>`;
}

function Editor({ el, byId, view, ink, onInput, onDone }) {
  const ref = useRef();
  useLayoutEffect(() => {
    ref.current.focus({ preventScroll: true });
    const n = ref.current.value.length;
    ref.current.setSelectionRange(n, n);
  }, [el.id]);
  useLayoutEffect(() => { ref.current.scrollTop = 0; ref.current.scrollLeft = 0; });
  const z = view.z;
  const color = INKS.find((c) => c.id === el.color)?.value || ink;
  let box; let size; let extra = { color };
  if (el.type === 'note') {
    size = noteLayout(el).size;
    box = { x: el.x + 12, y: el.y + 12, w: el.w - 24, h: el.h - 20 };
    extra = { color: PAPER_INK };
  } else if (el.type === 'text') {
    size = el.size;
    box = { x: el.x, y: el.y, w: el.auto === false || el.w >= 640 ? el.w + 2 : Math.max(el.w + size * 2, 90), h: el.h + 4 };
    if (el.auto !== false && el.w < 640) extra = { color, whiteSpace: 'pre' };
  } else {
    let cx; let cy; let w;
    if (el.type === 'arrow') {
      const [a, b] = arrowEnds(el, byId);
      size = 14; cx = (a.x + b.x) / 2; cy = (a.y + b.y) / 2; w = 180;
    } else {
      size = 17; cx = el.x + el.w / 2; cy = el.y + el.h / 2; w = Math.max(30, el.w * (el.type === 'rect' ? 0.9 : 0.66));
    }
    const lines = wrap(el.text || '', w, size, 600).length;
    box = { x: cx - w / 2, y: cy - (lines * size * 1.3) / 2, w, h: lines * size * 1.3 + 4 };
    extra = { color: ink, textAlign: 'center', fontWeight: 600, background: el.type === 'arrow' || el.fill === 'solid' ? 'var(--bg)' : 'transparent' };
  }
  return html`<textarea ref=${ref} class="board-editor" aria-label="Text on the board" spellcheck="false" value=${el.text || ''}
    placeholder=${el.type === 'note' ? 'Write a note…' : 'Type…'}
    style=${{ left: box.x * z + view.x + 'px', top: box.y * z + view.y + 'px', width: box.w * z + 'px', height: box.h * z + 'px', fontSize: size * z + 'px', fontFamily: FONT, ...extra }}
    onInput=${(e) => onInput(e.target.value)} onBlur=${onDone}
    onPointerDown=${(e) => e.stopPropagation()}
    onKeyDown=${(e) => {
      if (e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey))) { e.preventDefault(); e.stopPropagation(); onDone(true); }
    }}></textarea>`;
}

function Board({ ctx }) {
  const col = useRef(ctx.db('boards')).current;
  const s = useRef({
    boards: null, id: null, name: '', els: [], view: { x: 400, y: 300, z: 1 }, sel: new Set(), tool: 'select', color: 'ink', marker: 'amber',
    paper: 'sun', size: 'M', fill: 'none', past: [], future: [], editing: null, drag: null, fading: new Set(), bind: null, missing: new Set(), guides: null,
  }).current;
  const [, setTick] = useState(0);
  const redraw = () => setTick((t) => t + 1);
  const saver = useAutosave(ctx, null, 350);
  const stage = useRef();
  const root = useRef();
  const [narrow, setNarrow] = useState(() => isPhone());
  const [side, setSide] = useState(() => ctx.prefs.get('side', true));
  const [drawer, setDrawer] = useState(false);

  // ---------------------------------------------------------------- saving and history
  const save = () => {
    if (!s.id) return;
    const id = s.id;
    const write = (value) => col.update(id, value);
    write.key = id;
    const text = s.els.map((e) => e.text).filter(Boolean).join('\n').slice(0, 20000);
    saver.queue({ name: s.name, elements: s.els, text }, write);
  };
  const commit = (before) => { s.past.push(before); if (s.past.length > 150) s.past.shift(); s.future = []; save(); saver.flush(); };
  const change = (els) => { const before = s.els; s.els = els; commit(before); redraw(); };
  const travel = (from, to) => {
    finishEdit();
    if (!from.length) return;
    to.push(s.els);
    s.els = from.pop();
    const ids = new Set(s.els.map((e) => e.id));
    s.sel = new Set([...s.sel].filter((i) => ids.has(i)));
    save(); redraw();
  };
  const undo = () => travel(s.past, s.future);
  const redo = () => travel(s.future, s.past);

  // ---------------------------------------------------------------- view
  const viewKey = (id) => (isPhone() ? 'phone-view:' : 'view:') + id;
  const rect = () => stage.current.getBoundingClientRect();
  const toWorld = (e) => { const r = rect(); return { x: (e.clientX - r.left - s.view.x) / s.view.z, y: (e.clientY - r.top - s.view.y) / s.view.z }; };
  const middle = () => { const r = rect(); return { x: (r.width / 2 - s.view.x) / s.view.z, y: (r.height / 2 - s.view.y) / s.view.z }; };
  const setView = (view) => {
    s.view = view; redraw();
    clearTimeout(s.viewTimer);
    const id = s.id;
    s.viewTimer = setTimeout(() => ctx.prefs.set(viewKey(id), view), 600);
  };
  const zoomAt = (z, px = rect().width / 2, py = rect().height / 2) => {
    const k = clamp(z, 0.1, 6);
    setView({ z: k, x: px - ((px - s.view.x) * k) / s.view.z, y: py - ((py - s.view.y) * k) / s.view.z });
  };
  const zoomFit = () => {
    if (!stage.current) return;
    const r = rect();
    const b = unionBounds(s.els, mapById(s.els));
    if (!b) return setView({ x: r.width / 2, y: r.height / 2, z: 1 });
    const z = clamp(Math.min((r.width - 60) / (b.w || 1), (r.height - 190) / (b.h || 1)), 0.1, 1.4);
    setView({ z, x: r.width / 2 - (b.x + b.w / 2) * z, y: r.height / 2 - (b.y + b.h / 2) * z + 20 });
  };
  // A phone is too narrow to show a whole board legibly: open it at a readable size, from its top left.
  const showBoard = () => {
    const b = isPhone() && stage.current && unionBounds(s.els, mapById(s.els));
    if (!b) return zoomFit();
    const r = rect();
    const z = clamp(Math.min((r.width - 24) / (b.w || 1), (r.height - 200) / (b.h || 1)), 0.65, 1.2);
    const along = (room, from, length, pad) => (length * z <= room - 2 * pad ? (room - length * z) / 2 : pad) - from * z;
    setView({ z, x: along(r.width, b.x, b.w, 12), y: along(r.height, b.y, b.h, 110) });
  };

  // ---------------------------------------------------------------- text
  const startEdit = (id, existing = true) => {
    const el = s.els.find((e) => e.id === id);
    if (!el) return;
    s.editing = { id, before: existing ? s.els : null, original: el.text };
    s.sel = new Set([id]);
    redraw();
  };
  const typed = (text) => {
    if (!s.editing) return;
    s.els = s.els.map((e) => (e.id === s.editing.id ? fitElement({ ...e, text }) : e));
    save(); redraw();
  };
  function finishEdit(refocus) {
    const ed = s.editing;
    if (!ed) return;
    s.editing = null;
    const el = s.els.find((e) => e.id === ed.id);
    if (el?.type === 'text' && !el.text.trim()) {
      s.els = s.els.filter((e) => e.id !== el.id);
      s.sel.delete(el.id);
      if (ed.before) commit(ed.before); else { s.past.pop(); save(); }
    } else if (ed.before && el && (el.text !== ed.original || ed.restyled)) commit(ed.before);
    if (refocus === true) stage.current?.focus({ preventScroll: true });
    redraw();
  }

  // ---------------------------------------------------------------- editing elements
  const selected = () => s.els.filter((e) => s.sel.has(e.id));
  const without = (ids) => {
    const byId = mapById(s.els);
    return s.els.filter((e) => !ids.has(e.id)).map((e) => {
      if (e.type !== 'arrow' || !(ids.has(e.a.id) || ids.has(e.b.id))) return e;
      const [a, b] = arrowEnds(e, byId);
      return { ...e, a: ids.has(e.a.id) ? { x: a.x, y: a.y } : e.a, b: ids.has(e.b.id) ? { x: b.x, y: b.y } : e.b };
    });
  };
  const remove = () => { if (!s.sel.size) return; const els = without(s.sel); s.sel = new Set(); change(els); };
  const add = (list) => { s.sel = new Set(list.map((e) => e.id)); s.tool = 'select'; change([...s.els, ...list]); };
  const duplicate = () => { if (s.sel.size) add(copies(selected(), mapById(s.els), 24, 24)); };
  const reorder = (front) => {
    const inside = selected();
    const outside = s.els.filter((e) => !s.sel.has(e.id));
    change(front ? [...outside, ...inside] : [...inside, ...outside]);
  };
  const restyle = (patch) => {
    if (!s.sel.size) return redraw();
    const next = s.els.map((e) => {
      if (!s.sel.has(e.id)) return e;
      if (patch.paper !== undefined) return e.type === 'note' ? { ...e, color: patch.paper } : e;
      if (patch.color !== undefined) return e.type === 'note' || e.type === 'image' || e.type === 'card' ? e : { ...e, color: patch.color };
      if (patch.fill !== undefined) return ['rect', 'ellipse', 'diamond'].includes(e.type) ? { ...e, fill: patch.fill } : e;
      if (e.type === 'text') return fitElement({ ...e, size: TEXT_SIZES[patch.size] });
      if (e.type === 'note' || e.type === 'image' || e.type === 'card') return e;
      return { ...e, sw: (e.type === 'hl' ? HL_WIDTHS : WIDTHS)[patch.size] };
    });
    if (!s.editing) return change(next);
    s.els = next; s.editing.restyled = true; save(); redraw();
  };
  const paste = (at) => {
    if (!clipboard) return;
    const byId = mapById(clipboard.els);
    const b = unionBounds(clipboard.els, byId);
    const p = at || s.mouse || middle();
    add(copies(clipboard.els, byId, p.x - b.x - b.w / 2, p.y - b.y - b.h / 2));
  };
  const copy = (data) => {
    if (!s.sel.size) return false;
    const byId = mapById(s.els);
    const els = selected().map((e) => {
      if (e.type !== 'arrow') return e;
      const [a, b] = arrowEnds(e, byId);
      return { ...e, a: s.sel.has(e.a.id) ? e.a : { x: a.x, y: a.y }, b: s.sel.has(e.b.id) ? e.b : { x: b.x, y: b.y } };
    });
    clipboard = { stamp: uid(), els };
    data?.setData(CLIP_TYPE, clipboard.stamp);
    data?.setData('text/plain', els.map((e) => e.text).filter(Boolean).join('\n'));
    return true;
  };

  // ---------------------------------------------------------------- pictures
  const addImage = async (path, at) => {
    try {
      const info = await ctx.fs.stat(path);
      const size = await naturalSize(ctx.fs.url(path));
      const k = Math.min(1, 420 / Math.max(size.w, size.h));
      add([{ id: uid(), type: 'image', x: at.x - (size.w * k) / 2, y: at.y - (size.h * k) / 2, w: size.w * k, h: size.h * k, path, fileId: info.id, name: info.name }]);
    } catch (e) { ctx.toast(e.message); }
  };
  const chooseImage = async (at = middle()) => {
    const path = await ctx.pickFile({ extensions: IMAGE_EXTS, folder: '/Pictures' });
    s.tool = 'select'; redraw();
    if (path) await addImage(path, at);
  };
  const importFiles = async (files, at) => {
    let i = 0;
    for (const file of files) {
      const dot = file.name.lastIndexOf('.');
      const ext = dot > 0 ? file.name.slice(dot).toLowerCase() : '.png';
      if (!IMAGE_EXTS.includes(ext)) { ctx.toast(`${file.name} is not a picture.`); continue; }
      try {
        const path = await freePath(ctx, '/Pictures/Board', safeName(dot > 0 ? file.name.slice(0, dot) : 'Pasted picture'), ext);
        await ctx.fs.write(path, file);
        await addImage(path, { x: at.x + i * 32, y: at.y + i * 32 });
        i++;
      } catch (e) { ctx.toast(e.message); }
    }
  };
  // Follow pictures that were moved or renamed; say so when one is gone.
  const checkPictures = async () => {
    const missing = new Set();
    let moved = false;
    for (const el of s.els.filter((e) => e.type === 'image')) {
      try { await ctx.fs.stat(el.path); } catch {
        const found = await ctx.fs.statId(el.fileId).catch(() => null);
        if (found && !found.path.startsWith('/.') && !found.trashed) {
          s.els = s.els.map((e) => (e.id === el.id ? { ...e, path: found.path, name: found.name } : e));
          moved = true;
        } else missing.add(el.path);
      }
    }
    s.missing = missing;
    if (moved) save();
    redraw();
  };

  // ---------------------------------------------------------------- items from the rest of the OS
  const boardRef = () => `doc:boards:${s.id}`;
  const addCard = async (at = middle()) => {
    const r = await ctx.modal(({ close }) => html`<${ItemPicker} ctx=${ctx} not=${s.id} close=${close} />`);
    s.tool = 'select'; redraw();
    if (!r) return;
    const item = r.type === 'file' ? { type: 'file', id: r.id, path: r.path, isDir: r.isDir } : { type: 'doc', app: r.app, collection: r.collection, id: r.id };
    add([{ id: uid(), type: 'card', x: at.x - 120, y: at.y - 43, w: 240, h: 86, title: r.title, label: r.label, item }]);
    await ctx.api.post('/api/links', { a: boardRef(), b: refOf(item) }).catch((e) => ctx.toast(e.message));
  };
  const openCard = async (el) => {
    const { item } = el;
    if (item.type === 'doc') {
      try { await ctx.db(item.collection).get(item.id); } catch { return ctx.toast(`“${el.title}” has been deleted.`); }
      return ctx.openApp(item.app, { id: item.id, collection: item.collection });
    }
    const info = await ctx.fs.stat(item.path).catch(() => ctx.fs.statId(item.id).catch(() => null));
    if (!info || info.trashedAt) return ctx.toast(`“${el.title}” is no longer in Files.`);
    ctx.openPath(info.path, { isDir: item.isDir });
  };
  // Cards keep up with renamed items.
  const refreshCards = async () => {
    if (!s.els.some((e) => e.type === 'card')) return;
    const id = s.id;
    const linked = await ctx.api.get(`/api/links?ref=${encodeURIComponent(boardRef())}`).catch(() => []);
    if (s.id !== id) return;
    const titles = new Map(linked.map((l) => [l.type === 'file' ? `file:${l.path}` : `doc:${l.collection}:${l.id}`, l.title]));
    let changed = false;
    s.els = s.els.map((e) => {
      if (e.type !== 'card') return e;
      const title = titles.get(e.item.type === 'file' ? `file:${e.item.path}` : refOf(e.item));
      if (!title || title === e.title) return e;
      changed = true;
      return { ...e, title };
    });
    if (changed) { save(); redraw(); }
  };
  const makeTask = async (el) => {
    const [title, ...rest] = (el.text || '').trim().split('\n');
    if (!title) return ctx.toast('Write something on the note first.');
    try {
      const task = await ctx.db('tasks').create({ title: title.slice(0, 200), notes: rest.join('\n').trim(), done: false, doneAt: null, due: '', time: '', priority: 0, list: '', tags: [], subtasks: [], repeat: null, order: Date.now() });
      await ctx.api.post('/api/links', { a: boardRef(), b: `doc:tasks:${task.id}` });
      ctx.toast(`“${task.title}” is now a task, linked to this board.`, { action: 'Open', onAction: () => ctx.openApp('tasks', { id: task.id, collection: 'tasks' }) });
    } catch (e) { ctx.toast(e.message); }
  };

  // ---------------------------------------------------------------- boards
  const open = async (id) => {
    finishEdit();
    await saver.flush();
    let doc;
    try { doc = await col.get(id); } catch { ctx.toast('That board no longer exists.'); return; }
    Object.assign(s, { id, name: doc.name, els: (doc.elements || []).filter((e) => e.type !== 'text' || e.text.trim()), past: [], future: [], sel: new Set(), drag: null, missing: new Set() });
    ctx.prefs.set('last', id); ctx.remember({ id }); ctx.setTitle(doc.name);
    const view = ctx.prefs.get(viewKey(id), null);
    setDrawer(false);
    redraw();
    if (view) { s.view = view; redraw(); } else requestAnimationFrame(showBoard);
    checkPictures();
    refreshCards();
  };
  const freeName = (base) => {
    const names = new Set(s.boards.map((b) => b.name));
    let name = base;
    for (let i = 2; names.has(name); i++) name = `${base} ${i}`;
    return name;
  };
  const create = async (template, base) => {
    const elements = template ? template.make() : [];
    const doc = await col.create({ name: freeName(base || template?.name || 'Board'), elements, text: elements.map((e) => e.text).filter(Boolean).join('\n') });
    s.boards = [...s.boards.filter((b) => b.id !== doc.id), doc];
    await open(doc.id);
    if (template) requestAnimationFrame(showBoard);
  };
  const useTemplate = (t) => { if (s.els.length) return create(t); add(t.make()); s.sel = new Set(); requestAnimationFrame(showBoard); };
  const rename = async (b) => {
    const name = (await ctx.prompt('Board name', { title: 'Rename board', value: b.name }))?.trim();
    if (!name) return;
    if (b.id === s.id) { s.name = name; ctx.setTitle(name); save(); await saver.flush(); } else await col.update(b.id, { name });
    s.boards = s.boards.map((x) => (x.id === b.id ? { ...x, name } : x));
    redraw();
  };
  const fallback = async () => {
    const next = [...s.boards].sort((a, b) => b.updatedAt - a.updatedAt)[0];
    s.id = null;
    if (next) await open(next.id); else await create(null, 'Board');
  };
  const destroy = async (b) => {
    finishEdit();
    await saver.flush();
    const doc = await col.get(b.id);
    await col.remove(b.id);
    s.boards = s.boards.filter((x) => x.id !== b.id);
    if (b.id === s.id) await fallback(); else redraw();
    ctx.toast(`Deleted “${doc.name}”`, {
      action: 'Undo',
      onAction: async () => { const back = await col.create(doc); s.boards = [...s.boards.filter((x) => x.id !== back.id), back]; await open(back.id); },
    });
  };
  const boardMenu = (e, b) => ctx.contextMenu(e, [
    { label: 'Rename', icon: 'pencil', onClick: () => rename(b) },
    { label: 'Duplicate', icon: 'copy', onClick: async () => { await saver.flush(); const d = await col.get(b.id); const c = await col.create({ name: freeName(d.name + ' copy'), elements: d.elements, text: d.text }); s.boards = [...s.boards.filter((x) => x.id !== c.id), c]; open(c.id); } },
    'separator',
    { label: 'Delete board', icon: 'trash-2', danger: true, onClick: () => destroy(b) },
  ]);
  const newMenu = (e) => ctx.contextMenu(e, [
    { label: 'Blank board', icon: 'plus', onClick: () => create() }, 'separator',
    ...TEMPLATES.map((t) => ({ label: `${t.name} template`, icon: 'layout-grid', onClick: () => create(t) })),
  ]);

  // ---------------------------------------------------------------- export
  const themeNow = () => {
    const cs = getComputedStyle(document.documentElement);
    return { ink: cs.getPropertyValue('--text').trim() || '#222222', bg: cs.getPropertyValue('--bg').trim() || '#ffffff', surface: cs.getPropertyValue('--surface').trim() };
  };
  const exportAs = async (kind) => {
    finishEdit();
    if (!s.els.length) return ctx.toast('This board is empty. Draw something first.');
    try {
      const picture = await boardSvg(ctx, s.els, themeNow());
      const path = await freePath(ctx, '/Pictures', safeName(s.name), '.' + kind);
      await ctx.fs.write(path, kind === 'svg' ? picture.svg : await svgToPng(picture));
      ctx.toast(`Saved ${path}`, { action: 'Open', onAction: () => ctx.openPath(path) });
    } catch (e) { ctx.toast('Export failed: ' + e.message); }
  };

  // ---------------------------------------------------------------- pointer
  const bindTarget = (p, not) => {
    for (let i = s.els.length - 1; i >= 0; i--) {
      const e = s.els[i];
      if (BOXED.includes(e.type) && e.id !== not && p.x >= e.x - 8 && p.y >= e.y - 8 && p.x <= e.x + e.w + 8 && p.y <= e.y + e.h + 8) return e;
    }
    return null;
  };
  const erase = (from, to) => {
    const byId = mapById(s.els);
    const steps = Math.max(1, Math.ceil((Math.hypot(to.x - from.x, to.y - from.y) * s.view.z) / 4));
    for (let i = 0; i <= steps; i++) {
      const q = { x: from.x + ((to.x - from.x) * i) / steps, y: from.y + ((to.y - from.y) * i) / steps };
      for (const el of s.els) if (!s.fading.has(el.id) && hitTest(el, q, 5 / s.view.z, byId) === 2) s.fading.add(el.id);
    }
  };

  // Two fingers zoom and pan the board; whatever the first finger had begun is taken back.
  const fingers = (s.fingers ||= new Map());
  const pinchState = () => {
    const [a, b] = [...fingers.values()];
    const r = rect();
    return { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, x: (a.x + b.x) / 2 - r.left, y: (a.y + b.y) / 2 - r.top };
  };
  const startPinch = () => {
    const d = s.drag;
    if (d && d.kind !== 'pan' && d.kind !== 'tap') s.els = d.before;
    if (d?.kind === 'marquee') s.sel = d.keep;
    s.drag = null; s.bind = null; s.guides = null; s.fading = new Set();
    const p = pinchState();
    s.pinch = { d: p.d, z: s.view.z, x: (p.x - s.view.x) / s.view.z, y: (p.y - s.view.y) / s.view.z };
    redraw();
  };
  const pinchMove = () => {
    const p = pinchState();
    const z = clamp((s.pinch.z * p.d) / s.pinch.d, 0.1, 6);
    setView({ z, x: p.x - s.pinch.x * z, y: p.y - s.pinch.y * z });
  };

  /** What the note, text, picture and card tools do at a point. */
  const placeAt = (tool, p) => {
    if (tool === 'note') {
      const el = { id: uid(), type: 'note', x: p.x - 90, y: p.y - 30, w: 180, h: 150, text: '', color: s.paper };
      add([el]); startEdit(el.id, false);
    } else if (tool === 'text') {
      const under = pick(s.els, p, 4 / s.view.z, mapById(s.els));
      if (under?.type === 'text' || under?.type === 'note') { s.tool = 'select'; return startEdit(under.id); }
      const size = TEXT_SIZES[s.size];
      const el = fitElement({ id: uid(), type: 'text', x: p.x, y: p.y - size * 0.65, w: 0, h: 0, text: '', size, color: s.color });
      add([el]); startEdit(el.id, false);
    } else if (tool === 'image') chooseImage(p);
    else if (tool === 'card') addCard(p);
  };

  const down = (e) => {
    if (e.button === 2 || !s.id) return;
    e.preventDefault();
    if (e.pointerType === 'touch') {
      if (e.isPrimary) { fingers.clear(); s.pinch = null; }
      fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (fingers.size > 1) {
        stage.current.setPointerCapture(e.pointerId);
        if (fingers.size === 2) startPinch();
        return;
      }
    }
    finishEdit();
    if (drawer) setDrawer(false);
    stage.current.focus({ preventScroll: true });
    const handle = e.target.dataset?.handle;
    const p = toWorld(e);
    stage.current.setPointerCapture(e.pointerId);
    const base = { p, sx: e.clientX, sy: e.clientY, before: s.els, moved: false };
    const tool = s.tool;
    if (e.button === 1 || s.space || tool === 'hand') { s.drag = { ...base, kind: 'pan', view: s.view }; return redraw(); }
    if (tool === 'select') {
      if (handle === 'a' || handle === 'b') { s.drag = { ...base, kind: 'end', end: handle, id: [...s.sel][0] }; return; }
      if (handle) { s.drag = { ...base, kind: 'resize', handle, box: unionBounds(selected(), mapById(s.els)) }; return; }
      const byId = mapById(s.els);
      const hit = pick(s.els, p, 6 / s.view.z, byId);
      if (hit && e.shiftKey) { if (!s.sel.delete(hit.id)) s.sel.add(hit.id); return redraw(); }
      const box = s.sel.size > 1 && unionBounds(selected(), byId);
      const inBox = box && p.x >= box.x && p.y >= box.y && p.x <= box.x + box.w && p.y <= box.y + box.h;
      if (hit || inBox) {
        if (hit && !s.sel.has(hit.id)) s.sel = new Set([hit.id]);
        s.drag = { ...base, kind: 'move' };
      } else {
        if (!e.shiftKey) s.sel = new Set();
        s.drag = { ...base, kind: 'marquee', to: p, keep: new Set(s.sel) };
      }
      return redraw();
    }
    s.sel = new Set();
    if (tool === 'pen' || tool === 'hl') {
      const el = { id: uid(), type: tool, pts: [p.x, p.y], color: tool === 'hl' ? s.marker : s.color, sw: (tool === 'pen' ? WIDTHS : HL_WIDTHS)[s.size] };
      s.drag = { ...base, kind: 'draw', el };
      s.els = [...s.els, el];
    } else if (tool === 'eraser') {
      s.drag = { ...base, kind: 'erase', last: p };
      erase(p, p);
    } else if (tool === 'rect' || tool === 'ellipse' || tool === 'diamond') {
      s.drag = { ...base, kind: 'shape', el: { id: uid(), type: tool, x: p.x, y: p.y, w: 0, h: 0, color: s.color, fill: s.fill, sw: WIDTHS[s.size], text: '' } };
    } else if (tool === 'arrow' || tool === 'line') {
      const t = bindTarget(p);
      s.drag = { ...base, kind: 'connect', el: { id: uid(), type: 'arrow', a: { x: p.x, y: p.y, id: t?.id }, b: { x: p.x, y: p.y }, color: s.color, sw: WIDTHS[s.size], head: tool === 'arrow', text: '' } };
    } else if (e.pointerType === 'touch') {
      // Wait for the finger to lift: it may be the first of two, and the keyboard only opens then.
      s.drag = { ...base, kind: 'tap' };
    } else placeAt(tool, p);
    redraw();
  };

  const move = (e) => {
    if (!stage.current) return;
    if (e.pointerType === 'touch' && fingers.has(e.pointerId)) {
      fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (s.pinch) { if (fingers.size > 1) pinchMove(); return; }
    }
    const p = toWorld(e);
    s.mouse = p;
    const d = s.drag;
    if (!d) {
      if (s.tool === 'arrow' || s.tool === 'line') { const id = bindTarget(p)?.id || null; if (id !== s.bind) { s.bind = id; redraw(); } }
      return;
    }
    // A finger wobbles more than a mouse does.
    if (!d.moved && d.kind !== 'draw' && d.kind !== 'erase' && Math.hypot(e.clientX - d.sx, e.clientY - d.sy) < (e.pointerType === 'touch' ? 8 : 3)) return;
    d.moved = true;
    const dx = p.x - d.p.x;
    const dy = p.y - d.p.y;
    if (d.kind === 'pan') return setView({ ...d.view, x: d.view.x + e.clientX - d.sx, y: d.view.y + e.clientY - d.sy });
    if (d.kind === 'draw') {
      const q = d.el.pts;
      if (e.shiftKey) d.el.pts = [q[0], q[1], p.x, p.y];
      else if (Math.hypot(p.x - q[q.length - 2], p.y - q[q.length - 1]) * s.view.z >= 1.5) q.push(p.x, p.y);
    } else if (d.kind === 'erase') { erase(d.last, p); d.last = p; }
    else if (d.kind === 'shape') {
      let w = dx; let h2 = dy;
      if (e.shiftKey) { const m = Math.max(Math.abs(w), Math.abs(h2)); w = Math.sign(w || 1) * m; h2 = Math.sign(h2 || 1) * m; }
      d.el = { ...d.el, x: Math.min(d.p.x, d.p.x + w), y: Math.min(d.p.y, d.p.y + h2), w: Math.abs(w), h: Math.abs(h2) };
      s.els = [...d.before, d.el];
    } else if (d.kind === 'connect') {
      const t = bindTarget(p, d.el.a.id);
      d.el = { ...d.el, b: { x: p.x, y: p.y, id: t?.id } };
      s.bind = t?.id || null;
      s.els = [...d.before, d.el];
    } else if (d.kind === 'move') {
      // Snap edges and centres to neighbouring things (hold Alt to move freely).
      let [mx, my] = [dx, dy];
      s.guides = null;
      const byId = mapById(d.before);
      const moving = !e.altKey && unionBounds(d.before.filter((x) => s.sel.has(x.id) && x.type !== 'arrow'), byId);
      if (moving) {
        const others = d.before.filter((x) => !s.sel.has(x.id) && BOXED.includes(x.type));
        const snap = (pos, len, delta, k, l) => {
          let best = null;
          for (const o of others) for (const to of [o[k], o[k] + o[l] / 2, o[k] + o[l]]) for (const from of [pos, pos + len / 2, pos + len]) {
            const off = to - (from + delta);
            if (Math.abs(off) <= 6 / s.view.z && (!best || Math.abs(off) < Math.abs(best.off))) best = { off, at: to };
          }
          return best;
        };
        const gx = snap(moving.x, moving.w, dx, 'x', 'w');
        const gy = snap(moving.y, moving.h, dy, 'y', 'h');
        if (gx) mx += gx.off;
        if (gy) my += gy.off;
        s.guides = { x: gx?.at, y: gy?.at };
      }
      // Bound connector ends stay on their shapes; only free points travel.
      const shift = (end) => (end.id ? end : { x: end.x + mx, y: end.y + my });
      s.els = d.before.map((el) => {
        if (!s.sel.has(el.id)) return el;
        if (el.pts) return { ...el, pts: el.pts.map((n, i) => n + (i % 2 ? my : mx)) };
        if (el.type === 'arrow') return { ...el, a: shift(el.a), b: shift(el.b) };
        return { ...el, x: el.x + mx, y: el.y + my };
      });
    } else if (d.kind === 'end') {
      const el = d.before.find((x) => x.id === d.id);
      const other = el[d.end === 'a' ? 'b' : 'a'];
      const t = bindTarget(p, other.id);
      s.bind = t?.id || null;
      s.els = d.before.map((x) => (x.id === d.id ? { ...x, [d.end]: { x: p.x, y: p.y, id: t?.id } } : x));
    } else if (d.kind === 'resize') {
      const B = d.box;
      const hd = d.handle;
      let x0 = B.x; let y0 = B.y; let x1 = B.x + B.w; let y1 = B.y + B.h;
      if (hd.includes('w')) x0 = Math.min(p.x, x1 - 10);
      if (hd.includes('e')) x1 = Math.max(p.x, x0 + 10);
      if (hd.includes('n')) y0 = Math.min(p.y, y1 - 10);
      if (hd.includes('s')) y1 = Math.max(p.y, y0 + 10);
      let sx = B.w ? (x1 - x0) / B.w : 1;
      let sy = B.h ? (y1 - y0) / B.h : 1;
      const only = s.sel.size === 1 && d.before.find((x) => s.sel.has(x.id));
      if (hd.length === 2 && (e.shiftKey || only?.type === 'image' || only?.type === 'text')) {
        sx = sy = Math.max(sx, sy);
        if (hd.includes('w')) x0 = x1 - B.w * sx;
        if (hd.includes('n')) y0 = y1 - B.h * sy;
      }
      const mx = (x) => x0 + (x - B.x) * sx;
      const my = (y) => y0 + (y - B.y) * sy;
      const end = (q) => (q.id ? q : { x: mx(q.x), y: my(q.y) });
      s.els = d.before.map((el) => {
        if (!s.sel.has(el.id)) return el;
        if (el.pts) return { ...el, pts: el.pts.map((n, i) => (i % 2 ? my(n) : mx(n))) };
        if (el.type === 'arrow') return { ...el, a: end(el.a), b: end(el.b) };
        if (el.type === 'text') return fitElement({ ...el, x: mx(el.x), y: my(el.y), auto: false, w: Math.max(20, el.w * sx), size: hd.length === 2 ? clamp(el.size * sy, 8, 200) : el.size });
        const next = { ...el, x: mx(el.x), y: my(el.y), w: Math.max(el.type === 'note' ? 60 : 4, el.w * sx), h: Math.max(el.type === 'note' ? 44 : 4, el.h * sy) };
        return el.type === 'note' ? fitElement(next) : next;
      });
    } else if (d.kind === 'marquee') {
      d.to = p;
      const x0 = Math.min(d.p.x, p.x); const x1 = Math.max(d.p.x, p.x); const y0 = Math.min(d.p.y, p.y); const y1 = Math.max(d.p.y, p.y);
      const byId = mapById(s.els);
      s.sel = new Set([...d.keep, ...s.els.filter((el) => { const b = boundsOf(el, byId); return b.x >= x0 && b.y >= y0 && b.x + b.w <= x1 && b.y + b.h <= y1; }).map((el) => el.id)]);
    }
    redraw();
  };

  const up = (e) => {
    if (e.pointerType === 'touch') {
      fingers.delete(e.pointerId);
      if (s.pinch) { if (fingers.size < 2) s.pinch = null; return; }
    }
    const d = s.drag;
    if (!d) return;
    s.drag = null;
    s.bind = null;
    s.guides = null;
    if (d.kind === 'tap') {
      if (!d.moved && e.type === 'pointerup') placeAt(s.tool, d.p);
    } else if (d.kind === 'draw') {
      s.els = s.els.map((x) => (x.id === d.el.id ? { ...d.el, pts: simplify(d.el.pts, 0.7 / s.view.z) } : x));
      commit(d.before);
    } else if (d.kind === 'erase') {
      if (s.fading.size) { const els = without(s.fading); s.fading = new Set(); change(els); }
    } else if (d.kind === 'shape') {
      if (!d.moved || (d.el.w < 8 && d.el.h < 8)) d.el = { ...d.el, x: d.p.x - 80, y: d.p.y - 45, w: 160, h: 90 };
      s.els = [...d.before, d.el]; s.sel = new Set([d.el.id]); s.tool = 'select'; commit(d.before);
    } else if (d.kind === 'connect') {
      const [a, b] = arrowEnds(d.el, mapById(s.els));
      if (!d.moved || Math.hypot(a.x - b.x, a.y - b.y) < 10) s.els = d.before;
      else { s.sel = new Set([d.el.id]); s.tool = 'select'; commit(d.before); }
    } else if ((d.kind === 'move' || d.kind === 'resize' || d.kind === 'end') && d.moved) commit(d.before);
    redraw();
  };

  const doubleClick = (e) => {
    if (s.tool !== 'select' || e.target.dataset?.handle || isTyping(e.target)) return;
    const p = toWorld(e);
    const hit = pick(s.els, p, 6 / s.view.z, mapById(s.els));
    if (hit) { if (hit.type === 'card') openCard(hit); else if (WRITABLE.includes(hit.type)) startEdit(hit.id); return; }
    const size = TEXT_SIZES[s.size];
    const el = fitElement({ id: uid(), type: 'text', x: p.x, y: p.y - size * 0.65, w: 0, h: 0, text: '', size, color: s.color });
    add([el]); startEdit(el.id, false);
  };

  const menu = (e) => {
    if (isTyping(e.target)) return;
    e.preventDefault();
    if (isTouch()) {
      if (s.pinch || (s.tool !== 'select' && fingers.size)) return;
      s.drag = null; // the held finger is asking for a menu, not dragging
    }
    finishEdit();
    const p = toWorld(e);
    const hit = pick(s.els, p, 6 / s.view.z, mapById(s.els));
    if (hit && !s.sel.has(hit.id)) s.sel = new Set([hit.id]);
    redraw();
    ctx.contextMenu(e, hit ? [
      WRITABLE.includes(hit.type) && { label: 'Edit text', icon: 'type', hint: 'Enter', onClick: () => startEdit(hit.id) },
      hit.type === 'card' && { label: 'Open item', icon: 'external-link', hint: 'Enter', onClick: () => openCard(hit) },
      hit.type === 'note' && { label: 'Make this a task', icon: 'list-checks', onClick: () => makeTask(hit) },
      { label: 'Duplicate', icon: 'copy', hint: 'Ctrl+D', onClick: duplicate },
      { label: 'Copy', icon: 'clipboard', hint: 'Ctrl+C', onClick: () => copy() },
      { label: 'Bring to front', icon: 'arrow-up', onClick: () => reorder(true) },
      { label: 'Send to back', icon: 'arrow-down', onClick: () => reorder(false) },
      'separator',
      { label: 'Delete', icon: 'trash-2', hint: 'Del', danger: true, onClick: remove },
    ] : [
      { label: 'Add sticky note here', icon: 'sticky-note', onClick: () => { const el = { id: uid(), type: 'note', x: p.x - 90, y: p.y - 30, w: 180, h: 150, text: '', color: s.paper }; add([el]); startEdit(el.id, false); } },
      { label: 'Insert picture here…', icon: 'image', onClick: () => chooseImage(p) },
      { label: 'Put an item card here…', icon: 'link', onClick: () => addCard(p) },
      { label: 'Paste', icon: 'clipboard', disabled: !clipboard, onClick: () => paste(p) },
      { label: 'Select all', icon: 'check', disabled: !s.els.length, onClick: () => { s.sel = new Set(s.els.map((x) => x.id)); s.tool = 'select'; redraw(); } },
      { label: 'Zoom to fit', icon: 'maximize-2', onClick: zoomFit },
    ]);
  };

  const pickTool = (t) => {
    finishEdit();
    if (t === 'image') return chooseImage();
    if (t === 'card') return addCard();
    s.tool = t; s.bind = null;
    if (t !== 'select') s.sel = new Set();
    redraw();
  };

  // ---------------------------------------------------------------- keyboard, clipboard, lifecycle
  const keys = useRef({});
  keys.current.down = (e) => {
    if (isTyping(e.target) || !s.id) return;
    if ((e.key === 'Enter' || e.key === ' ') && e.target.closest?.('button')) return;
    const mod = e.ctrlKey || e.metaKey;
    const k = e.key.toLowerCase();
    const nudge = { arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, -1], arrowdown: [0, 1] }[k];
    const tool = TOOLS.find((t) => t && t[1] === k);
    if (mod && k === 'z') (e.shiftKey ? redo : undo)();
    else if (mod && k === 'y') redo();
    else if (mod && k === 'a') { s.sel = new Set(s.els.map((x) => x.id)); s.tool = 'select'; redraw(); }
    else if (mod && k === 'd') duplicate();
    else if (mod && k === 's') saver.flush().then(() => ctx.toast('Boards save by themselves. All changes are saved.'));
    else if (mod && (k === '=' || k === '+')) zoomAt(s.view.z * 1.2);
    else if (mod && k === '-') zoomAt(s.view.z / 1.2);
    else if (mod && k === '0') zoomAt(1);
    else if (mod || e.altKey) return;
    else if (k === 'delete' || k === 'backspace') remove();
    else if (k === 'escape') { if (s.sel.size) s.sel = new Set(); else s.tool = 'select'; redraw(); }
    else if (k === ' ') { if (!s.space) { s.space = true; redraw(); } }
    else if (k === 'enter') { const el = s.sel.size === 1 && selected()[0]; if (el?.type === 'card') openCard(el); else if (el && WRITABLE.includes(el.type)) startEdit(el.id); else return; }
    else if (nudge && s.sel.size) {
      const step = e.shiftKey ? 10 : 1;
      const [dx, dy] = [nudge[0] * step, nudge[1] * step];
      const shift = (end) => (end.id ? end : { x: end.x + dx, y: end.y + dy });
      change(s.els.map((el) => (!s.sel.has(el.id) ? el : el.pts ? { ...el, pts: el.pts.map((n, i) => n + (i % 2 ? dy : dx)) }
        : el.type === 'arrow' ? { ...el, a: shift(el.a), b: shift(el.b) } : { ...el, x: el.x + dx, y: el.y + dy })));
    } else if (e.shiftKey && e.code === 'Digit1') zoomFit();
    else if (tool) pickTool(tool[0]);
    else return;
    e.preventDefault();
    e.stopPropagation();
  };
  const clip = useRef({});
  clip.current = (e) => {
    if (!ctx.window.isFocused() || isTyping(document.activeElement) || document.querySelector('.modal-back') || !s.id) return;
    if (e.type === 'paste') {
      const files = [...e.clipboardData.files];
      const text = e.clipboardData.getData('text/plain');
      if (files.length) importFiles(files, s.mouse || middle());
      else if (clipboard && e.clipboardData.getData(CLIP_TYPE) === clipboard.stamp) paste();
      else if (text.trim()) {
        const p = s.mouse || middle();
        add([fitElement({ id: uid(), type: 'note', x: p.x - 100, y: p.y - 40, w: 220, h: 150, text: text.slice(0, 4000), color: s.paper })]);
      } else return;
    } else {
      if (!copy(e.clipboardData)) return;
      if (e.type === 'cut') remove();
    }
    e.preventDefault();
  };

  useEffect(() => {
    const el = ctx.window.el;
    const kd = (e) => keys.current.down(e);
    const ku = (e) => { if (e.key === ' ' && s.space) { s.space = false; redraw(); } };
    const cb = (e) => clip.current(e);
    el.addEventListener('keydown', kd);
    el.addEventListener('keyup', ku);
    for (const t of ['copy', 'cut', 'paste']) document.addEventListener(t, cb);
    const letGo = () => { s.space = false; };
    addEventListener('blur', letGo);
    const theme = new MutationObserver(redraw);
    theme.observe(document.documentElement, { attributes: true });
    const size = new ResizeObserver(([entry]) => { setNarrow(isPhone() || entry.contentRect.width < 760); redraw(); });
    size.observe(root.current);
    const wheel = (e) => {
      e.preventDefault();
      const r = rect();
      if (e.ctrlKey || e.metaKey) zoomAt(s.view.z * Math.exp(-clamp(e.deltaY, -60, 60) * 0.0045), e.clientX - r.left, e.clientY - r.top);
      else setView({ ...s.view, x: s.view.x - (e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX), y: s.view.y - (e.shiftKey && !e.deltaX ? 0 : e.deltaY) });
    };
    stage.current.addEventListener('wheel', wheel, { passive: false });

    const offDb = col.subscribe((ev) => {
      if (!s.boards) return;
      const mine = ev.origin === ctx.window.id;
      if (ev.action === 'delete') {
        s.boards = s.boards.filter((b) => b.id !== ev.id);
        if (ev.id === s.id && !mine) fallback(); else redraw();
        return;
      }
      s.boards = [...s.boards.filter((b) => b.id !== ev.id), ev.doc].sort((a, b) => a.createdAt - b.createdAt);
      if (ev.id === s.id && !mine && !saver.dirty && !s.editing && !s.drag) { s.els = ev.doc.elements || []; s.name = ev.doc.name; }
      redraw();
    });
    const offFs = ctx.fs.subscribe(() => checkPictures());
    col.list().then(async (list) => {
      s.boards = list;
      const want = ctx.args?.id || ctx.prefs.get('last', null);
      const doc = list.find((b) => b.id === want) || [...list].sort((a, b) => b.updatedAt - a.updatedAt)[0];
      if (doc) await open(doc.id); else await create(null, 'My first board');
    }).catch((e) => ctx.toast(e.message));
    const offArgs = ctx.onArgs((a) => { if (a?.id && a.id !== s.id) open(a.id); });
    return () => {
      el.removeEventListener('keydown', kd);
      el.removeEventListener('keyup', ku);
      for (const t of ['copy', 'cut', 'paste']) document.removeEventListener(t, cb);
      removeEventListener('blur', letGo);
      theme.disconnect(); size.disconnect(); offArgs(); offDb?.(); offFs?.();
    };
  }, []);

  // ---------------------------------------------------------------- drawing the window
  const byId = mapById(s.els);
  const theme = themeNow();
  const { view } = s;
  const picked = selected();
  const box = s.tool === 'select' && !s.editing && picked.length ? unionBounds(picked, byId) : null;
  const sr = box && { x: box.x * view.z + view.x, y: box.y * view.z + view.y, w: box.w * view.z, h: box.h * view.z };
  const touch = isTouch();
  const grip = touch ? 20 : 10;
  const handles = [['nw', 0, 0], ['n', 0.5, 0], ['ne', 1, 0], ['e', 1, 0.5], ['se', 1, 1], ['s', 0.5, 1], ['sw', 0, 1], ['w', 0, 0.5]].filter(([id]) => !touch || id.length === 2);
  const soloArrow = picked.length === 1 && picked[0].type === 'arrow' ? picked[0] : null;
  const screen = (p) => ({ x: p.x * view.z + view.x, y: p.y * view.z + view.y });
  const target = s.bind && byId.get(s.bind);
  const src = (el) => (s.missing.has(el.path) ? null : ctx.fs.url(el.path));
  const d = s.drag;

  const has = (...types) => picked.some((e) => types.includes(e.type));
  const showPaper = s.tool === 'note' || (picked.length > 0 && picked.every((e) => e.type === 'note'));
  const showInk = !showPaper && (['pen', 'hl', 'rect', 'ellipse', 'diamond', 'arrow', 'line', 'text'].includes(s.tool) || has('pen', 'hl', 'rect', 'ellipse', 'diamond', 'arrow', 'text'));
  const showFill = ['rect', 'ellipse', 'diamond'].includes(s.tool) || has('rect', 'ellipse', 'diamond');
  const sample = picked.find((e) => !['note', 'image', 'card'].includes(e.type));
  const curColor = sample ? sample.color : s.tool === 'hl' ? s.marker : s.color;
  const curPaper = picked[0]?.type === 'note' ? picked[0].color : s.paper;
  const sizeOf = (e) => (e.type === 'text' ? Object.keys(TEXT_SIZES).find((k) => TEXT_SIZES[k] === e.size) : Object.keys(WIDTHS).find((k) => (e.type === 'hl' ? HL_WIDTHS : WIDTHS)[k] === e.sw));
  const curSize = sample ? sizeOf(sample) : s.size;
  const curFill = picked.find((e) => e.fill)?.fill || s.fill;

  const listOpen = narrow ? drawer : side;
  const toggleList = () => (narrow ? setDrawer(!drawer) : (setSide(!side), ctx.prefs.set('side', !side)));

  return html`<div ref=${root} class=${cls('board-app', narrow && 'board-narrow')}>
    ${listOpen && html`<aside class="board-side" aria-label="Boards">
      <div class="board-side-head"><strong>Boards</strong><span class="grow"></span><button type="button" class="btn btn-small btn-primary" onClick=${newMenu}><${Icon} name="plus" size=${14} /> New</button>
        ${narrow && html`<${IconButton} icon="x" size=${15} title="Close board list" onClick=${() => setDrawer(false)} />`}</div>
      <div class="board-list">
        ${(s.boards || []).map((b) => html`<div class=${cls('board-item', b.id === s.id && 'active')} key=${b.id} onContextMenu=${(e) => boardMenu(e, b)}>
          <button type="button" class="board-item-name ellipsis" title=${isTouch() ? 'Open board (double-tap to rename)' : 'Open board (double-click to rename)'} onClick=${() => (b.id === s.id ? setDrawer(false) : open(b.id))} onDblClick=${() => rename(b)}>${b.id === s.id ? s.name : b.name}</button>
          <${IconButton} icon="more-horizontal" size=${14} title=${`Board actions for ${b.name}`} onClick=${(e) => { const r = e.currentTarget.getBoundingClientRect(); boardMenu({ clientX: r.left, clientY: r.bottom, preventDefault() {}, stopPropagation() {} }, b); }} />
        </div>`)}
      </div>
      ${s.id && html`<div class="board-roots"><${Roots} key=${s.id} ctx=${ctx} item=${docRef('boards', s.id)} />
        <button type="button" class="btn btn-small btn-ghost" title="Show this board in the web of links" onClick=${() => ctx.openApp('mycelium', { ref: docRef('boards', s.id) })}><${Icon} name="waypoints" size=${13} /> See in Mycelium</button></div>`}
    </aside>`}
    <div class="board-wrap">
      <div ref=${stage} class=${cls('board-stage', 'board-tool-' + s.tool, (s.space || d?.kind === 'pan') && 'board-panning')} tabindex="0" role="application" aria-label="Whiteboard" data-no-longpress=${s.tool === 'select' ? undefined : true}
        style=${{ backgroundSize: `${24 * view.z * (view.z < 0.5 ? 4 : 1)}px ${24 * view.z * (view.z < 0.5 ? 4 : 1)}px`, backgroundPosition: `${view.x}px ${view.y}px` }}
        onPointerDown=${down} onPointerMove=${move} onPointerUp=${up} onPointerCancel=${up} onDblClick=${doubleClick} onContextMenu=${menu}
        onDragOver=${(e) => { const t = e.dataTransfer.types; if (t.includes(DRAG_TYPE) || t.includes('Files')) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } }}
        onDrop=${(e) => {
          e.preventDefault(); e.stopPropagation();
          const at = toWorld(e);
          const inside = e.dataTransfer.getData(DRAG_TYPE);
          if (!inside) return importFiles([...e.dataTransfer.files], at);
          const pictures = JSON.parse(inside).filter((f) => IMAGE_EXTS.some((x) => f.name.toLowerCase().endsWith(x)));
          if (!pictures.length) ctx.toast('Only pictures can be dropped on a board.');
          pictures.forEach((f, i) => addImage(f.path, { x: at.x + i * 32, y: at.y + i * 32 }));
        }}>
        <svg class="board-svg">
          <g transform=${`translate(${view.x} ${view.y}) scale(${view.z})`}>
            ${s.els.map((el) => h('g', { key: el.id }, toPreact(drawElement(el, byId, theme, { editing: s.editing?.id, fading: s.fading, src }), h)))}
          </g>
          ${s.guides?.x !== undefined && html`<line class="board-guide" x1=${screen({ x: s.guides.x, y: 0 }).x} x2=${screen({ x: s.guides.x, y: 0 }).x} y1="0" y2="100%" />`}
          ${s.guides?.y !== undefined && html`<line class="board-guide" x1="0" x2="100%" y1=${screen({ x: 0, y: s.guides.y }).y} y2=${screen({ x: 0, y: s.guides.y }).y} />`}
          ${target && html`<rect class="board-bind" x=${screen(target).x - 6} y=${screen(target).y - 6} width=${target.w * view.z + 12} height=${target.h * view.z + 12} rx="8" />`}
          ${d?.kind === 'marquee' && html`<rect class="board-marquee" x=${screen({ x: Math.min(d.p.x, d.to.x), y: 0 }).x} y=${screen({ x: 0, y: Math.min(d.p.y, d.to.y) }).y} width=${Math.abs(d.to.x - d.p.x) * view.z} height=${Math.abs(d.to.y - d.p.y) * view.z} />`}
          ${soloArrow && s.tool === 'select' && !s.editing && arrowEnds(soloArrow, byId).map((p, i) => html`<circle class="board-handle" data-handle=${i ? 'b' : 'a'} cx=${screen(p).x} cy=${screen(p).y} r=${grip * 0.6} />`)}
          ${sr && !soloArrow && html`<g>
            <rect class="board-selbox" x=${sr.x - 4} y=${sr.y - 4} width=${sr.w + 8} height=${sr.h + 8} />
            ${handles.map(([id, fx, fy]) => html`
              <rect class=${'board-handle board-h-' + id} data-handle=${id} x=${sr.x - 4 + (sr.w + 8) * fx - grip / 2} y=${sr.y - 4 + (sr.h + 8) * fy - grip / 2} width=${grip} height=${grip} rx=${grip / 5} />`)}
          </g>`}
        </svg>
        ${s.editing && byId.get(s.editing.id) && html`<${Editor} key=${s.editing.id} el=${byId.get(s.editing.id)} byId=${byId} view=${view} ink=${theme.ink} onInput=${typed} onDone=${(refocus) => finishEdit(refocus === true)} />`}
      </div>

      <div class="board-top" onMouseDown=${(e) => e.preventDefault()}>
        <div class="board-bar" role="toolbar" aria-label="Board tools">
          <${IconButton} icon="panel-left" title="Show or hide the board list" active=${listOpen} onClick=${toggleList} />
          <span class="board-sep"></span>
          ${TOOLS.map((t) => (t ? html`<button type="button" key=${t[0]} class=${cls('iconbtn', s.tool === t[0] && 'active')} title=${`${t[2]} (${t[1].toUpperCase()})`} aria-label=${t[2]} aria-pressed=${s.tool === t[0]} onClick=${() => pickTool(t[0])}><${Glyph} name=${t[3]} /></button>` : html`<span class="board-sep"></span>`))}
          <span class="board-sep"></span>
          <${IconButton} icon="undo-2" title="Undo (Ctrl+Z)" disabled=${!s.past.length} onClick=${undo} />
          <${IconButton} icon="redo-2" title="Redo (Ctrl+Shift+Z)" disabled=${!s.future.length} onClick=${redo} />
          <button type="button" class="btn btn-small" onClick=${(e) => ctx.contextMenu(e, [
            { label: 'PNG to Pictures', icon: 'image', onClick: () => exportAs('png') },
            { label: 'SVG to Pictures', icon: 'download', onClick: () => exportAs('svg') },
          ])}><${Icon} name="download" size=${14} /> Export</button>
        </div>
        ${(showInk || showPaper || picked.length > 0) && html`<div class="board-bar board-style" role="toolbar" aria-label="Style">
          ${showInk && INKS.map((c) => html`<button type="button" key=${c.id} class=${cls('board-swatch', curColor === c.id && 'active')} title=${c.label} aria-label=${`Colour ${c.label}`} style=${{ background: c.value || theme.ink }} onClick=${() => { if (s.tool === 'hl' || sample?.type === 'hl') s.marker = c.id; else s.color = c.id; restyle({ color: c.id }); }}></button>`)}
          ${showPaper && PAPERS.map((c) => html`<button type="button" key=${c.id} class=${cls('board-swatch board-paper', curPaper === c.id && 'active')} title=${c.label} aria-label=${`Note colour ${c.label}`} style=${{ background: paperValue(c.id) }} onClick=${() => { s.paper = c.id; restyle({ paper: c.id }); }}></button>`)}
          ${showInk && html`<span class="board-sep"></span>${['S', 'M', 'L'].map((k) => html`<button type="button" key=${k} class=${cls('btn btn-small', curSize === k && 'active')} aria-label=${`Size ${k}`} title="Line width or text size" onClick=${() => { s.size = k; restyle({ size: k }); }}>${k}</button>`)}`}
          ${showFill && html`<span class="board-sep"></span>${[['none', 'Outline'], ['tint', 'Tint'], ['solid', 'Solid']].map(([k, label]) => html`<button type="button" key=${k} class=${cls('btn btn-small', curFill === k && 'active')} onClick=${() => { s.fill = k; restyle({ fill: k }); }}>${label}</button>`)}`}
          ${picked.length > 0 && html`<span class="board-sep"></span>
            <${IconButton} icon="copy" title="Duplicate (Ctrl+D)" onClick=${duplicate} />
            <${IconButton} icon="arrow-up" title="Bring to front" onClick=${() => reorder(true)} />
            <${IconButton} icon="arrow-down" title="Send to back" onClick=${() => reorder(false)} />
            <${IconButton} icon="trash-2" title="Delete (Del)" onClick=${remove} />`}
        </div>`}
      </div>

      ${s.id && !s.els.length && !s.drag && s.tool === 'select' && html`<div class="board-hint">
        <p>Draw with the tools above, or ${touch ? 'double-tap' : 'double-click'} anywhere to write.</p>
        <div class="row wrap">${TEMPLATES.map((t) => html`<button type="button" class="btn" key=${t.id} onClick=${() => useTemplate(t)}>${t.name}</button>`)}</div>
      </div>`}

      <div class="board-bottom" onMouseDown=${(e) => e.preventDefault()}>
        <div class="board-pill">
          <button type="button" class="btn btn-small btn-ghost board-name ellipsis" title="Rename this board" onClick=${() => { const b = s.boards?.find((x) => x.id === s.id); if (b) rename({ ...b, name: s.name }); }}>${s.name || 'Loading…'}</button>
          <${SaveState} status=${saver.status} />
        </div>
        <div class="board-pill">
          <${IconButton} icon="minus" title="Zoom out (Ctrl+wheel)" onClick=${() => zoomAt(view.z / 1.25)} />
          <button type="button" class="btn btn-small btn-ghost" title="Back to 100%" aria-label="Zoom level" onClick=${() => zoomAt(1)}>${Math.round(view.z * 100)}%</button>
          <${IconButton} icon="plus" title="Zoom in (Ctrl+wheel)" onClick=${() => zoomAt(view.z * 1.25)} />
          <${IconButton} icon="maximize-2" title="Zoom to fit everything (Shift+1)" onClick=${zoomFit} />
        </div>
      </div>
    </div>
  </div>`;
}

export default function mount(el, ctx) {
  if (!document.getElementById('css-board')) document.head.append(Object.assign(document.createElement('link'), { id: 'css-board', rel: 'stylesheet', href: '/apps/board/style.css' }));
  render(html`<${Board} ctx=${ctx} />`, el);
  return () => render(null, el);
}
