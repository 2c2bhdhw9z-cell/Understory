// Workbook data and every edit that can be made to it. Pure functions: each returns a new workbook.
import {
  Calc, Err, DateVal, MAX_ROWS, MAX_COLS, cellName, colName, parseName, parseNumber, literal, general, textOf, serialToIso,
  mapRefs, shiftFormula, adjustFormula, adjustSpan, refText, tokenize,
} from './formula.js';

export const COL_W = 104;
export const ROW_H = 26;
const uid = () => Math.random().toString(36).slice(2, 9);

export const newSheet = (name) => ({ id: uid(), name, cells: {}, cols: {}, rows: 100, ncols: 26, charts: [] });
export function newBook(sheets) {
  const list = sheets || [newSheet('Sheet1')];
  return { app: 'sheets', version: 1, active: list[0].id, sheets: list };
}

export const serialize = (book) => JSON.stringify(book);

/** Reads a saved workbook, filling in anything missing. Throws if the text is not a workbook. */
export function deserialize(text) {
  if (!String(text).trim()) return newBook();
  const data = JSON.parse(text);
  if (!data || !Array.isArray(data.sheets) || !data.sheets.length) throw new Error('This file is not a workbook.');
  const sheets = data.sheets.map((s, i) => {
    const base = newSheet(s.name || `Sheet${i + 1}`);
    const cells = {};
    for (const [key, cell] of Object.entries(s.cells || {})) {
      if (!parseName(key)) continue;
      cells[key.toUpperCase()] = typeof cell === 'object' && cell ? { ...cell, v: String(cell.v ?? '') } : { v: String(cell) };
    }
    return { ...base, ...s, id: s.id || base.id, name: base.name, cells, cols: s.cols || {}, charts: Array.isArray(s.charts) ? s.charts : [] };
  });
  return { app: 'sheets', version: 1, sheets, active: sheets.some((s) => s.id === data.active) ? data.active : sheets[0].id };
}

export const sheetById = (book, id) => book.sheets.find((s) => s.id === id) || book.sheets[0];
export const withSheet = (book, id, change) => ({ ...book, sheets: book.sheets.map((s) => (s.id === id ? change(s) : s)) });

export const rect = (a) => ({ r1: Math.min(a.r, a.r2), c1: Math.min(a.c, a.c2), r2: Math.max(a.r, a.r2), c2: Math.max(a.c, a.c2) });
export const rectName = ({ r1, c1, r2, c2 }) => cellName(r1, c1) + (r1 === r2 && c1 === c2 ? '' : ':' + cellName(r2, c2));

/** The last row and column that hold anything. */
export function extent(sheet) {
  let r = -1;
  let c = -1;
  for (const name in sheet.cells) {
    if (!sheet.cells[name].v) continue;
    const at = parseName(name);
    if (at.r > r) r = at.r;
    if (at.c > c) c = at.c;
  }
  return { r, c };
}

/** Grows the visible grid so a position is inside it with some room to spare. */
function grown(sheet, r, c) {
  const rows = Math.min(MAX_ROWS, Math.max(sheet.rows, r + 1));
  const ncols = Math.min(MAX_COLS, Math.max(sheet.ncols, c + 1));
  return rows === sheet.rows && ncols === sheet.ncols ? sheet : { ...sheet, rows, ncols };
}

const isBlank = (cell) => !cell || (!cell.v && !(cell.s && Object.keys(cell.s).length));
function put(cells, name, cell) {
  if (isBlank(cell)) delete cells[name];
  else cells[name] = cell;
}

/** edits: [{ r, c, v?, s? }] where v replaces the content and s patches the style (null clears it). */
export function setCells(book, sheetId, edits) {
  return withSheet(book, sheetId, (sheet) => {
    const cells = { ...sheet.cells };
    let maxR = 0;
    let maxC = 0;
    for (const e of edits) {
      if (e.r >= MAX_ROWS || e.c >= MAX_COLS) continue;
      const name = cellName(e.r, e.c);
      const old = cells[name] || { v: '' };
      const next = { v: e.v === undefined ? old.v : e.v };
      if (e.s === null) delete next.s;
      else {
        const s = { ...old.s, ...e.s };
        for (const k in s) if (s[k] === undefined || s[k] === false || s[k] === '') delete s[k];
        if (Object.keys(s).length) next.s = s;
      }
      put(cells, name, next);
      if (next.v) { maxR = Math.max(maxR, e.r); maxC = Math.max(maxC, e.c); }
    }
    return grown({ ...sheet, cells }, maxR, maxC);
  });
}

export const eachCell = ({ r1, c1, r2, c2 }, fn) => { for (let r = r1; r <= r2; r++) for (let c = c1; c <= c2; c++) fn(r, c); };

const sameName = (a, b) => a.toLowerCase() === b.toLowerCase();

/** Inserts (n > 0) or deletes (n < 0) rows or columns at `at`, keeping every formula and chart pointing at its data. */
export function structural(book, sheetId, axis, at, n) {
  const target = sheetById(book, sheetId);
  return {
    ...book,
    sheets: book.sheets.map((sheet) => {
      const own = sheet.id === sheetId;
      const isTarget = (name) => (name === null ? own : sameName(name, target.name));
      const cells = {};
      for (const [name, cell] of Object.entries(sheet.cells)) {
        const pos = parseName(name);
        if (own) {
          const span = adjustSpan(pos[axis], pos[axis], at, n);
          if (!span) continue;
          pos[axis] = span[0];
        }
        if (pos.r >= MAX_ROWS || pos.c >= MAX_COLS) continue;
        const v = adjustFormula(cell.v, axis, at, n, isTarget);
        cells[cellName(pos.r, pos.c)] = v === cell.v ? cell : { ...cell, v };
      }
      const charts = sheet.charts.map((chart) => {
        if (!own) return chart;
        const k = axis === 'r' ? ['r1', 'r2'] : ['c1', 'c2'];
        const span = adjustSpan(chart.range[k[0]], chart.range[k[1]], at, n);
        return span ? { ...chart, range: { ...chart.range, [k[0]]: span[0], [k[1]]: span[1] } } : null;
      }).filter(Boolean);
      const next = { ...sheet, cells, charts };
      if (own) {
        if (axis === 'c') {
          const cols = {};
          for (const [c, w] of Object.entries(sheet.cols)) {
            const span = adjustSpan(+c, +c, at, n);
            if (span) cols[span[0]] = w;
          }
          next.cols = cols;
          next.ncols = Math.min(MAX_COLS, Math.max(12, sheet.ncols + Math.max(0, n)));
        } else next.rows = Math.min(MAX_ROWS, Math.max(40, sheet.rows + n));
      }
      return next;
    }),
  };
}

// ---------------------------------------------------------------- sheets

export function freeName(book, base = 'Sheet') {
  for (let i = book.sheets.length + 1; ; i++) {
    const name = base + i;
    if (!book.sheets.some((s) => sameName(s.name, name))) return name;
  }
}
export function addSheet(book) {
  const sheet = newSheet(freeName(book));
  return { ...book, active: sheet.id, sheets: [...book.sheets, sheet] };
}
/** null when the name is fine, otherwise why not. */
export function nameProblem(book, sheetId, name) {
  if (!name) return 'A sheet needs a name.';
  if (name.length > 40) return 'Sheet names can be at most 40 characters.';
  if (/[!:\[\]*?/\\]/.test(name)) return 'Sheet names cannot contain ! : [ ] * ? / or \\.';
  if (book.sheets.some((s) => s.id !== sheetId && sameName(s.name, name))) return `There is already a sheet called ${name}.`;
  return null;
}
function retarget(book, change) {
  return { ...book, sheets: book.sheets.map((sheet) => {
    const cells = {};
    for (const [name, cell] of Object.entries(sheet.cells)) {
      const v = mapRefs(cell.v, change);
      cells[name] = v === cell.v ? cell : { ...cell, v };
    }
    return { ...sheet, cells };
  }) };
}
export function renameSheet(book, sheetId, name) {
  const old = sheetById(book, sheetId).name;
  const next = retarget(book, (t) => (t.sheet !== null && sameName(t.sheet, old) ? refText({ ...t, sheet: name }) : null));
  return withSheet(next, sheetId, (s) => ({ ...s, name }));
}
export function deleteSheet(book, sheetId) {
  const gone = sheetById(book, sheetId);
  const i = book.sheets.indexOf(gone);
  const rest = { ...book, sheets: book.sheets.filter((s) => s !== gone) };
  const next = retarget(rest, (t) => (t.sheet !== null && sameName(t.sheet, gone.name) ? '#REF!' : null));
  return { ...next, active: next.sheets[Math.max(0, i - 1)].id };
}
export function duplicateSheet(book, sheetId) {
  const from = sheetById(book, sheetId);
  let name = `${from.name} copy`;
  for (let i = 2; book.sheets.some((s) => sameName(s.name, name)); i++) name = `${from.name} copy ${i}`;
  const copy = { ...from, id: uid(), name, cells: { ...from.cells }, cols: { ...from.cols }, charts: from.charts.map((c) => ({ ...c, id: uid() })) };
  const sheets = [...book.sheets];
  sheets.splice(sheets.indexOf(from) + 1, 0, copy);
  return { ...book, sheets, active: copy.id };
}

// ---------------------------------------------------------------- display

const SYMBOL = { currency: '$', eur: '€', gbp: '£' };
export const FORMATS = [
  ['', 'Automatic'], ['number', 'Number 1,234.50'], ['integer', 'Whole 1,235'], ['currency', 'Dollar $'], ['eur', 'Euro €'],
  ['gbp', 'Pound £'], ['percent', 'Percent %'], ['date', 'Date'], ['text', 'Plain text'],
];
const grouped = (n, min, max = min) => n.toLocaleString('en-US', { minimumFractionDigits: min, maximumFractionDigits: max });

/** → { text, kind: 'number' | 'text' | 'bool' | 'error' | 'empty' } */
export function display(value, style, raw) {
  const fmt = style?.fmt || '';
  if (value === null) return { text: '', kind: 'empty' };
  if (value instanceof Err) return { text: value.code, kind: 'error' };
  const isFormula = raw?.[0] === '=' && raw.length > 1;
  if (fmt === 'text') return { text: isFormula ? textOf(value) : raw.replace(/^'/, ''), kind: 'text' };
  if (typeof value === 'boolean') return { text: textOf(value), kind: 'bool' };
  if (typeof value === 'string') return { text: value, kind: 'text' };
  const n = value instanceof DateVal ? value.n : value;
  const dec = style?.dec;
  let text;
  if (fmt === 'date') text = serialToIso(n);
  else if (fmt === 'number') text = grouped(n, dec ?? 2);
  else if (fmt === 'integer') text = grouped(n, dec ?? 0);
  else if (SYMBOL[fmt]) text = (n < 0 && +Math.abs(n).toFixed(dec ?? 2) ? '-' : '') + SYMBOL[fmt] + grouped(Math.abs(n), dec ?? 2);
  else if (fmt === 'percent') text = grouped(n * 100, dec ?? 0, dec ?? 2) + '%';
  else if (value instanceof DateVal) text = serialToIso(n);
  // Automatic: a typed value looks the way it was typed ($1,200 stays $1,200).
  else text = isFormula ? general(n) : raw.trim();
  return { text, kind: 'number' };
}

/** One more or one less decimal place than the cell shows now. */
export function decimalsFor(value, style, raw, step) {
  const shown = display(value, style, raw).text;
  const now = style?.dec ?? (/\.(\d+)/.exec(shown)?.[1].length || 0);
  const dec = Math.max(0, Math.min(10, now + step));
  const parsed = parseNumber(raw || '');
  const fmt = style?.fmt || (parsed?.symbol === '$' ? 'currency' : parsed?.percent || /%$/.test(shown) ? 'percent' : 'number');
  return { dec, fmt };
}

/** Like other spreadsheets, a total of money (or of percentages) starts out shown the same way. */
export function inheritedFormat(book, sheetId, raw) {
  const tk = tokenize(raw.slice(1));
  let ref = null;
  for (let i = 0; i < tk.length; i++) {
    const t = tk[i];
    if (t.t === 'name' && !/^(SUM|AVERAGE|MIN|MAX|MEDIAN|ROUND)$/i.test(t.v)) return null;
    // Scaling by a plain number keeps the unit; anything else (a ratio, a comparison, text) does not.
    const scaled = (t.v === '*' && (tk[i - 1]?.t === 'num' || tk[i + 1]?.t === 'num')) || (t.v === '/' && tk[i + 1]?.t === 'num');
    if (t.t === 'op' && t.v !== '+' && t.v !== '-' && !scaled) return null;
    if (t.t === 'ref' && !ref) ref = t;
  }
  if (!ref) return null;
  const sheet = ref.sheet === null ? sheetById(book, sheetId) : book.sheets.find((s) => sameName(s.name, ref.sheet));
  const cell = sheet?.cells[cellName(ref.a.r, ref.a.c)];
  if (!cell) return null;
  // 25% of 200 is an amount, not a percentage.
  const share = tk.some((t) => t.v === '*' || t.v === '/') ? null : 'percent';
  if (SYMBOL[cell.s?.fmt]) return cell.s.fmt;
  if (cell.s?.fmt === 'percent') return share;
  const typed = cell.v[0] !== '=' && parseNumber(cell.v);
  if (!typed) return null;
  return Object.keys(SYMBOL).find((k) => SYMBOL[k] === typed.symbol) || (typed.percent ? share : null);
}

// ---------------------------------------------------------------- copy, paste, move

/** A snapshot of a rectangle for the clipboard. `text` is what other programs receive. */
export function copyBlock(book, sheetId, area, cut = false) {
  const sheet = sheetById(book, sheetId);
  const calc = new Calc(book);
  const cells = [];
  const lines = [];
  for (let r = area.r1; r <= area.r2; r++) {
    const row = [];
    const line = [];
    for (let c = area.c1; c <= area.c2; c++) {
      const cell = sheet.cells[cellName(r, c)];
      row.push(cell || null);
      const text = display(calc.value(sheet, r, c), cell?.s, cell?.v).text;
      line.push(/[\t\n"]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text);
    }
    cells.push(row);
    lines.push(line.join('\t'));
  }
  return { sheetId, area, cells, cut, text: lines.join('\n') };
}

/** Pastes a copied block; a bigger selection that is a multiple of the block is filled with repeats. */
export function pasteBlock(book, clip, sheetId, sel) {
  const h = clip.cells.length;
  const w = clip.cells[0].length;
  const selH = sel.r2 - sel.r1 + 1;
  const selW = sel.c2 - sel.c1 + 1;
  if (clip.cut) return moveBlock(book, clip, sheetId, sel.r1, sel.c1);
  const outH = selH % h === 0 ? selH : h;
  const outW = selW % w === 0 ? selW : w;
  const sheet = sheetById(book, sheetId);
  const cells = { ...sheet.cells };
  for (let i = 0; i < outH; i++) {
    for (let j = 0; j < outW; j++) {
      const r = sel.r1 + i;
      const c = sel.c1 + j;
      if (r >= MAX_ROWS || c >= MAX_COLS) continue;
      const src = clip.cells[i % h][j % w];
      put(cells, cellName(r, c), src && { ...src, v: shiftFormula(src.v, r - (clip.area.r1 + (i % h)), c - (clip.area.c1 + (j % w))) });
    }
  }
  return withSheet(book, sheetId, (s) => grown({ ...s, cells }, sel.r1 + outH - 1, sel.c1 + outW - 1));
}

/** Cut and paste moves cells; formulas that pointed at them follow them. */
export function moveBlock(book, clip, sheetId, r, c) {
  const from = sheetById(book, clip.sheetId);
  const to = sheetById(book, sheetId);
  const { area } = clip;
  const dr = r - area.r1;
  const dc = c - area.c1;
  if (!dr && !dc && from.id === to.id) return book;
  const inArea = (at) => at.r >= area.r1 && at.r <= area.r2 && at.c >= area.c1 && at.c <= area.c2;
  const byName = new Map(book.sheets.map((s) => [s.name.toLowerCase(), s]));
  const rewrite = (raw, home, newHome) => mapRefs(raw, (t) => {
    const ref = t.sheet === null ? home : byName.get(t.sheet.toLowerCase());
    if (!ref) return null;
    const end = t.b || t.a;
    const moved = !t.cols && ref.id === from.id && inArea(t.a) && inArea(end);
    if (!moved && (t.sheet !== null || home.id === newHome.id)) return null;
    const dest = moved ? to : ref;
    const shift = (p) => (moved ? { ...p, r: p.r + dr, c: p.c + dc } : p);
    return refText({ ...t, sheet: t.sheet !== null || dest.id !== newHome.id ? dest.name : null, a: shift(t.a), b: t.b && shift(t.b) });
  });

  // Take the block out, rewrite every formula, then set the block down.
  const taken = [];
  const sheets = book.sheets.map((sheet) => {
    const cells = {};
    for (const [name, cell] of Object.entries(sheet.cells)) {
      if (sheet.id === from.id && inArea(parseName(name))) continue;
      const v = rewrite(cell.v, sheet, sheet);
      cells[name] = v === cell.v ? cell : { ...cell, v };
    }
    return { ...sheet, cells };
  });
  clip.cells.forEach((row, i) => row.forEach((cell, j) => taken.push([r + i, c + j, cell && { ...cell, v: rewrite(cell.v, from, to) }])));
  return withSheet({ ...book, sheets }, to.id, (s) => {
    const cells = { ...s.cells };
    for (const [row, col, cell] of taken) if (row < MAX_ROWS && col < MAX_COLS) put(cells, cellName(row, col), cell);
    return grown({ ...s, cells }, r + clip.cells.length - 1, c + clip.cells[0].length - 1);
  });
}

// ---------------------------------------------------------------- fill

const CYCLES = [
  ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
  ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
  ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'],
  ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
];
const matchCase = (word, like) => (like === like.toUpperCase() && like.length > 1 ? word.toUpperCase() : like[0] === like[0].toLowerCase() ? word.toLowerCase() : word);
const clean = (n) => parseFloat(n.toPrecision(12));

/** Works out how a line of source cells continues: returns fn(position) → raw text, or null to repeat them. */
export function series(raws) {
  if (raws.some((v) => !v || v[0] === '=')) return null;
  const n = raws.length;
  const steady = (nums) => {
    const step = nums.length > 1 ? nums[1] - nums[0] : 1;
    return nums.every((v, i) => !i || Math.abs(v - nums[i - 1] - step) < 1e-9) ? step : null;
  };
  const dates = raws.map(literal);
  if (dates.every((d) => d instanceof DateVal)) {
    const nums = dates.map((d) => d.n);
    const step = steady(nums);
    return step === null ? null : (i) => serialToIso(nums[0] + step * i);
  }
  const parsed = raws.map(parseNumber);
  if (parsed.every(Boolean)) {
    if (n < 2) return null; // a single number is copied, like other spreadsheets
    const nums = parsed.map((p) => (p.percent ? p.n * 100 : p.n));
    const step = steady(nums);
    if (step === null) return null;
    const { symbol, percent } = parsed[0];
    return (i) => { const v = clean(nums[0] + step * i); return (v < 0 && symbol ? '-' : '') + symbol + (symbol ? Math.abs(v) : v) + (percent ? '%' : ''); };
  }
  for (const list of CYCLES) {
    const at = raws.map((v) => list.findIndex((w) => w.toLowerCase() === v.trim().toLowerCase()));
    if (at.some((i) => i < 0)) continue;
    const step = n > 1 ? (at[1] - at[0] + list.length) % list.length : 1;
    if (!at.every((v, i) => !i || (v - at[i - 1] + list.length) % list.length === step)) return null;
    return (i) => matchCase(list[((at[0] + step * i) % list.length + list.length) % list.length], raws[0].trim());
  }
  const tails = raws.map((v) => /^(.*?)(\d+)$/.exec(v));
  if (tails.every(Boolean) && tails.every((m) => m[1] === tails[0][1])) {
    const nums = tails.map((m) => +m[2]);
    const step = steady(nums);
    return step === null ? null : (i) => tails[0][1] + Math.abs(nums[0] + step * i);
  }
  return null;
}

/** Extends `src` over `dest`, where dest contains src and grows in one direction. */
export function fillRange(book, sheetId, src, dest) {
  const sheet = sheetById(book, sheetId);
  const vertical = dest.r1 < src.r1 || dest.r2 > src.r2;
  const cells = { ...sheet.cells };
  const [lineFrom, lineTo] = vertical ? [src.c1, src.c2] : [src.r1, src.r2];
  const [s1, s2] = vertical ? [src.r1, src.r2] : [src.c1, src.c2];
  const [d1, d2] = vertical ? [dest.r1, dest.r2] : [dest.c1, dest.c2];
  const n = s2 - s1 + 1;
  for (let line = lineFrom; line <= lineTo; line++) {
    const key = (i) => (vertical ? cellName(i, line) : cellName(line, i));
    const from = Array.from({ length: n }, (_, i) => sheet.cells[key(s1 + i)] || null);
    const next = series(from.map((x) => x?.v));
    for (let i = d1; i <= d2; i++) {
      if (i >= s1 && i <= s2) continue;
      const pos = i - s1;
      const k = ((pos % n) + n) % n;
      const cell = from[k];
      let v = cell?.v || '';
      if (next) v = next(pos);
      else if (cell) v = vertical ? shiftFormula(v, i - (s1 + k), 0) : shiftFormula(v, 0, i - (s1 + k));
      put(cells, key(i), cell ? { ...cell, v } : null);
    }
  }
  return withSheet(book, sheetId, (s) => grown({ ...s, cells }, dest.r2, dest.c2));
}

// ---------------------------------------------------------------- sort

/** Is the first row of a block a heading? */
export function hasHeader(book, sheetId, area) {
  if (area.r2 <= area.r1) return false;
  const sheet = sheetById(book, sheetId);
  const calc = new Calc(book);
  let texts = 0;
  let bold = true;
  for (let c = area.c1; c <= area.c2; c++) {
    const first = calc.value(sheet, area.r1, c);
    if (first === null) continue;
    if (typeof first !== 'string') return false;
    texts++;
    if (!sheet.cells[cellName(area.r1, c)]?.s?.b) bold = false;
  }
  if (!texts) return false;
  if (bold) return true;
  for (let c = area.c1; c <= area.c2; c++) {
    const second = calc.value(sheet, area.r1 + 1, c);
    if (typeof calc.value(sheet, area.r1, c) === 'string' && second !== null && typeof second !== 'string') return true;
  }
  return false;
}

/** Drops totals from the bottom of a table, so sorting never mixes them in with the rows they add up. */
export function withoutTotals(sheet, area) {
  const out = { ...area };
  const isTotal = (r) => {
    for (let c = area.c1; c <= area.c2; c++) {
      const raw = sheet.cells[cellName(r, c)]?.v || '';
      if (raw[0] !== '=') continue;
      for (const t of tokenize(raw.slice(1))) {
        if (t.t === 'ref' && t.sheet === null && t.b && t.a.r >= area.r1 && t.b.r < r && t.a.c === c && t.b.c === c) return true;
      }
    }
    return false;
  };
  while (out.r2 > out.r1 + 1 && isTotal(out.r2)) out.r2--;
  return out;
}

/** The block of filled cells around a position, as Ctrl+A or "sort this table" understands it. */
export function blockAround(sheet, r, c) {
  const full = (a, b) => a >= 0 && b >= 0 && !!sheet.cells[cellName(a, b)]?.v;
  const area = { r1: r, c1: c, r2: r, c2: c };
  for (let changed = true; changed;) {
    changed = false;
    for (const [side, line, step] of [['r1', 'r', -1], ['r2', 'r', 1], ['c1', 'c', -1], ['c2', 'c', 1]]) {
      const next = area[side] + step;
      if (next < 0) continue;
      let any = false;
      const [from, to] = line === 'r' ? [Math.max(0, area.c1 - 1), area.c2 + 1] : [Math.max(0, area.r1 - 1), area.r2 + 1];
      for (let i = from; i <= to && !any; i++) any = line === 'r' ? full(next, i) : full(i, next);
      if (any) { area[side] = next; changed = true; }
    }
  }
  return area;
}

/** Sorts the rows of an area by one column. Empty cells stay at the bottom either way. */
export function sortRange(book, sheetId, area, col, desc) {
  const sheet = sheetById(book, sheetId);
  const calc = new Calc(book);
  const rows = [];
  for (let r = area.r1; r <= area.r2; r++) {
    const cells = [];
    for (let c = area.c1; c <= area.c2; c++) cells.push(sheet.cells[cellName(r, c)] || null);
    rows.push({ r, key: calc.value(sheet, r, col), cells });
  }
  const rank = (v) => (typeof v === 'number' || v instanceof DateVal ? 0 : typeof v === 'string' ? 1 : typeof v === 'boolean' ? 2 : 3);
  const num = (v) => (v instanceof DateVal ? v.n : v);
  rows.sort((a, b) => {
    const x = a.key;
    const y = b.key;
    const blankX = x === null || x === '';
    const blankY = y === null || y === '';
    if (blankX || blankY) return blankX - blankY;
    let d = rank(x) - rank(y);
    if (!d && rank(x) === 0) d = num(x) - num(y);
    if (!d && rank(x) === 1) d = x.localeCompare(y, undefined, { numeric: true, sensitivity: 'base' });
    if (!d && rank(x) === 2) d = x - y;
    return desc ? -d : d;
  });
  const cells = { ...sheet.cells };
  rows.forEach((row, i) => {
    row.cells.forEach((cell, j) => put(cells, cellName(area.r1 + i, area.c1 + j), cell && { ...cell, v: shiftFormula(cell.v, area.r1 + i - row.r, 0) }));
  });
  return withSheet(book, sheetId, (s) => ({ ...s, cells }));
}

// ---------------------------------------------------------------- CSV and TSV

export function detectSeparator(text) {
  const first = text.slice(0, 2000).split('\n')[0] || '';
  const count = (ch) => first.split(ch).length - 1;
  return ['\t', ';', ','].reduce((best, ch) => (count(ch) > count(best) ? ch : best), ',');
}

export function parseDelimited(text, sep = ',') {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  const src = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch !== '"') field += ch;
      else if (src[i + 1] === '"') { field += '"'; i++; } else quoted = false;
    } else if (ch === '"' && field === '') quoted = true;
    else if (ch === sep) { row.push(field); field = ''; } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else field += ch;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  return rows;
}

export const toDelimited = (rows, sep = ',') => rows.map((row) => row.map((v) => (new RegExp(`["\n\r${sep}]`).test(v) || /^\s|\s$/.test(v) ? `"${v.replace(/"/g, '""')}"` : v)).join(sep)).join('\r\n') + (rows.length ? '\r\n' : '');

/** Would reading these rows lose some of them? */
export const tooBig = (rows) => rows.length > MAX_ROWS || rows.some((row) => row.length > MAX_COLS);

/** Writes rows of text into a sheet starting at (r, c). */
export function writeRows(book, sheetId, rows, r = 0, c = 0) {
  const edits = [];
  rows.forEach((row, i) => row.forEach((v, j) => edits.push({ r: r + i, c: c + j, v })));
  return setCells(book, sheetId, edits);
}

/** A sheet as CSV rows. values: computed results (export); otherwise the raw text including formulas (editing a .csv). */
export function sheetRows(book, sheetId, values) {
  const sheet = sheetById(book, sheetId);
  const end = extent(sheet);
  const calc = new Calc(book);
  const rows = [];
  for (let r = 0; r <= end.r; r++) {
    const row = [];
    for (let c = 0; c <= end.c; c++) {
      const cell = sheet.cells[cellName(r, c)];
      if (!values) row.push(cell?.v || '');
      else {
        const v = calc.value(sheet, r, c);
        const raw = cell?.v || '';
        row.push(raw[0] !== '=' ? raw.replace(/^'/, '') : textOf(v));
      }
    }
    rows.push(row);
  }
  return rows;
}

/** Sum, average and count for the status bar. */
export function stats(calc, sheet, area) {
  let count = 0;
  let nums = 0;
  let sum = 0;
  for (const cell of calc.occupied({ sheet, ...area })) {
    const v = calc.value(sheet, cell.r, cell.c);
    if (v === null || v === '') continue;
    count++;
    if (typeof v === 'number') { nums++; sum += v; }
  }
  return { count, nums, sum, avg: nums ? sum / nums : null };
}

export const columnLabel = colName;
