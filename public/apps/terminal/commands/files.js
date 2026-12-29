// Commands that look at and change files. Everything goes through ctx.fs, the user's own virtual disk.
import { downloadBlob } from '@os/ui';
import { resolve, dirname, basename, join, isInside } from '../shell/paths.js';
import { CmdError, friendly, stat, must, needParent, readText, flags, count, plural, human, stamp, inputs } from './util.js';

const IMAGES = /\.(png|jpe?g|gif|webp|svg|bmp|ico)$/i;

export function nameClass(e) {
  if (e.type === 'dir') return 'terminal-dir';
  if (e.name.endsWith('.sh')) return 'terminal-exec';
  if (IMAGES.test(e.name)) return 'terminal-image';
  return e.name.startsWith('.') && e.name !== '.' && e.name !== '..' ? 'terminal-hidden' : '';
}

const link = (io, text, e) => io.out.link(text, { path: e.path, type: e.type }, nameClass(e));

/** Everything on the disk, grouped by folder: path -> entries sorted by name, folders first. */
async function children(ctx) {
  const map = new Map();
  for (const e of await ctx.fs.all()) {
    const key = dirname(e.path);
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(e);
  }
  for (const list of map.values()) {
    list.sort((a, b) => (a.type === b.type ? a.name.localeCompare(b.name, undefined, { numeric: true }) : a.type === 'dir' ? -1 : 1));
  }
  return map;
}

/** Depth-first walk below a folder. fn(entry, relativePath, depth) */
function walk(map, dir, fn, rel = '', depth = 1, maxDepth = Infinity) {
  if (depth > maxDepth) return;
  for (const e of map.get(dir) || []) {
    const path = rel ? `${rel}/${e.name}` : e.name;
    fn(e, path, depth);
    if (e.type === 'dir') walk(map, e.path, fn, path, depth + 1, maxDepth);
  }
}

/** "Documents" + "a/b" -> "Documents/a/b", keeping the way the person wrote the folder. */
const under = (typed, rel) => (typed === '/' ? `/${rel}` : `${typed.replace(/\/+$/, '')}/${rel}`);

// ---------------------------------------------------------------- where am I

function pwd(io) {
  io.out.write(`${io.scope.cwd}\n`);
}

async function cd(io) {
  if (io.args.length > 1) throw new CmdError('too many arguments', 2);
  let arg = io.args[0] ?? '/';
  const back = arg === '-';
  if (back) arg = io.scope.oldpwd;
  const info = await stat(io.ctx, resolve(io.scope.cwd, arg));
  if (!info || arg === '') throw new CmdError(`${arg || "''"}: No such file or directory`);
  if (info.type !== 'dir') throw new CmdError(`${arg}: Not a directory`);
  io.scope.setCwd(info);
  if (back) io.out.write(`${info.path}\n`);
}

// ---------------------------------------------------------------- listing

function ordered(list, opts) {
  const out = [...list];
  if (opts.t) out.sort((a, b) => b.modified - a.modified);
  if (opts.S) out.sort((a, b) => b.size - a.size);
  if (opts.r) out.reverse();
  return out;
}

function show(io, entries, opts) {
  const label = (e) => (io.out.isTTY && e.type === 'dir' && !e.name.startsWith('.') ? `${e.name}/` : e.name);
  if (opts.l) {
    const size = (e) => (e.type === 'dir' ? plural(e.items ?? 0, 'item') : opts.h ? human(e.size) : String(e.size));
    const width = Math.max(0, ...entries.map((e) => size(e).length));
    for (const e of entries) {
      io.out.write(`${e.type === 'dir' ? 'd' : '-'}${e.starred ? '*' : ' '} ${size(e).padStart(width)}  ${stamp(e.modified)}  `);
      link(io, label(e), e);
      io.out.write('\n');
    }
  } else if (io.out.isTTY && !opts['1']) {
    io.out.grid(entries.map((e) => ({ text: label(e), path: e.path, type: e.type, cls: nameClass(e) })));
  } else {
    for (const e of entries) {
      link(io, e.name, e);
      io.out.write('\n');
    }
  }
}

async function ls(io) {
  const { opts, rest } = flags(io.args, { bool: 'aAld1hrtSRF', long: { all: 'a', reverse: 'r', 'human-readable': 'h', directory: 'd', recursive: 'R' } });
  const targets = rest.length ? rest : ['.'];
  const files = [];
  const dirs = [];
  let status = 0;
  for (const typed of targets) {
    const info = await stat(io.ctx, resolve(io.scope.cwd, typed));
    if (!info || typed === '') {
      io.err(`ls: cannot access '${typed}': No such file or directory`);
      status = 2;
    } else if (info.type === 'dir' && !opts.d) dirs.push({ typed, info });
    else files.push({ ...info, name: typed });
  }
  if (files.length) show(io, ordered(files, opts), opts);
  let printed = files.length;
  for (let i = 0; i < dirs.length && i < 500; i++) { // -R appends the folders it finds
    const { typed, info } = dirs[i];
    let entries = await io.ctx.fs.list(info.path);
    if (!opts.a && !opts.A) entries = entries.filter((e) => !e.name.startsWith('.'));
    entries = ordered(entries, opts);
    if (opts.R) dirs.splice(i + 1, 0, ...entries.filter((e) => e.type === 'dir').map((e) => ({ typed: under(typed, e.name), info: e })));
    if (opts.a) {
      const parent = await stat(io.ctx, dirname(info.path));
      entries = [{ ...info, name: '.' }, { ...(parent || info), name: '..' }, ...entries];
    }
    if (targets.length > 1 || opts.R) io.out.write(`${printed++ ? '\n' : ''}${typed}:\n`);
    if (opts.l) io.out.write(`total ${plural(entries.length, 'entry', 'entries')}\n`);
    show(io, entries, opts);
  }
  return status;
}

async function tree(io) {
  const { opts, rest } = flags(io.args, { bool: 'ad', value: 'L' });
  const maxDepth = opts.L === undefined ? Infinity : count(opts.L, 'level');
  if (!maxDepth) throw new CmdError('the level must be at least 1', 2);
  const typed = rest[0] || '.';
  const info = await must(io, typed);
  if (info.type !== 'dir') throw new CmdError(`${typed}: Not a directory`);
  const map = await children(io.ctx);
  let dirs = 0;
  let files = 0;
  io.out.link(typed, { path: info.path, type: 'dir' }, 'terminal-dir');
  io.out.write('\n');
  const draw = (dir, prefix, depth) => {
    const list = (map.get(dir) || []).filter((e) => (opts.a || e.name[0] !== '.') && (!opts.d || e.type === 'dir'));
    list.forEach((e, i) => {
      const last = i === list.length - 1;
      io.out.write(prefix + (last ? '`-- ' : '|-- ')); // box-drawing glyphs are missing from many fonts
      link(io, e.name, e);
      io.out.write('\n');
      if (e.type !== 'dir') files++;
      else {
        dirs++;
        if (depth < maxDepth) draw(e.path, prefix + (last ? '    ' : '|   '), depth + 1);
      }
    });
  };
  draw(info.path, '', 1);
  io.out.write(`\n${plural(dirs, 'directory', 'directories')}${opts.d ? '' : `, ${plural(files, 'file')}`}\n`);
}

// ---------------------------------------------------------------- reading

async function cat(io) {
  const { opts, rest } = flags(io.args, { bool: 'n' });
  const { list, failed } = await inputs(io, rest);
  let text = list.map((f) => f.text).join('');
  if (opts.n && text) {
    const trailing = text.endsWith('\n');
    const body = (trailing ? text.slice(0, -1) : text).split('\n').map((l, i) => `${String(i + 1).padStart(6)}  ${l}`).join('\n');
    text = body + (trailing ? '\n' : '');
  }
  io.out.write(text);
  return failed ? 1 : 0;
}

async function statCmd(io) {
  if (!io.args.length) throw new CmdError('missing file name', 2);
  let status = 0;
  for (const [i, typed] of io.args.entries()) {
    try {
      const e = await must(io, typed);
      const full = (t) => new Date(t).toLocaleString([], { dateStyle: 'medium', timeStyle: 'medium', hourCycle: 'h23' });
      const rows = [
        ['Name', e.name || '/'],
        ['Path', e.path],
        ['Type', e.type === 'dir' ? 'folder' : `file (${e.mime.split(';')[0]})`],
        e.type === 'dir' ? ['Items', String(e.items)] : ['Size', e.size < 1024 ? `${e.size} B` : `${human(e.size)} (${e.size} B)`],
        ['Created', full(e.created)],
        ['Modified', full(e.modified)],
        ['Starred', e.starred ? 'yes' : 'no'],
      ];
      if (i) io.out.write('\n');
      io.out.write(rows.map(([k, v]) => `${k.padStart(8)}: ${v}\n`).join(''));
    } catch (e) {
      io.err(`stat: ${friendly(e)}`);
      status = 1;
    }
  }
  return status;
}

// ---------------------------------------------------------------- creating and removing

async function touch(io) {
  if (!io.args.length) throw new CmdError('missing file name', 2);
  let status = 0;
  for (const typed of io.args) {
    try {
      const path = resolve(io.scope.cwd, typed);
      const info = await stat(io.ctx, path);
      if (info?.type === 'file') await io.ctx.fs.write(path, await io.ctx.fs.readBlob(path)); // same content, new date
      else if (!info) {
        if (typed.endsWith('/')) throw new CmdError('No such file or directory');
        await needParent(io.ctx, path, typed);
        await io.ctx.fs.write(path, '', { overwrite: false });
      }
    } catch (e) {
      io.err(`touch: cannot touch '${typed}': ${friendly(e).replace(`${typed}: `, '')}`);
      status = 1;
    }
  }
  return status;
}

async function mkdir(io) {
  const { opts, rest } = flags(io.args, { bool: 'pv', long: { parents: 'p', verbose: 'v' } });
  if (!rest.length) throw new CmdError('missing folder name', 2);
  let status = 0;
  for (const typed of rest) {
    try {
      const path = resolve(io.scope.cwd, typed);
      const info = await stat(io.ctx, path);
      if (info) {
        if (opts.p && info.type === 'dir') continue;
        throw new CmdError('File exists');
      }
      if (!opts.p) await needParent(io.ctx, path, typed);
      await io.ctx.fs.mkdir(path);
      if (opts.v) io.out.write(`mkdir: created folder '${typed}'\n`);
    } catch (e) {
      io.err(`mkdir: cannot create folder '${typed}': ${friendly(e).replace(`${typed}: `, '')}`);
      status = 1;
    }
  }
  return status;
}

async function rm(io) {
  const { opts, rest } = flags(io.args, { bool: 'rRfvdi', long: { recursive: 'r', force: 'f', verbose: 'v' } });
  const recursive = opts.r || opts.R;
  if (!rest.length) {
    if (opts.f) return 0;
    throw new CmdError('missing file name', 2);
  }
  let status = 0;
  const fail = (text) => { io.err(`rm: ${text}`); status = 1; };
  for (const typed of rest) {
    const path = resolve(io.scope.cwd, typed);
    if (['.', '..'].includes(basename(typed))) { fail(`refusing to remove '.' or '..'`); continue; }
    if (path === '/') { fail('refusing to remove your home folder'); continue; }
    const info = await stat(io.ctx, path);
    if (!info || typed === '') {
      if (!opts.f) fail(`cannot remove '${typed}': No such file or directory`);
      continue;
    }
    if (info.type === 'dir' && !recursive && !(opts.d && !info.items)) { fail(`cannot remove '${typed}': Is a directory (use rm -r)`); continue; }
    await io.ctx.fs.trash(info.path);
    if (opts.v) io.out.write(`moved '${typed}' to Trash\n`);
  }
  return status;
}

async function rmdir(io) {
  if (!io.args.length) throw new CmdError('missing folder name', 2);
  let status = 0;
  for (const typed of io.args) {
    const path = resolve(io.scope.cwd, typed);
    const info = await stat(io.ctx, path);
    const why = !info ? 'No such file or directory' : info.type !== 'dir' ? 'Not a directory' : path === '/' ? 'It is your home folder' : info.items ? 'Directory not empty' : null;
    if (why) {
      io.err(`rmdir: failed to remove '${typed}': ${why}`);
      status = 1;
    } else await io.ctx.fs.trash(info.path);
  }
  return status;
}

// ---------------------------------------------------------------- moving and copying

/** Splits "src... dest" and works out where each source lands. */
async function transfer(io, rest, verb, each) {
  if (rest.length < 2) throw new CmdError(rest.length ? `missing destination after '${rest[0]}'` : 'missing file name', 2);
  const typedDest = rest.pop();
  const destPath = resolve(io.scope.cwd, typedDest);
  const destInfo = await stat(io.ctx, destPath);
  const intoFolder = destInfo?.type === 'dir';
  if (rest.length > 1 && !intoFolder) throw new CmdError(`target '${typedDest}' is not a folder`);
  let status = 0;
  for (const typed of rest) {
    try {
      const path = resolve(io.scope.cwd, typed);
      const info = await stat(io.ctx, path);
      if (!info || typed === '') throw new CmdError(`cannot ${verb} '${typed}': No such file or directory`);
      if (typedDest.endsWith('/') && !intoFolder && !(info.type === 'dir' && !destInfo)) {
        throw new CmdError(`cannot ${verb} '${typed}' to '${typedDest}': Not a directory`);
      }
      const target = intoFolder ? join(destPath, info.name) : destPath;
      const shown = intoFolder ? under(typedDest, info.name) : typedDest;
      await each({ typed, path, info, target, shown });
    } catch (e) {
      io.err(`${io.name}: ${friendly(e)}`);
      status = 1;
    }
  }
  return status;
}

async function mv(io) {
  const { opts, rest } = flags(io.args, { bool: 'nfvi', long: { verbose: 'v', 'no-clobber': 'n', force: 'f' } });
  return transfer(io, rest, 'move', async ({ typed, path, info, target, shown }) => {
    if (path === '/') throw new CmdError('cannot move your home folder');
    if (target === path) throw new CmdError(`'${typed}' and '${shown}' are the same file`);
    if (info.type === 'dir' && isInside(target, path)) throw new CmdError(`cannot move '${typed}' into itself`);
    const old = await stat(io.ctx, target);
    if (old) {
      if (opts.n) return;
      if (old.type === 'dir' && info.type !== 'dir') throw new CmdError(`cannot overwrite folder '${shown}' with a file`);
      if (old.type === 'dir' && old.items) throw new CmdError(`cannot move to '${shown}': Directory not empty`);
      if (old.type !== 'dir' && info.type === 'dir') throw new CmdError(`cannot overwrite file '${shown}' with a folder`);
      await io.ctx.fs.trash(target); // the replaced item stays recoverable
    } else await needParent(io.ctx, target, shown);
    await io.ctx.fs.move(path, target);
    if (opts.v) io.out.write(`renamed '${typed}' -> '${shown}'\n`);
  });
}

async function cp(io) {
  const { opts, rest } = flags(io.args, { bool: 'rRnfvi', long: { recursive: 'r', verbose: 'v', 'no-clobber': 'n' } });
  const recursive = opts.r || opts.R;
  const copy = async (path, info, target, typed, shown) => {
    if (target === path) throw new CmdError(`'${typed}' and '${shown}' are the same file`);
    if (info.type === 'dir' && isInside(target, path)) throw new CmdError(`cannot copy a folder, '${typed}', into itself`);
    const old = await stat(io.ctx, target);
    if (!old) {
      await needParent(io.ctx, target, shown);
      await io.ctx.fs.copy(path, target);
    } else if (info.type === 'dir') {
      if (old.type !== 'dir') throw new CmdError(`cannot overwrite file '${shown}' with a folder`);
      for (const child of await io.ctx.fs.list(path)) await copy(child.path, child, join(target, child.name), under(typed, child.name), under(shown, child.name));
      return;
    } else {
      if (old.type === 'dir') throw new CmdError(`cannot overwrite folder '${shown}' with a file`);
      if (opts.n) return;
      await io.ctx.fs.write(target, await io.ctx.fs.readBlob(path), { snapshot: true });
    }
    if (opts.v) io.out.write(`'${typed}' -> '${shown}'\n`);
  };
  return transfer(io, rest, 'copy', async ({ typed, path, info, target, shown }) => {
    if (info.type === 'dir' && !recursive) throw new CmdError(`'${typed}' is a folder (use cp -r)`);
    await copy(path, info, target, typed, shown);
  });
}

// ---------------------------------------------------------------- finding and measuring

const globRegex = (pattern, flagsText) => new RegExp(`^${pattern.replace(/[.+^${}()|\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.')}$`, flagsText);

async function find(io) {
  const args = [...io.args];
  const starts = [];
  while (args.length && !args[0].startsWith('-')) starts.push(args.shift());
  const tests = [];
  let maxDepth = Infinity;
  let minDepth = 0;
  while (args.length) {
    const option = args.shift();
    const value = () => {
      if (!args.length) throw new CmdError(`missing value after ${option}`, 2);
      return args.shift();
    };
    if (option === '-name' || option === '-iname') {
      let re;
      const pattern = value();
      try { re = globRegex(pattern, option === '-iname' ? 'iu' : 'u'); } catch { throw new CmdError(`invalid pattern '${pattern}'`, 2); }
      tests.push((e) => re.test(e.name));
    } else if (option === '-type') {
      const kind = value();
      if (kind !== 'f' && kind !== 'd') throw new CmdError(`-type takes f (files) or d (folders), not '${kind}'`, 2);
      tests.push((e) => (e.type === 'dir') === (kind === 'd'));
    } else if (option === '-size') {
      const spec = /^([+-]?)(\d+)([ckM]?)$/.exec(value());
      if (!spec) throw new CmdError('-size takes a number such as +10k or -1M', 2);
      const bytes = Number(spec[2]) * { '': 1, c: 1, k: 1024, M: 1048576 }[spec[3]];
      tests.push((e) => e.type === 'file' && (spec[1] === '+' ? e.size > bytes : spec[1] === '-' ? e.size < bytes : e.size === bytes));
    } else if (option === '-empty') tests.push((e) => (e.type === 'dir' ? !e.items : !e.size));
    else if (option === '-maxdepth') maxDepth = count(value(), 'depth');
    else if (option === '-mindepth') minDepth = count(value(), 'depth');
    else if (option === '-print') continue;
    else if (option.startsWith('-')) throw new CmdError(`unknown option ${option}`, 2);
    else throw new CmdError(`paths must come before options: '${option}' (quote patterns: -name '*.txt')`, 2);
  }
  if (!starts.length) starts.push('.');
  const map = await children(io.ctx);
  let status = 0;
  for (const typed of starts) {
    const info = await stat(io.ctx, resolve(io.scope.cwd, typed));
    if (!info) {
      io.err(`find: '${typed}': No such file or directory`);
      status = 1;
      continue;
    }
    const check = (e, shown, depth) => {
      if (depth < minDepth || !tests.every((t) => t(e))) return;
      io.out.link(shown, { path: e.path, type: e.type }, nameClass(e));
      io.out.write('\n');
    };
    check(info, typed, 0);
    if (info.type === 'dir') walk(map, info.path, (e, rel, depth) => check(e, under(typed, rel), depth), '', 1, maxDepth);
  }
  return status;
}

async function du(io) {
  const { opts, rest } = flags(io.args, { bool: 'abchs', long: { all: 'a', bytes: 'b', total: 'c', 'human-readable': 'h', summarize: 's' } });
  const starts = rest.length ? rest : ['.'];
  const map = await children(io.ctx);
  const size = (bytes) => (opts.b ? String(bytes) : human(bytes)).padEnd(9);
  let total = 0;
  let status = 0;
  const line = (bytes, shown, e) => {
    io.out.write(`${size(bytes)}  `);
    link(io, shown, e);
    io.out.write('\n');
  };
  for (const typed of starts) {
    const info = await stat(io.ctx, resolve(io.scope.cwd, typed));
    if (!info) {
      io.err(`du: cannot access '${typed}': No such file or directory`);
      status = 1;
      continue;
    }
    const measure = (e, shown) => {
      if (e.type !== 'dir') return e.size;
      let sum = 0;
      for (const child of map.get(e.path) || []) {
        const name = under(shown, child.name);
        const bytes = measure(child, name);
        if (!opts.s && (child.type === 'dir' || opts.a)) line(bytes, name, child);
        sum += bytes;
      }
      return sum;
    };
    const bytes = measure(info, typed);
    line(bytes, typed, info);
    total += bytes;
  }
  if (opts.c) io.out.write(`${size(total)}  total\n`);
  return status;
}

// ---------------------------------------------------------------- leaving the OS

async function download(io) {
  if (!io.args.length) throw new CmdError('missing file name', 2);
  let status = 0;
  for (const typed of io.args) {
    try {
      const info = await must(io, typed);
      if (info.type === 'file') {
        const a = Object.assign(document.createElement('a'), { href: io.ctx.fs.url(info.path, { download: true }), download: info.name });
        document.body.append(a);
        a.click();
        a.remove();
        io.out.write(`Downloading ${info.name} (${human(info.size)})\n`);
        continue;
      }
      const name = info.name || 'home';
      const { createZip } = await import('/apps/files/lib/zip.js');
      const entries = [{ name: `${name}/`, dir: true, modified: info.modified }];
      for (const e of await io.ctx.fs.all()) {
        if (e.path === info.path || !isInside(e.path, info.path)) continue;
        const inZip = `${name}/${e.path.slice(info.path === '/' ? 1 : info.path.length + 1)}`;
        entries.push(e.type === 'dir' ? { name: inZip, dir: true, modified: e.modified } : { name: inZip, data: await io.ctx.fs.readBytes(e.path), modified: e.modified });
      }
      downloadBlob(`${name}.zip`, await createZip(entries), 'application/zip');
      io.out.write(`Downloading ${name}.zip (${plural(entries.length - 1, 'item')})\n`);
    } catch (e) {
      io.err(`download: ${friendly(e)}`);
      status = 1;
    }
  }
  return status;
}

// ---------------------------------------------------------------- zip archives (Files' own reader and writer)

const zipLib = () => import('/apps/files/lib/zip.js');

async function zipCmd(io) {
  const { rest } = flags(io.args, { bool: 'rq' });
  if (rest.length < 2) throw new CmdError('usage: zip archive.zip file-or-folder...', 2);
  const [typed, ...sources] = rest;
  const target = resolve(io.scope.cwd, /\.zip$/i.test(typed) ? typed : `${typed}.zip`);
  await needParent(io.ctx, target, typed);
  const entries = [];
  let everything = null;
  for (const source of sources) {
    const info = await must(io, source);
    if (info.path === target) continue;
    const name = info.name || 'home';
    if (info.type === 'file') {
      entries.push({ name, data: await io.ctx.fs.readBytes(info.path), modified: info.modified });
      continue;
    }
    everything ||= await io.ctx.fs.all();
    entries.push({ name: `${name}/`, dir: true, modified: info.modified });
    for (const e of everything) {
      if (e.path === info.path || e.path === target || !isInside(e.path, info.path)) continue;
      const inZip = `${name}/${e.path.slice(info.path === '/' ? 1 : info.path.length + 1)}`;
      entries.push(e.type === 'dir' ? { name: inZip, dir: true, modified: e.modified } : { name: inZip, data: await io.ctx.fs.readBytes(e.path), modified: e.modified });
    }
  }
  const { createZip } = await zipLib();
  const info = await io.ctx.fs.write(target, await createZip(entries), { snapshot: true });
  io.out.write(`Added ${plural(entries.length, 'item')} to `);
  io.out.link(info.name, { path: info.path, type: 'file' });
  io.out.write(` (${human(info.size)})\n`);
}

async function unzip(io) {
  const { opts, rest } = flags(io.args, { bool: 'olq', value: 'd' });
  if (!rest.length) throw new CmdError('usage: unzip archive.zip [-d folder]  (-l lists, -o replaces)', 2);
  const info = await must(io, rest[0]);
  if (info.type !== 'file') throw new CmdError(`${rest[0]}: Is a directory`);
  const { readZip } = await zipLib();
  const entries = readZip(await io.ctx.fs.readBytes(info.path));
  if (opts.l) {
    for (const e of entries) io.out.write(`${String(e.dir ? '' : e.size).padStart(9)}  ${e.name}\n`);
    io.out.write(`${plural(entries.length, 'item')}\n`);
    return;
  }
  if (entries.reduce((n, e) => n + e.size, 0) > 256 * 1024 * 1024) throw new CmdError('the archive holds more than 256 MB');
  const folder = resolve(io.scope.cwd, opts.d ?? '.');
  if (opts.d !== undefined) await io.ctx.fs.mkdir(folder);
  let written = 0;
  let status = 0;
  for (const entry of entries) {
    if (io.signal.aborted) break;
    // Names from the archive never climb out of the folder.
    const parts = entry.name.replace(/\\/g, '/').split('/').map((s) => s.replace(/[\x00-\x1f]/g, '').slice(0, 180)).filter((s) => s && s !== '.' && s !== '..');
    if (!parts.length) continue;
    const path = parts.reduce(join, folder);
    try {
      if (entry.dir) await io.ctx.fs.mkdir(path);
      else {
        if (!opts.o && (await io.ctx.fs.exists(path))) {
          io.err(`unzip: ${parts.join('/')} exists already (-o replaces it)`);
          status = 1;
          continue;
        }
        await io.ctx.fs.write(path, await entry.read(), { snapshot: true });
        written++;
      }
    } catch (e) {
      io.err(`unzip: ${parts.join('/')}: ${friendly(e)}`);
      status = 1;
    }
  }
  io.out.write(`Extracted ${plural(written, 'file')}\n`);
  return status;
}

// ---------------------------------------------------------------- Trash

async function trashCmd(io) {
  if (io.args.length && io.args[0] !== 'list') throw new CmdError("usage: trash  (then 'restore <name>' to bring one back)", 2);
  const items = await io.ctx.fs.listTrash();
  if (!items.length) return void io.out.write('Trash is empty.\n');
  for (const e of items) io.out.write(`${stamp(e.trashedAt)}  ${e.name}${e.type === 'dir' ? '/' : ''}  (from ${e.trashedFrom})\n`);
}

async function restore(io) {
  if (!io.args.length) throw new CmdError("which one? 'trash' lists what can be restored", 2);
  let status = 0;
  for (const typed of io.args) {
    const items = await io.ctx.fs.listTrash(); // newest first
    const wanted = typed.replace(/\/+$/, '');
    const hit = items.find((e) => e.name === wanted) || items.find((e) => join(e.trashedFrom, e.name) === resolve(io.scope.cwd, wanted));
    if (!hit) {
      io.err(`restore: '${typed}' is not in the Trash`);
      status = 1;
      continue;
    }
    const back = await io.ctx.fs.restore(hit.id);
    io.out.write('Restored to ');
    io.out.link(back.path, { path: back.path, type: back.type }, nameClass(back));
    io.out.write('\n');
  }
  return status;
}

export const fileCommands = { pwd, cd, ls, tree, cat, stat: statCmd, touch, mkdir, rm, rmdir, mv, cp, find, du, download, zip: zipCmd, unzip, trash: trashCmd, restore };
