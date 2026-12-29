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

export const textCommands = { echo, grep, head: headOrTail(false), tail: headOrTail(true), wc, sort, uniq, tee, seq };
