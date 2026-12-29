// Text tools. Each reads the named files or whatever was piped in, so they chain with |.
import { resolve, isInside } from '../shell/paths.js';
import { CmdError, stat, needParent, inputs, readText, friendly, isBinary, flags, count, lines, unlines } from './util.js';

function echo(io) {
  let args = io.args;
  let newline = true;
  let escapes = false;
  while (args.length && /^-[neE]+$/.test(args[0])) {
    if (args[0].includes('n')) newline = false;
    if (args[0].includes('e')) escapes = true;
    args = args.slice(1);
  }
  let text = args.join(' ');
  if (escapes) text = text.replace(/\\(n|t|\\)/g, (_, c) => ({ n: '\n', t: '\t', '\\': '\\' })[c]);
  io.out.write(text + (newline ? '\n' : ''));
}

// ---------------------------------------------------------------- grep

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const MAX_SEARCH = 2 * 1024 * 1024;

async function grepSources(io, targets, recursive) {
  const sources = [];
  let failed = false;
  if (!targets.length) {
    if (io.stdin === null) throw new CmdError('needs a file, or text piped in (-r searches folders)', 2);
    return { sources: [{ name: '(standard input)', text: io.stdin }], failed };
  }
  let everything = null;
  for (const typed of targets) {
    if (typed === '-') { sources.push({ name: typed, text: io.stdin ?? '' }); continue; }
    try {
      const path = resolve(io.scope.cwd, typed);
      const info = await stat(io.ctx, path);
      if (!info) throw new CmdError(`${typed}: No such file or directory`);
      if (info.type !== 'dir') {
        sources.push({ name: typed, path: info.path, text: await readText(io.ctx, info.path, typed) });
        continue;
      }
      if (!recursive) throw new CmdError(`${typed}: Is a directory (use -r)`);
      everything ||= (await io.ctx.fs.all()).sort((a, b) => a.path.localeCompare(b.path, undefined, { numeric: true }));
      for (const e of everything) {
        if (io.signal.aborted) break;
        if (e.type !== 'file' || e.size > MAX_SEARCH || !isInside(e.path, info.path)) continue;
        const bytes = await io.ctx.fs.readBytes(e.path);
        if (isBinary(bytes)) continue;
        const rel = e.path.slice(info.path === '/' ? 1 : info.path.length + 1);
        const name = `${typed === '/' ? '' : typed.replace(/\/+$/, '')}/${rel}`;
        sources.push({ name, path: e.path, text: new TextDecoder().decode(bytes) });
      }
    } catch (e) {
      io.err(`grep: ${friendly(e)}`);
      failed = true;
    }
  }
  return { sources, failed };
}

async function grep(io) {
  const { opts, rest } = flags(io.args, {
    bool: 'inrRvclwxFEhHoq', value: 'e',
    long: { 'ignore-case': 'i', 'line-number': 'n', recursive: 'r', 'invert-match': 'v', count: 'c' },
  });
  const pattern = opts.e ?? rest.shift();
  if (pattern === undefined) throw new CmdError('usage: grep [-i -n -r -v -c] pattern [file...]', 2);
  let source = opts.F ? escapeRe(pattern) : pattern;
  if (opts.w) source = `(?<![\\w])(?:${source})(?![\\w])`;
  if (opts.x) source = `^(?:${source})$`;
  let re;
  try {
    re = new RegExp(source, opts.i ? 'i' : '');
  } catch {
    throw new CmdError(`invalid pattern '${pattern}' (use -F to search for it as plain text)`, 2);
  }
  const all = new RegExp(re.source, `${re.flags}g`);
  const recursive = opts.r || opts.R;
  const targets = recursive && !rest.length ? ['.'] : rest;
  const { sources, failed } = await grepSources(io, targets, recursive);
  const withName = !opts.h && (opts.H || recursive || targets.length > 1);
  let any = false;

  const fileName = (s) => {
    if (s.path) io.out.link(s.name, { path: s.path, type: 'file' }, 'terminal-file');
    else io.out.span(s.name, 'terminal-file');
  };
  const highlighted = (line) => {
    let at = 0;
    for (const m of line.matchAll(all)) {
      if (!m[0]) continue;
      io.out.write(line.slice(at, m.index));
      io.out.span(m[0], 'terminal-match');
      at = m.index + m[0].length;
    }
    io.out.write(line.slice(at));
  };

  for (const s of sources) {
    const hits = [];
    lines(s.text).forEach((line, i) => { if (re.test(line) !== !!opts.v) hits.push([i + 1, line]); });
    if (hits.length) any = true;
    if (opts.q) continue;
    if (opts.c) {
      if (withName) { fileName(s); io.out.write(':'); }
      io.out.write(`${hits.length}\n`);
    } else if (opts.l) {
      if (hits.length) { fileName(s); io.out.write('\n'); }
    } else {
      for (const [n, line] of hits) {
        if (opts.o) {
          if (opts.v) continue;
          for (const m of line.matchAll(all)) if (m[0]) io.out.write(`${withName ? `${s.name}:` : ''}${opts.n ? `${n}:` : ''}${m[0]}\n`);
          continue;
        }
        if (withName) { fileName(s); io.out.write(':'); }
        if (opts.n) { io.out.span(String(n), 'terminal-lineno'); io.out.write(':'); }
        if (io.out.isTTY && !opts.v) highlighted(line);
        else io.out.write(line);
        io.out.write('\n');
      }
    }
  }
  return failed ? 2 : any ? 0 : 1;
}

// ---------------------------------------------------------------- slicing and counting

const headOrTail = (tail) => async (io) => {
  const { opts, rest } = flags(io.args, { bool: 'q', value: 'n', numeric: 'n', long: { quiet: 'q' } });
  const spec = String(opts.n ?? '10');
  const n = count(spec.replace(/^[+-]/, ''), 'number of lines');
  const { list, failed } = await inputs(io, rest);
  list.forEach(({ name, text }, i) => {
    if (rest.length > 1 && !opts.q) io.out.write(`${i ? '\n' : ''}==> ${name} <==\n`);
    const all = lines(text);
    let picked;
    if (tail) picked = spec.startsWith('+') ? all.slice(Math.max(0, n - 1)) : n ? all.slice(-n) : [];
    else picked = spec.startsWith('-') ? all.slice(0, Math.max(0, all.length - n)) : all.slice(0, n);
    io.out.write(unlines(picked));
  });
  return failed ? 1 : 0;
};

async function wc(io) {
  const { opts, rest } = flags(io.args, { bool: 'lwcm', long: { lines: 'l', words: 'w', bytes: 'c', chars: 'm' } });
  const { list, failed } = await inputs(io, rest);
  let columns = ['l', 'w', 'm', 'c'].filter((k) => opts[k]);
  if (!columns.length) columns = ['l', 'w', 'c'];
  const rows = list.map(({ name, text }) => ({
    name,
    l: text.split('\n').length - 1,
    w: text.split(/\s+/).filter(Boolean).length,
    c: new TextEncoder().encode(text).length,
    m: [...text].length,
  }));
  if (rows.length > 1) rows.push(Object.fromEntries([['name', 'total'], ...['l', 'w', 'c', 'm'].map((k) => [k, rows.reduce((sum, r) => sum + r[k], 0)])]));
  const width = columns.length === 1 && rows.length === 1 ? 0 : Math.max(...rows.flatMap((r) => columns.map((k) => String(r[k]).length)), 3);
  for (const r of rows) io.out.write(`${columns.map((k) => String(r[k]).padStart(width)).join(' ')}${r.name ? ` ${r.name}` : ''}\n`);
  return failed ? 1 : 0;
}

// ---------------------------------------------------------------- ordering

async function sort(io) {
  const { opts, rest } = flags(io.args, { bool: 'rnuf', long: { reverse: 'r', 'numeric-sort': 'n', unique: 'u', 'ignore-case': 'f' } });
  const { list, failed } = await inputs(io, rest);
  const all = list.flatMap((f) => lines(f.text));
  const number = (s) => Number(/^\s*-?(\d+(\.\d*)?|\.\d+)/.exec(s)?.[0] ?? 0);
  const key = opts.f ? (s) => s.toLowerCase() : (s) => s;
  const compare = opts.n ? (a, b) => number(a) - number(b) : (a, b) => key(a).localeCompare(key(b));
  all.sort((a, b) => compare(a, b) || a.localeCompare(b));
  let out = opts.u ? all.filter((l, i) => !i || compare(all[i - 1], l) !== 0) : all;
  if (opts.r) out = [...out].reverse();
  io.out.write(unlines(out));
  return failed ? 2 : 0;
}

async function uniq(io) {
  const { opts, rest } = flags(io.args, { bool: 'cdui', long: { count: 'c', repeated: 'd', unique: 'u', 'ignore-case': 'i' } });
  const { list, failed } = await inputs(io, rest.slice(0, 1));
  const same = opts.i ? (a, b) => a.toLowerCase() === b.toLowerCase() : (a, b) => a === b;
  const groups = [];
  for (const line of list.flatMap((f) => lines(f.text))) {
    const last = groups.at(-1);
    if (last && same(last.line, line)) last.n++;
    else groups.push({ line, n: 1 });
  }
  const kept = groups.filter((g) => (!opts.d || g.n > 1) && (!opts.u || g.n === 1));
  io.out.write(unlines(kept.map((g) => (opts.c ? `${String(g.n).padStart(7)} ${g.line}` : g.line))));
  return failed ? 1 : 0;
}

// ---------------------------------------------------------------- making text

async function tee(io) {
  const { opts, rest } = flags(io.args, { bool: 'a', long: { append: 'a' } });
  const text = io.stdin ?? '';
  let status = 0;
  for (const typed of rest) {
    try {
      const path = resolve(io.scope.cwd, typed);
      const info = await stat(io.ctx, path);
      if (info?.type === 'dir') throw new CmdError('Is a directory');
      if (!info) await needParent(io.ctx, path, typed);
      const data = opts.a && info ? new Blob([await io.ctx.fs.readBytes(path), text]) : text;
      await io.ctx.fs.write(path, data, { snapshot: true });
    } catch (e) {
      io.err(`tee: ${typed}: ${friendly(e).replace(`${typed}: `, '')}`);
      status = 1;
    }
  }
  io.out.write(text);
  return status;
}

function seq(io) {
  const nums = io.args.map(Number);
  if (!nums.length || nums.length > 3 || nums.some((n) => !Number.isFinite(n))) throw new CmdError('usage: seq [first [step]] last', 2);
  const [first, step, last] = nums.length === 1 ? [1, 1, nums[0]] : nums.length === 2 ? [nums[0], 1, nums[1]] : nums;
  if (!step) throw new CmdError('the step cannot be 0', 2);
  const total = Math.floor((last - first) / step + 1e-9) + 1;
  if (total > 10000) throw new CmdError('that is more than 10,000 numbers');
  io.out.write(unlines(Array.from({ length: Math.max(0, total) }, (_, i) => String(Number((first + i * step).toPrecision(12))))));
}

// ---------------------------------------------------------------- comparing and rewriting

const MAX_DIFF = 3000;

/** Unified diff of two line lists, three lines of context. */
function unified(a, b) {
  const table = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) table[i][j] = a[i] === b[j] ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j], table[i][j + 1]);
  }
  const ops = []; // [' ' | '-' | '+', line, line number in a, in b]
  for (let i = 0, j = 0; i < a.length || j < b.length;) {
    if (i < a.length && j < b.length && a[i] === b[j]) ops.push([' ', a[i], i++, j++]);
    else if (i < a.length && (j >= b.length || table[i + 1][j] >= table[i][j + 1])) ops.push(['-', a[i], i++, j]);
    else ops.push(['+', b[j], i, j++]);
  }
  const hunks = [];
  for (let k = 0; k < ops.length; k++) {
    if (ops[k][0] === ' ') continue;
    const last = hunks.at(-1);
    const from = Math.max(0, k - 3);
    if (last && from <= last[1]) last[1] = Math.min(ops.length, k + 4);
    else hunks.push([from, Math.min(ops.length, k + 4)]);
  }
  return hunks.map(([from, to]) => {
    const part = ops.slice(from, to);
    const count = (skip) => part.filter((o) => o[0] !== skip).length;
    const na = count('+');
    const nb = count('-');
    return { head: `@@ -${na ? part[0][2] + 1 : part[0][2]},${na} +${nb ? part[0][3] + 1 : part[0][3]},${nb} @@`, ops: part };
  });
}

async function diff(io) {
  const { opts, rest } = flags(io.args, { bool: 'qui' });
  if (rest.length !== 2) throw new CmdError('usage: diff first second  (- means piped text)', 2);
  const { list, failed } = await inputs(io, rest);
  if (failed) return 2;
  const [a, b] = list.map((f) => lines(f.text));
  const same = list[0].text === list[1].text || (opts.i && list[0].text.toLowerCase() === list[1].text.toLowerCase());
  if (same) return 0;
  if (opts.q) {
    io.out.write(`Files ${rest[0]} and ${rest[1]} differ\n`);
    return 1;
  }
  if (a.length > MAX_DIFF || b.length > MAX_DIFF) throw new CmdError(`too long to compare line by line (over ${MAX_DIFF} lines); try diff -q`, 2);
  const fold = (l) => (opts.i ? l.toLowerCase() : l);
  const hunks = unified(a.map(fold), b.map(fold));
  if (!hunks.length) {
    if (opts.i) return 0;
    io.out.write(`Files differ only in the newline at the end\n`);
    return 1;
  }
  io.out.span(`--- ${rest[0]}\n+++ ${rest[1]}\n`, 'terminal-head');
  for (const hunk of hunks) {
    io.out.span(`${hunk.head}\n`, 'terminal-muted');
    for (const [kind, , i, j] of hunk.ops) {
      const text = `${kind}${kind === '+' ? b[j] : a[i]}\n`;
      if (kind === '-') io.out.span(text, 'terminal-removed');
      else if (kind === '+') io.out.span(text, 'terminal-added');
      else io.out.write(text);
    }
  }
  return 1;
}

/** A small sed: [address[,address]] then s/re/new/flags, d or p. Patterns are like sed -E. */
function parseSed(script) {
  const commands = [];
  let i = 0;
  const bad = (why) => new CmdError(`${why} in '${script}'`, 2);
  const until = (delimiter) => {
    let out = '';
    for (; i < script.length; i++) {
      if (script[i] === '\\' && script[i + 1] === delimiter) out += script[++i];
      else if (script[i] === '\\') out += script[i] + (script[++i] ?? '');
      else if (script[i] === delimiter) {
        i++;
        return out;
      } else out += script[i];
    }
    throw bad(`missing '${delimiter}'`);
  };
  const regex = (source, flagsText) => {
    try { return new RegExp(source, flagsText); } catch { throw bad('invalid pattern'); }
  };
  const address = () => {
    const number = /^\d+/.exec(script.slice(i));
    if (number) { i += number[0].length; return { line: Number(number[0]) }; }
    if (script[i] === '$') { i++; return { last: true }; }
    if (script[i] === '/') { i++; return { re: regex(until('/'), '') }; }
    return null;
  };
  while (i < script.length) {
    if (/[\s;]/.test(script[i])) { i++; continue; }
    const cmd = { from: address(), to: null };
    if (cmd.from && script[i] === ',') {
      i++;
      cmd.to = address();
      if (!cmd.to) throw bad('missing address after ,');
    }
    while (script[i] === ' ') i++;
    cmd.op = script[i++];
    if (cmd.op === 's') {
      const delimiter = script[i++];
      if (!delimiter || /[\s\\]/.test(delimiter)) throw bad('s needs a delimiter, as in s/old/new/');
      const pattern = until(delimiter);
      const replacement = until(delimiter);
      const options = /^[gip0-9]*/.exec(script.slice(i))[0];
      i += options.length;
      cmd.re = regex(pattern, `${options.includes('g') ? 'g' : ''}${options.includes('i') ? 'i' : ''}`);
      cmd.print = options.includes('p');
      cmd.replace = (...args) => replacement.replace(/\\([0-9nt\\&])|&/g, (all, c) => {
        if (all === '&') return args[0];
        if (/\d/.test(c)) return args[Number(c)] ?? '';
        return { n: '\n', t: '\t', '\\': '\\', '&': '&' }[c];
      });
    } else if (cmd.op !== 'd' && cmd.op !== 'p') throw bad(`only s, d and p are supported, not '${cmd.op ?? ''}'`);
    commands.push(cmd);
  }
  return commands;
}

async function sed(io) {
  const { opts, rest } = flags(io.args, { bool: 'nE', value: 'e' });
  const script = opts.e ?? rest.shift();
  if (script === undefined) throw new CmdError("usage: sed 's/old/new/g' file  (or pipe text in)", 2);
  const program = parseSed(script);
  const { list, failed } = await inputs(io, rest);
  const all = list.flatMap((f) => lines(f.text));
  const out = [];
  const inside = new Set(); // ranges that have started
  const matches = (at, line, n) => (at.line !== undefined ? n === at.line : at.last ? n === all.length : at.re.test(line));
  all.forEach((input, index) => {
    const n = index + 1;
    let line = input;
    for (const cmd of program) {
      let applies = !cmd.from;
      if (cmd.from && !cmd.to) applies = matches(cmd.from, line, n);
      else if (cmd.to) {
        if (inside.has(cmd)) {
          applies = true;
          if (matches(cmd.to, line, n) || (cmd.to.line !== undefined && n >= cmd.to.line)) inside.delete(cmd);
        } else if (matches(cmd.from, line, n)) {
          applies = true;
          if (!(cmd.to.line !== undefined && cmd.to.line <= n)) inside.add(cmd);
        }
      }
      if (!applies) continue;
      if (cmd.op === 'd') return;
      if (cmd.op === 'p') out.push(line);
      else {
        cmd.re.lastIndex = 0;
        if (cmd.re.test(line)) {
          cmd.re.lastIndex = 0;
          line = line.replace(cmd.re, cmd.replace);
          if (cmd.print) out.push(line);
        }
      }
    }
    if (!opts.n) out.push(line);
  });
  io.out.write(unlines(out));
  return failed ? 2 : 0;
}

const unescape = (s) => s.replace(/\\(n|t|\\)/g, (_, c) => ({ n: '\n', t: '\t', '\\': '\\' })[c]);

/** printf 'format' words...: %s %d %f %%, the format repeating while words remain. */
function printf(io) {
  const [format, ...args] = io.args;
  if (format === undefined) throw new CmdError("usage: printf 'format' [words...], e.g. printf '%s\\n' a b", 2);
  const template = unescape(format);
  const spec = /%(-?)(\d*)(?:\.(\d+))?([sdif%])/g;
  let used = 0;
  let out = '';
  let before;
  do {
    before = used;
    out += template.replace(spec, (_, left, width, precision, type) => {
      if (type === '%') return '%';
      const value = args[used++] ?? '';
      let text = value;
      if (type === 's') text = precision === undefined ? value : value.slice(0, Number(precision));
      else {
        const number = Number(value || 0);
        if (Number.isNaN(number)) throw new CmdError(`'${value}' is not a number`);
        text = type === 'f' ? number.toFixed(Math.min(20, precision === undefined ? 6 : Number(precision))) : String(Math.trunc(number));
      }
      const size = Math.min(200, Number(width || 0));
      return left ? text.padEnd(size) : text.padStart(size);
    });
  } while (used < args.length && used > before);
  io.out.write(out);
}

/** "1,3-5,7-" as a test on positions counted from 1. */
function positions(list) {
  const ranges = String(list).split(',').map((piece) => {
    const m = /^(\d*)(-?)(\d*)$/.exec(piece);
    if (!m || (!m[1] && !m[3])) throw new CmdError(`invalid list '${list}'`, 2);
    const from = Number(m[1] || 1);
    return [from, m[2] ? Number(m[3] || Infinity) : from];
  });
  return (n) => ranges.some(([a, b]) => n >= a && n <= b);
}

async function cut(io) {
  const { opts, rest } = flags(io.args, { value: 'dfc' });
  if (opts.f === undefined && opts.c === undefined) throw new CmdError('usage: cut -d , -f 1 file  (or -c 1-5)', 2);
  const { list, failed } = await inputs(io, rest);
  const wanted = positions(opts.f ?? opts.c);
  const delimiter = opts.d === undefined ? '\t' : unescape(opts.d);
  const out = list.flatMap((f) => lines(f.text)).map((line) => {
    if (opts.c !== undefined) return [...line].filter((_, i) => wanted(i + 1)).join('');
    const columns = line.split(delimiter);
    return columns.length === 1 ? line : columns.filter((_, i) => wanted(i + 1)).join(delimiter);
  });
  io.out.write(unlines(out));
  return failed ? 1 : 0;
}

const CLASSES = { '[:lower:]': 'a-z', '[:upper:]': 'A-Z', '[:digit:]': '0-9', '[:space:]': ' \t\n' };

/** "a-z" spelled out. */
function characters(set) {
  const chars = [...unescape(set).replace(/\[:\w+:\]/g, (name) => CLASSES[name] ?? name)];
  const out = [];
  for (let i = 0; i < chars.length; i++) {
    if (chars[i + 1] === '-' && i + 2 < chars.length) {
      const from = chars[i].codePointAt(0);
      const to = chars[i + 2].codePointAt(0);
      if (to < from || to - from > 500) throw new CmdError(`invalid range '${chars[i]}-${chars[i + 2]}'`, 2);
      for (let c = from; c <= to; c++) out.push(String.fromCodePoint(c));
      i += 2;
    } else out.push(chars[i]);
  }
  return out;
}

function tr(io) {
  const remove = io.args[0] === '-d';
  const [from, to] = remove ? io.args.slice(1) : io.args;
  if (from === undefined || (!remove && !to)) throw new CmdError('usage: tr a-z A-Z  or  tr -d characters  (text is piped in)', 2);
  if (io.stdin === null) throw new CmdError('needs text piped into it, e.g. cat file | tr a-z A-Z', 2);
  const source = characters(from);
  const target = remove ? [] : characters(to);
  const map = new Map(source.map((c, i) => [c, remove ? '' : target[Math.min(i, target.length - 1)]]));
  io.out.write([...io.stdin].map((c) => (map.has(c) ? map.get(c) : c)).join(''));
}

export const textCommands = { echo, printf, grep, head: headOrTail(false), tail: headOrTail(true), wc, sort, uniq, cut, tr, sed, diff, tee, seq };
