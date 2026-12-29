// The open workbook: file, selection, editing, clipboard and undo. Components read from it and call it.
import { Calc, MAX_ROWS, MAX_COLS, cellName, parseName, tidyFormula, shiftFormula } from './formula.js';
import * as M from './model.js';
import { isTouch } from '/core/device.js';
import { template } from './templates.js';

const EXTS = ['.sheet', '.csv'];
const ARROWS = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };
const clamp = (v, max) => Math.max(0, Math.min(max - 1, v));
const unix = (t) => t.replace(/\r\n?/g, '\n').replace(/\n$/, '');

export function createController(ctx, redraw) {
  const S = {
    book: null, file: null, error: null, loading: false,
    sel: { r: 0, c: 0, r2: 0, c2: 0 }, places: {}, tabStart: null,
    edit: null, clip: null, find: null, chart: null, renaming: null,
    undo: [], redo: [],
  };
  let calc = null;
  let saver = null;
  let loadSeq = 0;
  const dom = { editor: null, scroll: null, wantCaret: null, reveal: false };

  const sheet = () => M.sheetById(S.book, S.book.active);
  const values = () => calc || (calc = new Calc(S.book));
  const area = () => M.rect(S.sel);
  const rawAt = (r, c) => sheet().cells[cellName(r, c)]?.v || '';
  const styleAt = (r, c) => sheet().cells[cellName(r, c)]?.s || {};
  // On a touch screen a focused grid would raise the on-screen keyboard, so there this puts the keyboard away.
  const focusGrid = () => (isTouch() ? dom.editor?.blur() : dom.editor?.focus({ preventScroll: true }));

  // ---------------------------------------------------------------- saving

  function fileText(file, book) {
    return file.csv ? M.toDelimited(M.sheetRows(book, book.sheets[0].id, false), file.sep || ',') : M.serialize(book);
  }
  function saveFnFor(file) {
    if (!file.save) {
      file.save = async (book) => {
        if (file.trashed) return;
        const text = fileText(file, book);
        file.written = [...file.written.slice(-4), text];
        await ctx.fs.write(file.path, text);
      };
      file.save.key = file.id;
    }
    return file.save;
  }
  const queueSave = () => { if (S.file && !S.file.trashed) saver.queue(S.book, saveFnFor(S.file)); };

  function setBook(book) {
    S.book = book;
    calc = null;
    queueSave();
    redraw();
  }
  /** Every undoable change goes through here. */
  function apply(book) {
    if (!book || book === S.book) return;
    if (S.clip?.cut) S.clip = null; // editing calls off a pending cut, so stale cells are never moved
    S.undo.push({ book: S.book, sel: { ...S.sel } });
    // Each step holds the sheet's cell table, so very large sheets keep fewer of them.
    const size = Object.keys(sheet().cells).length;
    while (S.undo.length > Math.max(20, Math.min(200, Math.floor(600000 / (size + 1))))) S.undo.shift();
    S.redo = [];
    setBook(book);
  }
  function travel(from, to) {
    if (S.edit) {
      // Undo while typing only takes back what is being typed.
      const typed = S.edit.draft !== (M.sheetById(S.book, S.edit.sheet).cells[cellName(S.edit.r, S.edit.c)]?.v || '');
      S.edit = null;
      if (typed) return redraw();
    }
    const step = from.pop();
    if (!step) return;
    to.push({ book: S.book, sel: { ...S.sel } });
    S.sel = { ...step.sel };
    S.clip = null;
    setBook(step.book);
    reveal();
  }
  const undo = () => travel(S.undo, S.redo);
  const redo = () => travel(S.redo, S.undo);

  // ---------------------------------------------------------------- files

  function show(book, file) {
    Object.assign(S, { book, file, error: null, sel: { r: 0, c: 0, r2: 0, c2: 0 }, places: {}, undo: [], redo: [], edit: null, clip: null, find: null, chart: null, tabStart: null });
    calc = null;
    if (dom.scroll) dom.scroll.scrollTo(0, 0);
    ctx.setTitle(file.name);
    ctx.remember({ path: file.path });
    redraw();
    // A window restored in the background must not take the keyboard from the one being used.
    setTimeout(() => { if (ctx.window.isFocused()) focusGrid(); }, 30);
  }

  async function load(path) {
    commit();
    await saver.flush();
    const seq = ++loadSeq;
    S.loading = true;
    redraw();
    try {
      const info = await ctx.fs.stat(path);
      const text = await ctx.fs.readText(info.path);
      if (seq !== loadSeq) return;
      const csv = ctx.paths.extname(info.path) === '.csv';
      let book;
      if (csv) {
        const name = info.name.replace(/\.csv$/i, '').replace(/[!:\[\]*?/\\]/g, ' ').slice(0, 40) || 'Sheet1';
        const blank = M.newBook([M.newSheet(name)]);
        const rows = M.parseDelimited(text, M.detectSeparator(text));
        // Opening only part of a file and then saving would destroy the rest.
        if (M.tooBig(rows)) throw new Error(`it has more than ${MAX_ROWS.toLocaleString('en-US')} rows or ${MAX_COLS} columns.`);
        book = M.writeRows(blank, blank.sheets[0].id, rows);
      } else book = M.deserialize(text);
      show(book, { id: info.id, path: info.path, name: info.name, csv, sep: csv ? M.detectSeparator(text) : ',', trashed: false, written: [text] });
    } catch (e) {
      if (seq !== loadSeq) return;
      S.book = null;
      S.file = null;
      S.error = e.status === 404 ? `${path} is no longer there.` : `Could not open ${ctx.paths.basename(path)}: ${e instanceof SyntaxError ? 'it is not a workbook.' : e.message}`;
      ctx.setTitle('');
    } finally {
      if (seq === loadSeq) { S.loading = false; redraw(); }
    }
  }

  /** Writes a new file next to the others without ever replacing one. */
  async function writeFresh(folder, base, ext, text) {
    for (let i = 1; i < 200; i++) {
      const path = ctx.paths.join(folder, `${base}${i > 1 ? ' ' + i : ''}${ext}`);
      if (await ctx.fs.exists(path)) continue;
      try {
        await ctx.fs.write(path, text, { overwrite: false });
        return path;
      } catch (e) { if (e.status !== 409) throw e; }
    }
    throw new Error('Too many files with that name.');
  }

  async function create(kind) {
    try {
      const { name, book } = template(kind);
      const path = await writeFresh('/Documents', name, '.sheet', M.serialize(book));
      await load(path);
    } catch (e) { ctx.toast('Could not create the workbook: ' + e.message); }
  }

  async function open() {
    commit();
    const path = await ctx.pickFile({ extensions: EXTS });
    if (path) await load(path);
    else focusGrid();
  }

  async function saveAs() {
    commit();
    const stem = S.file.name.replace(/\.(sheet|csv)$/i, '');
    const path = await ctx.saveFile({ defaultName: stem + '.sheet', extensions: ['.sheet'], folder: ctx.paths.dirname(S.file.path) });
    if (!path) return focusGrid();
    try {
      await saver.flush();
      const draft = { path, csv: false, written: [] };
      const text = fileText(draft, S.book);
      const info = await ctx.fs.write(path, text);
      S.file = { ...draft, id: info.id, name: info.name, trashed: false, written: [text] };
      ctx.setTitle(info.name);
      ctx.remember({ path: info.path });
      ctx.toast(`Saved as ${info.name}`);
      redraw();
    } catch (e) { ctx.toast('Could not save: ' + e.message); }
    focusGrid();
  }

  async function close() {
    commit();
    await saver.flush();
    S.book = null;
    S.file = null;
    S.error = null;
    ctx.setTitle('');
    ctx.remember({});
    redraw();
  }

  async function save() {
    commit();
    queueSave();
    await saver.flush();
    focusGrid();
  }

  /** Keeps up with renames, the Trash and edits made by other windows. */
  async function fileChanged({ action, file }) {
    const cur = S.file;
    if (!cur) return;
    const mine = file?.id === cur.id;
    if (action === 'update' && mine) {
      const text = await ctx.fs.readText(cur.path).catch(() => null);
      if (text === null || S.file !== cur || cur.written.includes(text) || saver.dirty || S.edit) return;
      const at = { ...S.sel };
      const active = S.book.active;
      await load(cur.path);
      if (S.book?.sheets.some((s) => s.id === active)) S.book = { ...S.book, active };
      S.sel = at;
      redraw();
      return;
    }
    if (action === 'update' || action === 'create') return;
    try {
      const info = await ctx.fs.statId(cur.id);
      if (S.file !== cur) return;
      follow(cur, info);
    } catch (e) {
      if (S.file !== cur || e.status !== 404) return;
      cur.trashed = true; // saving would quietly bring it back
    }
    redraw();
  }
  function follow(file, info) {
    Object.assign(file, { trashed: false, path: info.path, name: info.name });
    ctx.setTitle(info.name);
    ctx.remember({ path: info.path });
  }

  async function recover() {
    try {
      follow(S.file, await ctx.fs.restore(S.file.id));
      queueSave();
    } catch (e) { ctx.toast('Could not restore: ' + e.message + ' Use Save as instead.'); }
    redraw();
    focusGrid();
  }

  // ---------------------------------------------------------------- selection

  function reveal() { dom.reveal = true; }

  /** The grid grows as you move towards its edge. */
  function room(r, c) {
    const s = sheet();
    const rows = r > s.rows - 4 ? Math.min(MAX_ROWS, r + 30) : s.rows;
    const ncols = c > s.ncols - 3 ? Math.min(MAX_COLS, c + 6) : s.ncols;
    if (rows !== s.rows || ncols !== s.ncols) S.book = M.withSheet(S.book, s.id, (x) => ({ ...x, rows, ncols }));
  }

  function select(r, c, extend = false) {
    r = clamp(r, MAX_ROWS);
    c = clamp(c, MAX_COLS);
    room(r, c);
    S.sel = extend ? { ...S.sel, r2: r, c2: c } : { r, c, r2: r, c2: c };
    S.chart = null;
    reveal();
    redraw();
  }
  function selectArea(r, c, r2, c2) {
    S.sel = { r, c, r2, c2 };
    S.chart = null;
    redraw();
  }

  /** Ctrl+arrow: to the end of this run of data, or on to the next one. */
  function dataEdge(r, c, dr, dc) {
    const s = sheet();
    const end = M.extent(s);
    const full = (a, b) => !!s.cells[cellName(a, b)]?.v;
    const inside = (a, b) => a >= 0 && b >= 0 && a <= end.r && b <= end.c;
    if (!inside(r + dr, c + dc)) return dr > 0 ? [Math.max(r, s.rows - 1), c] : dc > 0 ? [r, Math.max(c, s.ncols - 1)] : [dr ? 0 : r, dc ? 0 : c];
    const running = full(r, c) && full(r + dr, c + dc);
    for (;;) {
      r += dr;
      c += dc;
      if (running ? !inside(r + dr, c + dc) || !full(r + dr, c + dc) : full(r, c)) return [r, c];
      if (!inside(r + dr, c + dc)) return [r, c];
    }
  }

  function move(dr, dc, extend = false, jump = false) {
    const from = extend ? [S.sel.r2, S.sel.c2] : [S.sel.r, S.sel.c];
    const to = jump ? dataEdge(from[0], from[1], dr, dc) : [from[0] + dr, from[1] + dc];
    S.tabStart = null;
    select(to[0], to[1], extend);
  }
  function enterMove(up) {
    const c = S.tabStart ?? S.sel.c;
    S.tabStart = null;
    select(S.sel.r + (up ? -1 : 1), c);
  }
  function tabMove(back) {
    const start = S.tabStart ?? S.sel.c;
    select(S.sel.r, S.sel.c + (back ? -1 : 1));
    S.tabStart = start;
  }

  // ---------------------------------------------------------------- editing

  function startEdit(mode, draft, caretAtEnd = true) {
    if (!S.book) return;
    const { r, c } = S.sel;
    S.chart = null;
    S.edit = { sheet: S.book.active, r, c, mode, draft: draft ?? rawAt(r, c), point: null, input: dom.editor };
    if (caretAtEnd && mode === 'edit') dom.wantCaret = { el: dom.editor, at: S.edit.draft.length };
    reveal();
    redraw();
  }
  function type(value, input) {
    if (!S.edit) startEdit(input === dom.editor ? 'enter' : 'bar', value);
    S.edit.draft = value;
    S.edit.input = input;
    S.edit.point = null;
    redraw();
  }
  function commit() {
    const e = S.edit;
    if (!e || !S.book) return;
    S.edit = null;
    let v = e.draft;
    if (v.length > 1 && v[0] === '=') v = tidyFormula(v);
    else if (!v.trim()) v = '';
    const old = M.sheetById(S.book, e.sheet).cells[cellName(e.r, e.c)];
    if (v === (old?.v || '')) return redraw();
    const fmt = v[0] === '=' && !old?.s?.fmt ? M.inheritedFormat(S.book, e.sheet, v) : null;
    return apply(M.setCells(S.book, e.sheet, [{ r: e.r, c: e.c, v, s: fmt ? { fmt } : undefined }]));
  }
  function cancel() {
    S.edit = null;
    redraw();
  }
  /** Ctrl+Enter: the same entry in every selected cell, with relative references adjusted. */
  function fillSelection() {
    const e = S.edit;
    S.edit = null;
    const v = e.draft[0] === '=' ? tidyFormula(e.draft) : e.draft;
    const edits = [];
    M.eachCell(area(), (r, c) => edits.push({ r, c, v: shiftFormula(v, r - e.r, c - e.c) }));
    apply(M.setCells(S.book, e.sheet, edits));
  }

  /** While writing a formula, clicking or arrowing to a cell types its address. */
  function canPoint() {
    const e = S.edit;
    if (!e || e.draft[0] !== '=') return false;
    if (e.point) return true;
    const caret = e.input?.selectionStart ?? e.draft.length;
    return /[=(,;+\-*/^&<>:]\s*$/.test(e.draft.slice(0, caret));
  }
  function pointAt(r, c, extend) {
    const e = S.edit;
    r = clamp(r, MAX_ROWS);
    c = clamp(c, MAX_COLS);
    if (!e.point) {
      const at = e.input?.selectionStart ?? e.draft.length;
      e.point = { r, c, r2: r, c2: c, start: at, end: at };
    } else if (extend) Object.assign(e.point, { r2: r, c2: c });
    else Object.assign(e.point, { r, c, r2: r, c2: c });
    const text = M.rectName(M.rect(e.point));
    e.draft = e.draft.slice(0, e.point.start) + text + e.draft.slice(e.point.end);
    e.point.end = e.point.start + text.length;
    dom.wantCaret = { el: e.input, at: e.point.end };
    redraw();
  }

  // ---------------------------------------------------------------- clipboard

  function copy(cut, event) {
    if (!S.book) return;
    // A whole row, column or sheet means the part of it that is used.
    const a = { ...area() };
    const end = M.extent(sheet());
    if (a.r1 === 0 && a.r2 >= sheet().rows - 1) a.r2 = Math.max(0, end.r);
    if (a.c1 === 0 && a.c2 >= sheet().ncols - 1) a.c2 = Math.max(0, end.c);
    S.clip = M.copyBlock(S.book, S.book.active, a, cut);
    if (event) {
      event.preventDefault();
      event.clipboardData.setData('text/plain', S.clip.text);
    } else {
      navigator.clipboard?.writeText(S.clip.text).catch(() => {});
      focusGrid();
    }
    redraw();
  }
  function paste(text) {
    const at = { ...area() };
    // Into a whole column or row, a copied block goes in once instead of repeating to the end.
    if (S.clip && at.r1 === 0 && at.r2 >= sheet().rows - 1) at.r2 = 0;
    if (S.clip && at.c1 === 0 && at.c2 >= sheet().ncols - 1) at.c2 = 0;
    const own = S.clip && (text === null || unix(text) === unix(S.clip.text));
    if (own) {
      const h = S.clip.cells.length;
      const w = S.clip.cells[0].length;
      const tall = !S.clip.cut && (at.r2 - at.r1 + 1) % h === 0 ? at.r2 - at.r1 + 1 : h;
      const wide = !S.clip.cut && (at.c2 - at.c1 + 1) % w === 0 ? at.c2 - at.c1 + 1 : w;
      apply(M.pasteBlock(S.book, S.clip, S.book.active, at));
      if (S.clip?.cut) S.clip = null;
      return selectArea(at.r1, at.c1, clamp(at.r1 + tall - 1, MAX_ROWS), clamp(at.c1 + wide - 1, MAX_COLS));
    }
    if (!text) return undefined;
    const plain = unix(text);
    let rows = plain.includes('\t') ? M.parseDelimited(plain, '\t') : plain.split('\n').map((l) => [l]);
    if (!rows.length) rows = [['']];
    const width = Math.max(...rows.map((r) => r.length));
    S.clip = null;
    if (rows.length === 1 && width === 1) {
      const edits = [];
      M.eachCell(at, (r, c) => edits.push({ r, c, v: rows[0][0] }));
      return apply(M.setCells(S.book, S.book.active, edits));
    }
    apply(M.writeRows(S.book, S.book.active, rows, at.r1, at.c1));
    return selectArea(at.r1, at.c1, clamp(at.r1 + rows.length - 1, MAX_ROWS), clamp(at.c1 + width - 1, MAX_COLS));
  }
  async function pasteFromMenu() {
    let text = null;
    try { text = await navigator.clipboard.readText(); } catch { /* no permission: use what was copied here */ }
    if (text === null && !S.clip) ctx.toast('Press Ctrl+V to paste from another program.');
    else paste(text);
    focusGrid();
  }

  // ---------------------------------------------------------------- changes to the selection

  function clearSelection(what = 'content') {
    if (S.chart) return removeChart(S.chart);
    const edits = values().occupied({ sheet: sheet(), ...area() }).map(({ r, c }) => ({ r, c, v: '' }));
    if (what === 'all' || what === 'format') {
      edits.length = 0;
      M.eachCell(area(), (r, c) => edits.push(what === 'all' ? { r, c, v: '', s: null } : { r, c, s: null }));
    }
    if (edits.length) apply(M.setCells(S.book, S.book.active, edits));
  }
  function setStyle(patch) {
    commit();
    const a = area();
    const edits = [];
    // Formatting a huge selection touches its filled cells, so the file does not balloon with blanks.
    if ((a.r2 - a.r1 + 1) * (a.c2 - a.c1 + 1) > 5000) for (const { r, c } of values().occupied({ sheet: sheet(), ...a })) edits.push({ r, c, s: patch });
    else M.eachCell(a, (r, c) => edits.push({ r, c, s: patch }));
    apply(M.setCells(S.book, S.book.active, edits));
    focusGrid();
  }
  const toggle = (key) => setStyle({ [key]: !styleAt(S.sel.r, S.sel.c)[key] });
  function decimals(step) {
    const { r, c } = S.sel;
    setStyle(M.decimalsFor(values().value(sheet(), r, c), styleAt(r, c), rawAt(r, c), step));
  }

  function lines(axis, where) {
    commit();
    const a = area();
    const [from, to] = axis === 'r' ? [a.r1, a.r2] : [a.c1, a.c2];
    const n = to - from + 1;
    apply(M.structural(S.book, S.book.active, axis, where === 'after' ? to + 1 : from, where === 'delete' ? -n : n));
    if (where === 'after') {
      if (axis === 'r') S.sel = { ...S.sel, r: a.r2 + 1, r2: a.r2 + n };
      else S.sel = { ...S.sel, c: a.c2 + 1, c2: a.c2 + n };
    }
    S.clip = null;
    redraw();
    focusGrid();
  }

  function sort(desc) {
    commit();
    const s = sheet();
    const a = area();
    const single = a.r1 === a.r2;
    const wholeColumn = a.r1 === 0 && a.r2 >= s.rows - 1;
    let block = a;
    if (single) block = M.blockAround(s, a.r1, a.c1);
    else if (wholeColumn) { const end = M.extent(s); block = { r1: 0, c1: 0, r2: end.r, c2: end.c }; }
    if (block.r2 <= block.r1) { ctx.toast('Nothing to sort here yet.'); return focusGrid(); }
    if (single || wholeColumn) block = M.withoutTotals(s, block);
    if (M.hasHeader(S.book, s.id, block)) block = { ...block, r1: block.r1 + 1 };
    const col = Math.max(block.c1, Math.min(block.c2, S.sel.c));
    apply(M.sortRange(S.book, s.id, block, col, desc));
    const sorted = S.book;
    ctx.toast(`Sorted ${M.rectName(block)} by column ${M.columnLabel(col)}, ${desc ? 'Z to A' : 'A to Z'}.`, { action: 'Undo', onAction: () => { if (S.book === sorted) undo(); } });
    return focusGrid();
  }

  function fillDrag(src, dest) {
    apply(M.fillRange(S.book, S.book.active, src, dest));
    selectArea(dest.r1, dest.c1, dest.r2, dest.c2);
  }
  /** Ctrl+D: copy the top row of the selection down (or the cell above into one cell). */
  function fillDown() {
    const a = area();
    const top = a.r1 === a.r2 ? a.r1 - 1 : a.r1;
    if (top < 0) return;
    const clip = M.copyBlock(S.book, S.book.active, { r1: top, r2: top, c1: a.c1, c2: a.c2 });
    apply(M.pasteBlock(S.book, clip, S.book.active, { ...a, r1: top === a.r1 ? a.r1 + 1 : a.r1 }));
  }
  function setWidth(col, width) {
    const a = area();
    const s = sheet();
    const full = a.r1 === 0 && a.r2 >= s.rows - 1;
    const cols = { ...s.cols };
    if (full && col >= a.c1 && col <= a.c2) for (let c = a.c1; c <= a.c2; c++) cols[c] = width;
    else cols[col] = width;
    apply(M.withSheet(S.book, s.id, (x) => ({ ...x, cols })));
  }

  // ---------------------------------------------------------------- sheets

  function goSheet(id) {
    commit();
    if (id === S.book.active) return focusGrid();
    S.places[S.book.active] = { sel: S.sel, top: dom.scroll?.scrollTop || 0, left: dom.scroll?.scrollLeft || 0 };
    const place = S.places[id] || { sel: { r: 0, c: 0, r2: 0, c2: 0 }, top: 0, left: 0 };
    S.book = { ...S.book, active: id };
    S.sel = place.sel;
    S.chart = null;
    queueSave();
    redraw();
    setTimeout(() => { dom.scroll?.scrollTo(place.left, place.top); if (!S.renaming) focusGrid(); });
    return undefined;
  }
  function addSheet() {
    commit();
    apply(M.addSheet(S.book));
    S.sel = { r: 0, c: 0, r2: 0, c2: 0 };
    redraw();
    setTimeout(() => { dom.scroll?.scrollTo(0, 0); if (!S.renaming) focusGrid(); });
  }
  function renameSheet(id, name) {
    name = name.trim();
    const problem = M.nameProblem(S.book, id, name);
    if (problem) { ctx.toast(problem); return false; }
    if (name !== M.sheetById(S.book, id).name) apply(M.renameSheet(S.book, id, name));
    return true;
  }
  async function deleteSheet(id) {
    commit();
    const s = M.sheetById(S.book, id);
    if (S.book.sheets.length < 2) return ctx.toast('A workbook needs at least one sheet.');
    const used = Object.keys(s.cells).length || s.charts.length;
    if (used && !(await ctx.confirm(`Delete “${s.name}” and everything on it? You can undo this.`, { title: 'Delete sheet?', ok: 'Delete', danger: true }))) return focusGrid();
    apply(M.deleteSheet(S.book, id));
    S.sel = { r: 0, c: 0, r2: 0, c2: 0 };
    redraw();
    return focusGrid();
  }
  function duplicateSheet(id) {
    commit();
    apply(M.duplicateSheet(S.book, id));
    focusGrid();
  }

  // ---------------------------------------------------------------- charts

  const patchSheet = (change) => apply(M.withSheet(S.book, S.book.active, change));
  function addChart(type, place) {
    commit();
    const s = sheet();
    let range = area();
    if (range.r1 === range.r2 && range.c1 === range.c2) range = M.blockAround(s, range.r1, range.c1);
    if (!values().occupied({ sheet: s, ...range }).some(({ r, c }) => typeof values().value(s, r, c) === 'number')) {
      ctx.toast('Select cells that contain numbers, then add a chart.');
      return focusGrid();
    }
    const chart = { id: Math.random().toString(36).slice(2, 9), type, range, title: '', w: 420, h: 270, ...place(range, s.charts.length) };
    patchSheet((x) => ({ ...x, charts: [...x.charts, chart] }));
    S.chart = chart.id;
    redraw();
    return focusGrid();
  }
  const updateChart = (id, patch) => patchSheet((x) => ({ ...x, charts: x.charts.map((c) => (c.id === id ? { ...c, ...patch } : c)) }));
  function removeChart(id) {
    S.chart = null;
    patchSheet((x) => ({ ...x, charts: x.charts.filter((c) => c.id !== id) }));
    focusGrid();
  }

  // ---------------------------------------------------------------- find and replace

  function matches() {
    const q = S.find?.q.toLowerCase();
    if (!q || !S.book) return [];
    const out = [];
    for (const s of S.book.sheets) {
      const here = [];
      for (const [name, cell] of Object.entries(s.cells)) {
        if (!cell.v) continue;
        const at = parseName(name);
        const shown = M.display(values().value(s, at.r, at.c), cell.s, cell.v).text;
        if (shown.toLowerCase().includes(q) || cell.v.toLowerCase().includes(q)) here.push({ sheet: s.id, ...at });
      }
      out.push(...here.sort((a, b) => a.r - b.r || a.c - b.c));
    }
    return out;
  }
  function goMatch(step, fromHere = false) {
    const list = matches();
    if (!list.length) return redraw();
    const order = new Map(S.book.sheets.map((s, i) => [s.id, i]));
    const rank = (m) => order.get(m.sheet) * 1e9 + m.r * 1000 + m.c;
    const here = order.get(S.book.active) * 1e9 + S.sel.r * 1000 + S.sel.c;
    let i = step > 0 ? list.findIndex((m) => (fromHere ? rank(m) >= here : rank(m) > here)) : list.map(rank).filter((x) => x < here).length - 1;
    if (i < 0) i = step > 0 ? 0 : list.length - 1;
    const m = list[i];
    if (m.sheet !== S.book.active) { S.places[S.book.active] = { sel: S.sel, top: 0, left: 0 }; S.book = { ...S.book, active: m.sheet }; }
    S.sel = { r: m.r, c: m.c, r2: m.r, c2: m.c };
    reveal();
    return redraw();
  }
  function replace(all) {
    const q = S.find.q;
    if (!q) return;
    const re = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
    const swap = (raw) => raw.replace(re, () => S.find.with);
    let book = S.book;
    let n = 0;
    const targets = matches().filter((m) => all || (m.sheet === S.book.active && m.r === S.sel.r && m.c === S.sel.c));
    for (const m of targets) {
      const raw = M.sheetById(book, m.sheet).cells[cellName(m.r, m.c)].v;
      const next = swap(raw);
      if (next !== raw) { book = M.setCells(book, m.sheet, [{ r: m.r, c: m.c, v: next }]); n++; }
    }
    apply(book);
    if (all) ctx.toast(n ? `Replaced in ${n} ${n === 1 ? 'cell' : 'cells'}.` : 'Nothing to replace.');
    else goMatch(1);
  }
  function openFind() {
    commit();
    S.find = S.find || { q: '', with: '' };
    S.find.focus = true;
    redraw();
  }
  function closeFind() {
    S.find = null;
    redraw();
    focusGrid();
  }

  // ---------------------------------------------------------------- keyboard

  const eat = (e) => { e.preventDefault(); e.stopPropagation(); };

  function keydown(e) {
    if (!S.book || e.isComposing || e.keyCode === 229) return;
    const mod = e.ctrlKey || e.metaKey;
    const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    if (S.edit) { editKey(e, mod, key); return; }
    if (e.altKey && !mod) return;
    if (ARROWS[key]) { eat(e); move(...ARROWS[key], e.shiftKey, mod); } else if (key === 'Tab') { eat(e); tabMove(e.shiftKey); } else if (key === 'Enter') { eat(e); enterMove(e.shiftKey); } else if (key === 'F2') { eat(e); startEdit('edit'); } else if (key === 'Delete' || key === 'Backspace') { eat(e); clearSelection(); } else if (key === 'Escape') {
      if (S.clip) { eat(e); S.clip = null; redraw(); } else if (S.find) { eat(e); closeFind(); }
    } else if (key === 'Home') { eat(e); S.tabStart = null; select(mod ? 0 : e.shiftKey ? S.sel.r2 : S.sel.r, 0, e.shiftKey); } else if (key === 'End') {
      eat(e);
      const end = M.extent(sheet());
      select(mod ? Math.max(0, end.r) : e.shiftKey ? S.sel.r2 : S.sel.r, Math.max(0, end.c), e.shiftKey);
    } else if (key === 'PageDown' || key === 'PageUp') {
      eat(e);
      const page = Math.max(1, Math.floor((dom.scroll?.clientHeight || 400) / M.ROW_H) - 2);
      move(key === 'PageDown' ? page : -page, 0, e.shiftKey);
    } else if (mod && !e.altKey) {
      const run = {
        a: () => { const s = sheet(); selectArea(0, 0, s.rows - 1, s.ncols - 1); },
        b: () => toggle('b'),
        i: () => toggle('i'),
        z: () => (e.shiftKey ? redo() : undo()),
        y: redo,
        f: openFind,
        s: save,
        d: fillDown,
        ';': () => startEdit('enter', new Date().toLocaleDateString('en-CA')),
      }[key];
      if (run) { eat(e); run(); }
    }
  }

  function editKey(e, mod, key) {
    const edit = S.edit;
    if (key === 'Escape') { eat(e); cancel(); focusGrid(); } else if (key === 'Enter' && e.altKey) {
      eat(e);
      const el = e.target;
      if (el.tagName !== 'TEXTAREA') return;
      el.setRangeText('\n', el.selectionStart, el.selectionEnd, 'end');
      edit.mode = 'edit';
      type(el.value, el);
    } else if (key === 'Enter') {
      eat(e);
      if (mod) fillSelection();
      else { commit(); enterMove(e.shiftKey); }
      // Return on an on-screen keyboard keeps it up, ready for the next cell.
      if (!isTouch() || e.target !== dom.editor) focusGrid();
    } else if (key === 'Tab') { eat(e); commit(); tabMove(e.shiftKey); focusGrid(); } else if (key === 'F2') {
      eat(e);
      edit.mode = edit.mode === 'enter' ? 'edit' : 'enter';
      edit.point = null;
      redraw();
    } else if (mod && key === 's') { eat(e); save(); } else if (mod && (key === 'z' || key === 'y')) e.stopPropagation(); else if (edit.mode === 'enter' && ARROWS[key] && !mod) {
      eat(e);
      if (canPoint()) {
        const [dr, dc] = ARROWS[key];
        const p = edit.point;
        const from = p ? (e.shiftKey ? [p.r2, p.c2] : [p.r, p.c]) : [edit.r, edit.c];
        pointAt(from[0] + dr, from[1] + dc, e.shiftKey);
      } else { commit(); move(...ARROWS[key], e.shiftKey); focusGrid(); }
    }
  }

  return {
    S, dom,
    set saver(v) { saver = v; },
    sheet, values, area, rawAt, styleAt, focusGrid, reveal, redraw,
    apply, undo, redo, load, create, open, saveAs, save, close, fileChanged, recover,
    select, selectArea, move, enterMove, tabMove,
    startEdit, type, commit, cancel, canPoint, pointAt,
    copy, paste, pasteFromMenu,
    clearSelection, setStyle, toggle, decimals, lines, sort, fillDrag, fillDown, setWidth,
    goSheet, addSheet, renameSheet, deleteSheet, duplicateSheet,
    addChart, updateChart, removeChart,
    matches, goMatch, replace, openFind, closeFind,
    keydown,
    importRows(name, text) {
      commit();
      let base = name.replace(/\.[^.]*$/, '').replace(/[!:\[\]*?/\\]/g, ' ').slice(0, 30).trim() || 'Imported';
      for (let i = 2; S.book.sheets.some((s) => s.name.toLowerCase() === base.toLowerCase()); i++) base = `${base.replace(/ \d+$/, '')} ${i}`;
      const added = M.newSheet(base);
      const book = { ...S.book, sheets: [...S.book.sheets, added], active: added.id };
      const rows = M.parseDelimited(text, M.detectSeparator(text));
      if (M.tooBig(rows)) ctx.toast(`Only the first ${MAX_ROWS.toLocaleString('en-US')} rows were imported.`);
      apply(M.writeRows(book, added.id, rows));
      S.sel = { r: 0, c: 0, r2: 0, c2: 0 };
      redraw();
      focusGrid();
    },
  };
}
