// Sheets formula engine: tokenizer, parser, evaluator and reference rewriting. No eval, no Function.
export const MAX_ROWS = 50000;
export const MAX_COLS = 702; // A..ZZ

export function colName(c) {
  let s = '';
  for (let n = c + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}
export function colIndex(letters) {
  let n = 0;
  for (const ch of letters.toUpperCase()) n = n * 26 + ch.charCodeAt(0) - 64;
  return n - 1;
}
export const cellName = (r, c) => colName(c) + (r + 1);

export function parseName(name) {
  const m = /^\$?([A-Za-z]{1,3})\$?([0-9]{1,6})$/.exec(String(name).trim());
  if (!m) return null;
  const r = +m[2] - 1;
  const c = colIndex(m[1]);
  return r >= 0 && r < MAX_ROWS && c >= 0 && c < MAX_COLS ? { r, c } : null;
}

export class Err { constructor(code) { this.code = code; } }
export class DateVal { constructor(n) { this.n = n; } }
const fail = (code) => { throw new Err(code); };

// ---------------------------------------------------------------- literals

const EPOCH = Date.UTC(1899, 11, 30);
export const dateSerial = (y, m, d) => Math.round((Date.UTC(y, m - 1, d) - EPOCH) / 86400000);
export const serialToIso = (n) => {
  const d = new Date(EPOCH + Math.floor(n) * 86400000);
  return isNaN(d) ? '#NUM!' : d.toISOString().slice(0, 10);
};

const NUMBER = /^([+-])?\s*([$€£])?\s*([+-])?\s*((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d*)?|\.\d+)([eE][+-]?\d+)?\s*(%)?$/;
/** "$1,200.50", "-45%", "3e5" → { n, symbol, percent, grouped }; anything else → null. */
export function parseNumber(text) {
  const m = NUMBER.exec(String(text).trim());
  if (!m || (m[1] && m[3])) return null;
  let n = Number(m[4].replace(/,/g, '') + (m[5] || ''));
  if (!Number.isFinite(n)) return null;
  if (m[1] === '-' || m[3] === '-') n = -n;
  if (m[6]) n /= 100;
  return { n, symbol: m[2] || '', percent: !!m[6], grouped: m[4].includes(',') };
}

/** What a typed (non-formula) cell means: number, boolean, date or text. */
export function literal(raw) {
  if (raw === undefined || raw === null || raw === '') return null;
  if (raw[0] === "'") return raw.slice(1);
  const t = raw.trim();
  if (/^(true|false)$/i.test(t)) return t.toLowerCase() === 'true';
  const num = parseNumber(t);
  if (num) return num.n;
  const d = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(t);
  if (d && +d[2] >= 1 && +d[2] <= 12 && +d[3] >= 1 && +d[3] <= new Date(+d[1], +d[2], 0).getDate()) return new DateVal(dateSerial(+d[1], +d[2], +d[3]));
  return raw;
}

export function general(n) {
  if (!Number.isFinite(n)) return '#NUM!';
  const a = Math.abs(n);
  if (a >= 1e15 || (a > 0 && a < 1e-9)) return n.toExponential(5).replace(/\.?0+e/, 'e');
  return String(parseFloat(n.toPrecision(12)));
}

export const textOf = (v) => (v === null || v === undefined ? '' : v instanceof Err ? v.code
  : v instanceof DateVal ? serialToIso(v.n) : typeof v === 'number' ? general(v) : typeof v === 'boolean' ? (v ? 'TRUE' : 'FALSE') : String(v));

// ---------------------------------------------------------------- tokens

const SHEET = "(?:'(?:[^']|'')+'|[A-Za-z_][A-Za-z0-9_.]*)!";
const CELL = '\\$?[A-Za-z]{1,3}\\$?[0-9]+';
const REF = new RegExp(`^(${SHEET})?(?:(${CELL})(?::(${CELL}))?|(\\$?[A-Za-z]{1,3}):(\\$?[A-Za-z]{1,3}))(?![A-Za-z0-9_(!$])`);

function readPoint(text) {
  const m = /^(\$?)([A-Za-z]+)(\$?)([0-9]+)$/.exec(text);
  const p = { c: colIndex(m[2]), r: +m[4] - 1, ac: !!m[1], ar: !!m[3] };
  return p.r >= 0 && p.r < MAX_ROWS && p.c >= 0 && p.c < MAX_COLS ? p : null;
}
/** Puts a range's corners in top-left / bottom-right order, keeping each $ with its own coordinate. */
function order(a, b) {
  for (const [k, abs] of [['r', 'ar'], ['c', 'ac']]) {
    if (a[k] > b[k]) { [a[k], b[k]] = [b[k], a[k]]; [a[abs], b[abs]] = [b[abs], a[abs]]; }
  }
}
function readRef(m) {
  let sheet = m[1] ? m[1].slice(0, -1) : null;
  if (sheet && sheet[0] === "'") sheet = sheet.slice(1, -1).replace(/''/g, "'");
  if (m[2]) {
    const a = readPoint(m[2]);
    const b = m[3] ? readPoint(m[3]) : null;
    if (!a || (m[3] && !b)) return null;
    if (b) order(a, b);
    return { sheet, a, b, cols: false };
  }
  const col = (s) => ({ c: colIndex(s.replace('$', '')), r: 0, ac: s[0] === '$', ar: false });
  const a = col(m[4]);
  const b = col(m[5]);
  if (a.c >= MAX_COLS || b.c >= MAX_COLS) return null;
  order(a, b);
  return { sheet, a, b, cols: true };
}

export function tokenize(src) {
  const out = [];
  let i = 0;
  while (i < src.length) {
    const rest = src.slice(i);
    let m;
    let tok = null;
    if ((m = /^\s+/.exec(rest))) { i += m[0].length; continue; }
    if ((m = /^"(?:[^"]|"")*"?/.exec(rest))) tok = { t: 'str', v: m[0].replace(/^"|"$/g, '').replace(/""/g, '"') };
    else if ((m = REF.exec(rest))) { const ref = readRef(m); tok = ref ? { t: 'ref', ...ref } : { t: 'name', v: m[0] }; }
    else if ((m = /^#(REF!|DIV\/0!|NAME\?|VALUE!|N\/A|NUM!|CIRC!|ERROR!)/i.exec(rest))) tok = { t: 'err', v: m[0].toUpperCase() };
    else if ((m = /^(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?/.exec(rest))) tok = { t: 'num', v: Number(m[0]) };
    else if ((m = /^[A-Za-z_][A-Za-z0-9_.]*/.exec(rest))) tok = { t: 'name', v: m[0] };
    else if ((m = /^(<>|<=|>=|[-+*/^&=<>%])/.exec(rest))) tok = { t: 'op', v: m[0] };
    else if ((m = /^[(),;]/.exec(rest))) tok = { t: m[0] === ';' ? ',' : m[0] };
    else { m = [rest[0]]; tok = { t: 'bad' }; }
    tok.start = i;
    i += m[0].length;
    tok.end = i;
    out.push(tok);
  }
  return out;
}

// ---------------------------------------------------------------- parser

export function parse(src) {
  const tk = tokenize(src);
  let p = 0;
  let depth = 0;
  const bad = () => { throw new SyntaxError('Bad formula'); };
  const op = (...list) => tk[p]?.t === 'op' && list.includes(tk[p].v);
  const level = (next, ops) => () => {
    let a = next();
    while (op(...ops)) { const o = tk[p++].v; a = { k: 'bin', op: o, a, b: next() }; }
    return a;
  };
  const close = () => { if (tk[p]) { if (tk[p].t !== ')') bad(); p++; } }; // a missing last ")" is forgiven
  const primary = () => {
    const t = tk[p++];
    if (!t) return bad();
    if (t.t === 'num' || t.t === 'str') return { k: 'lit', v: t.v };
    if (t.t === 'ref') return { k: 'ref', ref: t };
    if (t.t === 'err') return { k: 'err', v: t.v };
    if (t.t === '(') { const e = expr(); close(); return e; }
    if (t.t !== 'name') return bad();
    const name = t.v.toUpperCase();
    if (tk[p]?.t === '(') {
      p++;
      const args = [];
      if (tk[p] && tk[p].t !== ')') {
        for (;;) {
          args.push(!tk[p] || tk[p].t === ',' || tk[p].t === ')' ? { k: 'lit', v: null } : expr());
          if (tk[p]?.t !== ',') break;
          p++;
        }
      }
      close();
      return { k: 'call', name, args };
    }
    if (name === 'TRUE' || name === 'FALSE') return { k: 'lit', v: name === 'TRUE' };
    return { k: 'err', v: '#NAME?' };
  };
  const postfix = () => { let a = primary(); while (op('%')) { p++; a = { k: 'pct', a }; } return a; };
  const unary = () => {
    if (++depth > 200) bad();
    const out = op('-', '+') ? { k: 'un', op: tk[p++].v, a: unary() } : postfix();
    depth--;
    return out;
  };
  const power = level(unary, ['^']);
  const product = level(power, ['*', '/']);
  const sum = level(product, ['+', '-']);
  const join = level(sum, ['&']);
  const expr = level(join, ['=', '<>', '<', '>', '<=', '>=']);
  const ast = expr();
  if (p < tk.length) bad();
  return ast;
}

// ---------------------------------------------------------------- reference rewriting

const quoteSheet = (name) => (/^[A-Za-z_][A-Za-z0-9_.]*$/.test(name) && !/^[A-Za-z]{1,3}\d+$/.test(name) ? name : `'${name.replace(/'/g, "''")}'`);

export function refText({ sheet, a, b, cols }) {
  const pre = sheet === null || sheet === undefined ? '' : quoteSheet(sheet) + '!';
  const col = (p) => (p.ac ? '$' : '') + colName(p.c);
  if (cols) return `${pre}${col(a)}:${col(b)}`;
  const one = (p) => col(p) + (p.ar ? '$' : '') + (p.r + 1);
  return pre + one(a) + (b ? ':' + one(b) : '');
}

/** Rebuilds a formula, letting fn(refToken) replace any reference (return null to keep it). */
export function mapRefs(raw, fn) {
  if (typeof raw !== 'string' || raw[0] !== '=') return raw;
  const src = raw.slice(1);
  let out = '';
  let last = 0;
  for (const t of tokenize(src)) {
    if (t.t !== 'ref') continue;
    const rep = fn(t);
    if (rep === null || rep === undefined) continue;
    out += src.slice(last, t.start) + rep;
    last = t.end;
  }
  return '=' + out + src.slice(last);
}

/** Moves the relative parts of every reference, as copy, fill and sort do. */
export function shiftFormula(raw, dr, dc) {
  if (!dr && !dc) return raw;
  return mapRefs(raw, (t) => {
    const move = (p) => {
      const r = p.ar || t.cols ? p.r : p.r + dr;
      const c = p.ac ? p.c : p.c + dc;
      return r < 0 || c < 0 || r >= MAX_ROWS || c >= MAX_COLS ? null : { ...p, r, c };
    };
    const a = move(t.a);
    const b = t.b && move(t.b);
    return !a || (t.b && !b) ? '#REF!' : refText({ ...t, a, b });
  });
}

/** New [lo, hi] of a span after inserting (n > 0) or deleting (n < 0) lines at `at`; null if it is gone. */
export function adjustSpan(lo, hi, at, n) {
  if (n > 0) return [lo >= at ? lo + n : lo, hi >= at ? hi + n : hi];
  const end = at - n;
  if (lo >= at && hi < end) return null;
  return [lo >= end ? lo + n : Math.min(lo, at), hi >= end ? hi + n : hi >= at ? at - 1 : hi];
}

/** Keeps references pointing at the same data after rows (axis 'r') or columns ('c') are inserted or deleted. */
export function adjustFormula(raw, axis, at, n, isTarget) {
  return mapRefs(raw, (t) => {
    if (!isTarget(t.sheet) || (t.cols && axis === 'r')) return null;
    const span = adjustSpan(t.a[axis], (t.b || t.a)[axis], at, n);
    if (!span) return '#REF!';
    return refText({ ...t, a: { ...t.a, [axis]: span[0] }, b: t.b && { ...t.b, [axis]: span[1] } });
  });
}

/** Tidies what was typed: =sum(a1:b2) is stored as =SUM(A1:B2). */
export function tidyFormula(raw) {
  if (raw[0] !== '=') return raw;
  const src = raw.slice(1);
  let out = '';
  let last = 0;
  const tk = tokenize(src);
  tk.forEach((t, i) => {
    let rep = null;
    if (t.t === 'ref') rep = refText(t);
    else if (t.t === 'name' && (tk[i + 1]?.t === '(' || /^(true|false)$/i.test(t.v))) rep = t.v.toUpperCase();
    if (rep === null) return;
    out += src.slice(last, t.start) + rep;
    last = t.end;
  });
  out += src.slice(last);
  let open = 0;
  for (const t of tk) open += t.t === '(' ? 1 : t.t === ')' ? -1 : 0;
  return '=' + out + (open > 0 && open < 20 ? ')'.repeat(open) : '');
}

// ---------------------------------------------------------------- evaluation

class Range { constructor(sheet, r1, c1, r2, c2) { Object.assign(this, { sheet, r1, c1, r2, c2 }); } }

function toNum(v) {
  if (v === null || v === undefined) return 0;
  if (typeof v === 'number') return v;
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (v instanceof DateVal) return v.n;
  if (v instanceof Err) throw v;
  const x = literal(v);
  return typeof x === 'number' ? x : x instanceof DateVal ? x.n : fail('#VALUE!');
}
const truthy = (v) => (typeof v === 'string' ? (/^true$/i.test(v) ? true : /^false$/i.test(v) ? false : fail('#VALUE!')) : toNum(v) !== 0);
const finite = (n) => (Number.isFinite(n) ? n : fail('#NUM!'));
const isNum = (v) => typeof v === 'number' || v instanceof DateVal;

function compare(a, b) {
  if (a === null) a = typeof b === 'string' ? '' : typeof b === 'boolean' ? false : 0;
  if (b === null) b = typeof a === 'string' ? '' : typeof a === 'boolean' ? false : 0;
  const rank = (v) => (isNum(v) ? 0 : typeof v === 'string' ? 1 : 2);
  if (rank(a) !== rank(b)) return rank(a) - rank(b);
  if (typeof a === 'string') return a.toLowerCase().localeCompare(b.toLowerCase());
  return Math.sign(toNum(a) - toNum(b));
}
const test = (d, op) => (op === '=' ? d === 0 : op === '<>' ? d !== 0 : op === '<' ? d < 0 : op === '>' ? d > 0 : op === '<=' ? d <= 0 : d >= 0);

/** The test behind SUMIF and COUNTIF: 5, ">=10", "<>done", "app*". */
function criterion(crit) {
  if (isNum(crit) || typeof crit === 'boolean') return (v) => (isNum(v) ? toNum(v) === toNum(crit) : v === crit);
  const m = /^(<>|<=|>=|=|<|>)?([\s\S]*)$/.exec(textOf(crit));
  const op = m[1] || '=';
  const rhs = m[2];
  const want = literal(rhs);
  if (isNum(want)) return (v) => (isNum(v) ? test(Math.sign(toNum(v) - toNum(want)), op) : op === '<>');
  const re = new RegExp('^' + rhs.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.') + '$', 'i');
  if (op === '=') return (v) => re.test(textOf(v));
  if (op === '<>') return (v) => !re.test(textOf(v));
  return (v) => typeof v === 'string' && test(v.toLowerCase().localeCompare(rhs.toLowerCase()), op);
}

const rounder = (how) => (x, d) => { const f = 10 ** Math.trunc(d); return finite((Math.sign(x) * how(Math.abs(x) * f)) / f); };
const round = rounder((v) => Math.round(v * (1 + 1e-12)));
const roundUp = rounder((v) => Math.ceil(v - 1e-9));
const roundDown = rounder((v) => Math.floor(v + 1e-9));

/** Functions get (args as syntax nodes, engine helpers) so IF and IFERROR only work out what they need. */
const FUNCTIONS = {
  SUM: (a, x) => x.nums(a).reduce((s, n) => s + n, 0),
  PRODUCT: (a, x) => x.nums(a).reduce((s, n) => s * n, 1),
  AVERAGE: (a, x) => { const n = x.nums(a); return n.length ? n.reduce((s, v) => s + v, 0) / n.length : fail('#DIV/0!'); },
  MIN: (a, x) => x.extreme(a, Math.min),
  MAX: (a, x) => x.extreme(a, Math.max),
  MEDIAN: (a, x) => {
    const n = x.nums(a).sort((p, q) => p - q);
    if (!n.length) fail('#NUM!');
    const mid = n.length >> 1;
    return n.length % 2 ? n[mid] : (n[mid - 1] + n[mid]) / 2;
  },
  COUNT: (a, x) => x.items(a).filter((i) => isNum(i.v) || (!i.range && typeof i.v === 'string' && isNum(literal(i.v)))).length,
  COUNTA: (a, x) => x.items(a).filter((i) => i.v !== null && i.v !== '').length,
  COUNTBLANK: (a, x) => {
    const r = x.range(a[0]);
    return (r.r2 - r.r1 + 1) * (r.c2 - r.c1 + 1) - x.cells(r).filter((i) => i.v !== null && i.v !== '').length;
  },
  IF: (a, x) => (truthy(x.scalar(a[0])) ? (a[1] ? x.scalar(a[1]) ?? 0 : true) : a[2] ? x.scalar(a[2]) ?? 0 : false),
  IFERROR: (a, x) => { try { return x.scalar(a[0]); } catch (e) { if (e instanceof Err && a[1]) return x.scalar(a[1]); throw e; } },
  AND: (a, x) => { const l = x.logicals(a); return l.every(Boolean); },
  OR: (a, x) => { const l = x.logicals(a); return l.some(Boolean); },
  NOT: (a, x) => !truthy(x.scalar(a[0])),
  ROUND: (a, x) => round(x.num(a[0]), x.num(a[1])),
  ROUNDUP: (a, x) => roundUp(x.num(a[0]), x.num(a[1])),
  ROUNDDOWN: (a, x) => roundDown(x.num(a[0]), x.num(a[1])),
  INT: (a, x) => Math.floor(x.num(a[0])),
  ABS: (a, x) => Math.abs(x.num(a[0])),
  SQRT: (a, x) => { const n = x.num(a[0]); return n < 0 ? fail('#NUM!') : Math.sqrt(n); },
  POWER: (a, x) => finite(x.num(a[0]) ** x.num(a[1])),
  MOD: (a, x) => { const n = x.num(a[0]); const d = x.num(a[1]); return d === 0 ? fail('#DIV/0!') : n - d * Math.floor(n / d); },
  PI: () => Math.PI,
  CONCAT: (a, x) => x.items(a).map((i) => textOf(i.v)).join(''),
  LEN: (a, x) => x.text(a[0]).length,
  UPPER: (a, x) => x.text(a[0]).toUpperCase(),
  LOWER: (a, x) => x.text(a[0]).toLowerCase(),
  TRIM: (a, x) => x.text(a[0]).trim().replace(/ +/g, ' '),
  LEFT: (a, x) => x.text(a[0]).slice(0, a[1] ? Math.max(0, x.num(a[1])) : 1),
  RIGHT: (a, x) => { const s = x.text(a[0]); const n = a[1] ? Math.max(0, x.num(a[1])) : 1; return n ? s.slice(-n) : ''; },
  MID: (a, x) => { const s = Math.max(1, x.num(a[1])) - 1; return x.text(a[0]).slice(s, s + Math.max(0, x.num(a[2]))); },
  SUMIF: (a, x) => x.where(a[0], a[1], a[2]).reduce((s, v) => s + (isNum(v) ? toNum(v) : 0), 0),
  COUNTIF: (a, x) => x.where(a[0], a[1]).length,
  AVERAGEIF: (a, x) => { const n = x.where(a[0], a[1], a[2]).filter(isNum).map(toNum); return n.length ? n.reduce((s, v) => s + v, 0) / n.length : fail('#DIV/0!'); },
  VLOOKUP: (a, x) => {
    const key = x.scalar(a[0]);
    const r = x.range(a[1]);
    const col = Math.trunc(x.num(a[2]));
    const approx = a[3] ? truthy(x.scalar(a[3])) : true;
    if (col < 1) fail('#VALUE!');
    if (col > r.c2 - r.c1 + 1) fail('#REF!');
    let found = -1;
    const last = Math.min(r.r2, x.lastRow(r.sheet));
    for (let row = r.r1; row <= last; row++) {
      const v = x.at(r.sheet, row, r.c1);
      if (v === null || v instanceof Err || isNum(v) !== isNum(key) || (typeof v === 'string') !== (typeof key === 'string')) continue;
      const d = compare(v, key);
      if (d === 0) { found = row; if (!approx) break; } else if (approx && d < 0) found = row; else if (approx) break;
    }
    if (found < 0) fail('#N/A');
    const v = x.at(r.sheet, found, r.c1 + col - 1);
    if (v instanceof Err) throw v;
    return v ?? 0;
  },
  TODAY: () => { const d = new Date(); return new DateVal(dateSerial(d.getFullYear(), d.getMonth() + 1, d.getDate())); },
};
FUNCTIONS.CONCATENATE = FUNCTIONS.CONCAT;
export const FUNCTION_NAMES = Object.keys(FUNCTIONS).sort();

/** Works out cell values for one version of a workbook, remembering each result. */
export class Calc {
  constructor(book) {
    this.book = book;
    this.memo = new Map();
    this.busy = new Set();
    this.asts = new Map();
    this.used = new Map();
    this.byName = new Map(book.sheets.map((s) => [s.name.toLowerCase(), s]));
  }

  ast(raw) {
    let a = this.asts.get(raw);
    if (!a) {
      try { a = parse(raw.slice(1)); } catch { a = { k: 'err', v: '#ERROR!' }; }
      this.asts.set(raw, a);
    }
    return a;
  }

  /** The value shown in a cell: number, text, boolean, DateVal, Err or null when empty. */
  value(sheet, r, c) {
    const name = cellName(r, c);
    const raw = sheet.cells[name]?.v;
    if (!raw) return null;
    if (raw[0] !== '=' || raw.length === 1) return literal(raw);
    const key = sheet.id + '!' + name;
    if (this.memo.has(key)) return this.memo.get(key);
    if (this.busy.has(key)) return new Err('#CIRC!');
    // Work out what a formula needs before the formula itself, so long chains never overflow the stack.
    const stack = [[sheet, name, key]];
    while (stack.length) {
      const [s, n, k] = stack[stack.length - 1];
      if (this.memo.has(k)) { stack.pop(); continue; }
      const ast = this.ast(s.cells[n].v);
      if (!this.busy.has(k)) {
        this.busy.add(k);
        const before = stack.length;
        this.needs(s, ast, stack);
        if (stack.length > before) continue;
      }
      this.memo.set(k, this.run(s, ast));
      this.busy.delete(k);
      stack.pop();
    }
    return this.memo.get(key);
  }

  needs(sheet, node, stack) {
    if (node.k === 'ref') {
      const r = this.resolve(sheet, node.ref);
      if (!r) return;
      for (const { name, raw } of this.occupied(r)) {
        const key = r.sheet.id + '!' + name;
        if (raw.length > 1 && raw[0] === '=' && !this.memo.has(key) && !this.busy.has(key)) stack.push([r.sheet, name, key]);
      }
      return;
    }
    if (node.a) this.needs(sheet, node.a, stack);
    if (node.b) this.needs(sheet, node.b, stack);
    if (node.args) for (const a of node.args) this.needs(sheet, a, stack);
  }

  resolve(sheet, ref) {
    const target = ref.sheet === null ? sheet : this.byName.get(ref.sheet.toLowerCase());
    if (!target) return null;
    const end = ref.b || ref.a;
    return new Range(target, ref.cols ? 0 : ref.a.r, ref.a.c, ref.cols ? Math.max(0, this.lastRow(target)) : end.r, end.c);
  }

  lastRow(sheet) {
    let last = this.used.get(sheet.id);
    if (last === undefined) {
      last = -1;
      for (const name in sheet.cells) if (sheet.cells[name].v) last = Math.max(last, +name.replace(/^[A-Z]+/, '') - 1);
      this.used.set(sheet.id, last);
    }
    return last;
  }

  /** Non-empty cells of a range in reading order, without visiting millions of blanks. */
  occupied({ sheet, r1, c1, r2, c2 }) {
    const out = [];
    const area = (r2 - r1 + 1) * (c2 - c1 + 1);
    if (area <= 2000) {
      for (let r = r1; r <= r2; r++) {
        for (let c = c1; c <= c2; c++) {
          const name = cellName(r, c);
          const raw = sheet.cells[name]?.v;
          if (raw) out.push({ name, raw, r, c });
        }
      }
      return out;
    }
    for (const name in sheet.cells) {
      const raw = sheet.cells[name].v;
      const at = raw && parseName(name);
      if (at && at.r >= r1 && at.r <= r2 && at.c >= c1 && at.c <= c2) out.push({ name, raw, ...at });
    }
    return out.sort((a, b) => a.r - b.r || a.c - b.c);
  }

  run(sheet, ast) {
    try {
      let v = this.evaluate(sheet, ast);
      if (v instanceof Range) v = this.single(v);
      if (v === null) return 0;
      return typeof v === 'number' && !Number.isFinite(v) ? new Err('#NUM!') : v;
    } catch (e) {
      return e instanceof Err ? e : new Err('#ERROR!');
    }
  }

  single(range) {
    if (range.r1 !== range.r2 || range.c1 !== range.c2) fail('#VALUE!');
    const v = this.value(range.sheet, range.r1, range.c1);
    if (v instanceof Err) throw v;
    return v;
  }

  evaluate(sheet, node) {
    const scalar = (n) => { const v = this.evaluate(sheet, n); return v instanceof Range ? this.single(v) : v; };
    switch (node.k) {
      case 'lit': return node.v;
      case 'err': return fail(node.v);
      case 'ref': {
        const range = this.resolve(sheet, node.ref);
        if (!range) return fail('#REF!');
        return node.ref.b ? range : this.single(range);
      }
      case 'un': { const v = scalar(node.a); return node.op === '-' ? -toNum(v) : v; }
      case 'pct': return toNum(scalar(node.a)) / 100;
      case 'bin': {
        const a = scalar(node.a);
        const b = scalar(node.b);
        const { op } = node;
        if (op === '&') return textOf(a) + textOf(b);
        if (op === '+' || op === '-') {
          const v = finite(op === '+' ? toNum(a) + toNum(b) : toNum(a) - toNum(b));
          const dates = (a instanceof DateVal) + (b instanceof DateVal);
          return dates === 1 && !(op === '-' && b instanceof DateVal) ? new DateVal(v) : v;
        }
        if (op === '*') return finite(toNum(a) * toNum(b));
        if (op === '/') { const d = toNum(b); return d === 0 ? fail('#DIV/0!') : finite(toNum(a) / d); }
        if (op === '^') return finite(toNum(a) ** toNum(b));
        return test(compare(a, b), op);
      }
      case 'call': {
        const fn = Object.hasOwn(FUNCTIONS, node.name) ? FUNCTIONS[node.name] : null;
        if (!fn) return fail('#NAME?');
        return fn(node.args, this.helpers(sheet));
      }
      default: return fail('#ERROR!');
    }
  }

  helpers(sheet) {
    const x = {
      scalar: (n) => { if (!n) fail('#VALUE!'); const v = this.evaluate(sheet, n); return v instanceof Range ? this.single(v) : v; },
      num: (n) => (n ? toNum(x.scalar(n)) : 0),
      text: (n) => textOf(x.scalar(n)),
      range: (n) => {
        if (n?.k !== 'ref') fail('#VALUE!');
        const r = this.resolve(sheet, n.ref);
        return r || fail('#REF!');
      },
      at: (s, r, c) => this.value(s, r, c),
      lastRow: (s) => this.lastRow(s),
      cells: (range) => this.occupied(range).map((cell) => ({ v: this.value(range.sheet, cell.r, cell.c), range: true })),
      items: (args) => args.flatMap((n) => {
        if (n.k === 'ref') return x.cells(x.range(n));
        const v = this.evaluate(sheet, n);
        return [{ v, range: false }];
      }),
      nums: (args) => x.items(args).flatMap((i) => {
        if (i.v instanceof Err) throw i.v;
        if (i.range) return isNum(i.v) ? [toNum(i.v)] : [];
        return i.v === null ? [] : [toNum(i.v)];
      }),
      extreme: (args, pick) => {
        const n = x.nums(args);
        if (!n.length) return 0;
        const v = n.reduce((m, k) => pick(m, k));
        const all = x.items(args).filter((i) => isNum(i.v));
        return all.length && all.every((i) => i.v instanceof DateVal) ? new DateVal(v) : v;
      },
      logicals: (args) => {
        const out = x.items(args).flatMap((i) => {
          if (i.v instanceof Err) throw i.v;
          if (i.v === null || (i.range && typeof i.v === 'string')) return [];
          return [truthy(i.v)];
        });
        return out.length ? out : fail('#VALUE!');
      },
      where: (rangeNode, critNode, sumNode) => {
        const range = x.range(rangeNode);
        const match = criterion(x.scalar(critNode));
        const sum = sumNode ? x.range(sumNode) : range;
        const out = [];
        const lastRow = Math.min(range.r2, Math.max(this.lastRow(range.sheet), this.lastRow(sum.sheet) - sum.r1 + range.r1));
        for (let r = range.r1; r <= lastRow; r++) {
          for (let c = range.c1; c <= range.c2; c++) {
            const v = this.value(range.sheet, r, c);
            if (!match(v)) continue;
            const got = sumNode ? this.value(sum.sheet, sum.r1 + r - range.r1, sum.c1 + c - range.c1) : v;
            if (got instanceof Err && sumNode) throw got;
            out.push(got);
          }
        }
        return out;
      },
    };
    return x;
  }
}
