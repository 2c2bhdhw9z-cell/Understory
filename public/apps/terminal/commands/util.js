// Helpers shared by the commands.
import { resolve } from '../shell/paths.js';

export class CmdError extends Error {
  constructor(message, status = 1) {
    super(message);
    this.status = status;
  }
}
/** `exit` was typed: ends a script, or closes the tab. */
export class Exit extends Error {
  constructor(code) {
    super('exit');
    this.code = code;
  }
}
/** Ctrl+C. */
export class Aborted extends Error {}
/** `break` and `continue` inside a loop. */
export class Break extends Error {}
export class Continue extends Error {}

export const friendly = (e) => (e?.status === 404 ? 'No such file or directory' : e?.message || String(e));

export async function stat(ctx, path) {
  try {
    return await ctx.fs.stat(path);
  } catch (e) {
    if (e.status === 404) return null;
    throw e;
  }
}

/** The info of a path as typed, or a clear error. */
export async function must(io, arg) {
  const info = await stat(io.ctx, resolve(io.scope.cwd, arg));
  if (!info || arg === '') throw new CmdError(`${arg || "''"}: No such file or directory`);
  if (arg.endsWith('/') && info.type !== 'dir') throw new CmdError(`${arg}: Not a directory`);
  return info;
}

/** The folder a new item would go into must exist. */
export async function needParent(ctx, path, label) {
  const parent = await stat(ctx, path.slice(0, path.lastIndexOf('/')) || '/');
  if (!parent) throw new CmdError(`${label}: No such file or directory`);
  if (parent.type !== 'dir') throw new CmdError(`${label}: Not a directory`);
}

export const isBinary = (bytes) => bytes.subarray(0, 8000).includes(0);
const MAX_TEXT = 8 * 1024 * 1024;

export async function readText(ctx, path, label) {
  if (path === '/dev/null') return '';
  const info = await stat(ctx, path);
  if (!info) throw new CmdError(`${label}: No such file or directory`);
  if (info.type === 'dir') throw new CmdError(`${label}: Is a directory`);
  if (info.size > MAX_TEXT) throw new CmdError(`${label}: too large to read here (over 8 MB)`);
  const bytes = await ctx.fs.readBytes(path);
  if (isBinary(bytes)) throw new CmdError(`${label}: not a text file (try 'open ${label}')`);
  return new TextDecoder().decode(bytes);
}

/** The files named, or else what was piped in: { list: [{ name, text }], failed }. */
export async function inputs(io, files) {
  if (!files.length) {
    if (io.stdin === null) throw new CmdError('needs a file name, or text piped into it', 2);
    return { list: [{ name: null, text: io.stdin }], failed: false };
  }
  const list = [];
  let failed = false;
  for (const name of files) {
    if (name === '-') { list.push({ name, text: io.stdin ?? '' }); continue; }
    try {
      list.push({ name, text: await readText(io.ctx, resolve(io.scope.cwd, name), name) });
    } catch (e) {
      io.err(`${io.name}: ${friendly(e)}`);
      failed = true;
    }
  }
  return { list, failed };
}

export function lines(text) {
  const out = text.split('\n');
  if (out.at(-1) === '') out.pop();
  return out;
}
export const unlines = (list) => (list.length ? `${list.join('\n')}\n` : '');

/**
 * Unix-style options: flags(args, { bool: 'la', value: 'n', long: { all: 'a' }, numeric: 'n' })
 * gives { opts, rest }. `numeric` lets -5 mean -n 5.
 */
export function flags(args, { bool = '', value = '', long = {}, numeric = null } = {}) {
  const opts = {};
  const rest = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--') { rest.push(...args.slice(i + 1)); break; }
    if (a.length < 2 || a[0] !== '-') { rest.push(a); continue; }
    if (a.startsWith('--')) {
      if (!Object.hasOwn(long, a.slice(2))) throw new CmdError(`unknown option ${a}`, 2);
      opts[long[a.slice(2)]] = true;
      continue;
    }
    if (numeric && /^-\d+$/.test(a)) { opts[numeric] = a.slice(1); continue; }
    for (let j = 1; j < a.length; j++) {
      const c = a[j];
      if (value.includes(c)) {
        const v = j + 1 < a.length ? a.slice(j + 1) : args[++i];
        if (v === undefined) throw new CmdError(`option -${c} needs a value`, 2);
        opts[c] = v;
        break;
      }
      if (!bool.includes(c)) throw new CmdError(`unknown option -${c}`, 2);
      opts[c] = true;
    }
  }
  return { opts, rest };
}

export function count(value, what = 'number') {
  if (!/^\d+$/.test(String(value))) throw new CmdError(`invalid ${what}: '${value}'`, 2);
  return Number(value);
}

export const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export const human = (n) => (n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : n < 1073741824 ? `${(n / 1048576).toFixed(1)} MB` : `${(n / 1073741824).toFixed(1)} GB`);

const pad = (n) => String(n).padStart(2, '0');
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "29 Dec 02:41", with the year for other years. Local time. */
export function stamp(t) {
  const d = new Date(t);
  const year = d.getFullYear() === new Date().getFullYear() ? `${pad(d.getHours())}:${pad(d.getMinutes())}` : ` ${d.getFullYear()}`;
  return `${String(d.getDate()).padStart(2)} ${MONTHS[d.getMonth()]} ${year}`;
}
