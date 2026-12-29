// Shell built-ins (variables, scripts, history, help) and facts about the system.
import { ACCENTS } from '/core/state.js';
import { isName } from '../shell/parse.js';
import { evaluate } from './calc.js';
import { MAN, GROUPS, SYNTAX, KEYS } from './man.js';
import { resolve } from '../shell/paths.js';
import { CmdError, Exit, Break, Continue, must, stat, readText, lines, count, human, plural } from './util.js';

const quoted = (value) => `'${String(value).replace(/'/g, `'\\''`)}'`;
const sorted = (object) => Object.keys(object).sort((a, b) => a.localeCompare(b));

// ---------------------------------------------------------------- help

function printManual(io, name) {
  if (name === 'syntax') return void io.out.write(`${SYNTAX}\n`);
  if (name === 'keys') return void io.out.write(`${KEYS}\n`);
  if (!Object.hasOwn(MAN, name)) {
    if (Object.hasOwn(io.scope.aliases, name)) return void io.out.write(`${name} is an alias for ${quoted(io.scope.aliases[name])}\n`);
    throw new CmdError(`no manual entry for ${name}`);
  }
  const page = MAN[name];
  const head = (text) => { io.out.span(text, 'terminal-head'); io.out.write('\n'); };
  const body = (text) => io.out.write(`${text.split('\n').map((l) => `    ${l}`).join('\n')}\n`);
  head('NAME');
  body(`${name} - ${page.summary}`);
  head('SYNOPSIS');
  body(page.synopsis);
  head('DESCRIPTION');
  body(page.description);
  if (page.examples.length) {
    head('EXAMPLES');
    for (const example of page.examples) {
      io.out.write('    ');
      io.out.link(example, { fill: example }, 'terminal-example');
      io.out.write('\n');
    }
  }
}

function man(io) {
  if (!io.args.length) throw new CmdError("which command? For example: man ls ('help' lists them all)", 2);
  printManual(io, io.args[0]);
}

function help(io) {
  if (io.args.length) return printManual(io, io.args[0]);
  for (const [group, names] of GROUPS) {
    io.out.span(group.padEnd(9), 'terminal-head');
    for (const name of names) {
      io.out.link(name, { run: `man ${name}` }, 'terminal-command');
      io.out.write(' ');
    }
    io.out.write('\n');
  }
  io.out.write(`\nClick a name, or type "man <name>", to read how it works.\n\n${SYNTAX}\n\n${KEYS}\n`);
}

// ---------------------------------------------------------------- variables, aliases, history

function history(io) {
  if (io.args[0] === '-c') return void io.shell.clearHistory();
  const all = io.shell.history;
  const from = io.args.length ? Math.max(0, all.length - count(io.args[0])) : 0;
  io.out.write(all.slice(from).map((line, i) => `${String(from + i + 1).padStart(5)}  ${line}\n`).join(''));
}

function alias(io) {
  const { aliases } = io.scope;
  const show = (name) => io.out.write(`alias ${name}=${quoted(aliases[name])}\n`);
  if (!io.args.length) return void sorted(aliases).forEach(show);
  let status = 0;
  for (const arg of io.args) {
    const eq = arg.indexOf('=');
    if (eq < 0) {
      if (Object.hasOwn(aliases, arg)) show(arg);
      else {
        io.err(`alias: ${arg}: not found`);
        status = 1;
      }
      continue;
    }
    const name = arg.slice(0, eq);
    if (!/^[^\s'"\\$=/|&;<>`]+$/.test(name) || name === '__proto__') throw new CmdError(`'${name}' is not a usable alias name`);
    aliases[name] = arg.slice(eq + 1);
  }
  io.shell.persist();
  return status;
}

function unalias(io) {
  const { aliases } = io.scope;
  if (!io.args.length) throw new CmdError('usage: unalias name... (or -a)', 2);
  let status = 0;
  for (const name of io.args[0] === '-a' ? Object.keys(aliases) : io.args) {
    if (Object.hasOwn(aliases, name)) delete aliases[name];
    else {
      io.err(`unalias: ${name}: not found`);
      status = 1;
    }
  }
  io.shell.persist();
  return status;
}

function exportCmd(io) {
  const { env, vars } = io.scope;
  if (!io.args.length) return void sorted(env).forEach((name) => io.out.write(`export ${name}=${quoted(env[name])}\n`));
  for (const arg of io.args) {
    const eq = arg.indexOf('=');
    const name = eq < 0 ? arg : arg.slice(0, eq);
    if (!isName(name) || name === '__proto__') throw new CmdError(`'${name}' is not a valid variable name`);
    if (eq >= 0) env[name] = arg.slice(eq + 1);
    else if (Object.hasOwn(vars, name)) env[name] = vars[name];
    else if (!Object.hasOwn(env, name)) env[name] = '';
    delete vars[name];
  }
  io.shell.persist();
}

function unset(io) {
  for (const name of io.args) {
    delete io.scope.vars[name];
    delete io.scope.env[name];
  }
  io.shell.persist();
}

function env(io) {
  const all = { HOME: '/', PWD: io.scope.cwd, SHELL: '/bin/sh', USER: io.ctx.user.username, ...io.scope.env };
  io.out.write(sorted(all).map((k) => `${k}=${all[k]}\n`).join(''));
}

function which(io) {
  if (!io.args.length) throw new CmdError('usage: which name...', 2);
  let status = 0;
  for (const name of io.args) {
    if (Object.hasOwn(io.scope.aliases, name)) io.out.write(`${name} is an alias for ${quoted(io.scope.aliases[name])}\n`);
    else if (Object.hasOwn(io.shell.commands, name)) io.out.write(`${name} is built into the shell\n`);
    else {
      io.err(`${io.name}: ${name} not found`);
      status = 1;
    }
  }
  return status;
}

// ---------------------------------------------------------------- scripts

async function script(io, file) {
  const info = await must(io, file);
  return readText(io.ctx, info.path, file);
}

async function sh(io) {
  const [file, ...args] = io.args;
  if (!file && io.stdin === null) throw new CmdError('usage: sh script.sh [args...]', 2);
  const text = file ? await script(io, file) : io.stdin;
  const scope = io.scope.fork({ args, name: file || 'sh', depth: io.scope.depth + 1, errexit: false });
  return io.shell.runScript(text, scope, { ...io, stdin: null }, file || 'sh');
}

async function source(io) {
  const [file, ...args] = io.args;
  if (!file) throw new CmdError(`usage: ${io.name} script.sh`, 2);
  const text = await script(io, file);
  const { scope } = io;
  const before = { args: scope.args, depth: scope.depth, errexit: scope.errexit };
  Object.assign(scope, { args: args.length ? args : scope.args, depth: scope.depth + 1 });
  try {
    return await io.shell.runScript(text, scope, { ...io, stdin: null }, file);
  } finally {
    Object.assign(scope, before);
  }
}

function set(io) {
  for (const arg of io.args) {
    if (arg === '-e') io.scope.errexit = true;
    else if (arg === '+e') io.scope.errexit = false;
    else throw new CmdError(`only -e and +e are supported, not '${arg}'`, 2);
  }
}

async function sleep(io) {
  const m = /^(\d+(?:\.\d+)?|\.\d+)([smh]?)$/.exec(io.args[0] || '');
  if (!m) throw new CmdError('usage: sleep seconds (2, 0.5, 30s, 1m)', 2);
  const ms = Math.min(3_600_000, Number(m[1]) * { '': 1000, s: 1000, m: 60_000, h: 3_600_000 }[m[2]]);
  await new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    io.signal.addEventListener('abort', () => { clearTimeout(timer); resolve(); }, { once: true });
  });
  return io.signal.aborted ? 130 : 0;
}

const exit = (io) => { throw new Exit(io.args.length ? count(io.args[0]) % 256 : io.scope.status); };

function fontsize(io) {
  const now = io.term.fontSize();
  const [arg] = io.args;
  if (arg === undefined) return void io.out.write(`Text size ${now} px\n`);
  const next = arg === '+' ? now + 1 : arg === '-' ? now - 1 : arg === 'reset' ? 14 : /^\d+$/.test(arg) ? Number(arg) : null;
  if (next === null) throw new CmdError('usage: fontsize [+ | - | number | reset]', 2);
  io.out.write(`Text size ${io.term.fontSize(next)} px\n`);
}

// ---------------------------------------------------------------- conditions and loops

const NUMERIC = { '-eq': (a, b) => a === b, '-ne': (a, b) => a !== b, '-lt': (a, b) => a < b, '-le': (a, b) => a <= b, '-gt': (a, b) => a > b, '-ge': (a, b) => a >= b };
const whole = (s) => {
  if (!/^\s*-?\d+\s*$/.test(s)) throw new CmdError(`'${s}' is not a whole number`, 2);
  return Number(s);
};

async function condition(io, a) {
  if (!a.length) return false;
  if (a[0] === '!' && a.length > 1) return !(await condition(io, a.slice(1)));
  if (a.length === 1) return a[0] !== '';
  if (a.length === 2) {
    const [op, x] = a;
    if (op === '-z') return x === '';
    if (op === '-n') return x !== '';
    if (!['-e', '-f', '-d', '-s'].includes(op)) throw new CmdError(`unknown test '${op}'`, 2);
    const info = x === '' ? null : await stat(io.ctx, resolve(io.scope.cwd, x));
    if (!info) return false;
    return op === '-e' || (op === '-f' && info.type === 'file') || (op === '-d' && info.type === 'dir') || (op === '-s' && (info.type === 'dir' || info.size > 0));
  }
  if (a.length === 3) {
    const [x, op, y] = a;
    if (op === '=' || op === '==') return x === y;
    if (op === '!=') return x !== y;
    if (op === '<') return x < y;
    if (op === '>') return x > y;
    if (Object.hasOwn(NUMERIC, op)) return NUMERIC[op](whole(x), whole(y));
    throw new CmdError(`unknown test '${op}'`, 2);
  }
  throw new CmdError('too many arguments (quote words that hold spaces)', 2);
}

async function test(io) {
  const args = [...io.args];
  const closing = { '[': ']', '[[': ']]' }[io.name];
  if (closing && args.pop() !== closing) throw new CmdError(`missing '${closing}' (leave a space before it)`, 2);
  return (await condition(io, args)) ? 0 : 1;
}

const breakLoop = () => { throw new Break(); };
const continueLoop = () => { throw new Continue(); };

/** xargs [-n N] [-I {}] command...: the words piped in become arguments. */
async function xargs(io) {
  const args = [...io.args];
  let per = Infinity;
  let mark = null;
  while (args[0] === '-n' || args[0] === '-I') {
    const option = args.shift();
    if (!args.length) throw new CmdError(`option ${option} needs a value`, 2);
    if (option === '-n') per = count(args.shift()) || 1;
    else mark = args.shift();
  }
  const command = args.length ? args : ['echo'];
  const input = io.stdin ?? '';
  let status = 0;
  const call = async (words) => {
    if (io.signal.aborted) return;
    status = (await io.shell.invoke(words, io.scope, { ...io, stdin: null })) || status;
  };
  if (mark) {
    for (const line of lines(input)) if (line.trim()) await call(command.map((a) => a.split(mark).join(line)));
    return status;
  }
  const words = input.split(/\s+/).filter(Boolean);
  for (let i = 0; i < words.length; i += per) await call([...command, ...words.slice(i, i + per)]);
  return status;
}

// ---------------------------------------------------------------- time

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const two = (n) => String(n).padStart(2, '0');

function formatDate(d, format, utc) {
  const get = (part) => d[`get${utc ? 'UTC' : ''}${part}`]();
  const year = get('FullYear');
  const month = get('Month');
  const day = get('Date');
  const zone = () => (utc ? 'UTC' : new Intl.DateTimeFormat('en-US', { timeZoneName: 'short' }).formatToParts(d).find((p) => p.type === 'timeZoneName')?.value || '');
  const values = {
    Y: () => year, y: () => two(year % 100), m: () => two(month + 1), d: () => two(day), e: () => String(day).padStart(2),
    H: () => two(get('Hours')), I: () => two(get('Hours') % 12 || 12), M: () => two(get('Minutes')), S: () => two(get('Seconds')),
    p: () => (get('Hours') < 12 ? 'AM' : 'PM'),
    A: () => WEEKDAYS[get('Day')], a: () => WEEKDAYS[get('Day')].slice(0, 3), B: () => MONTHS[month], b: () => MONTHS[month].slice(0, 3),
    j: () => String(Math.round((Date.UTC(year, month, day) - Date.UTC(year, 0, 1)) / 86_400_000) + 1).padStart(3, '0'),
    F: () => `${year}-${two(month + 1)}-${two(day)}`, T: () => `${two(get('Hours'))}:${two(get('Minutes'))}:${two(get('Seconds'))}`,
    R: () => `${two(get('Hours'))}:${two(get('Minutes'))}`, s: () => Math.floor(d / 1000), Z: zone, n: () => '\n', t: () => '\t', '%': () => '%',
  };
  return format.replace(/%([a-zA-Z%])/g, (all, key) => (Object.hasOwn(values, key) ? values[key]() : all));
}

function date(io) {
  let utc = false;
  let format = '%a %d %b %Y %H:%M:%S %Z';
  for (const arg of io.args) {
    if (arg === '-u') utc = true;
    else if (arg === '-I') format = '%F';
    else if (arg.startsWith('+')) format = arg.slice(1);
    else throw new CmdError(`unknown argument '${arg}' (formats start with +)`, 2);
  }
  io.out.write(`${formatDate(new Date(), format, utc)}\n`);
}

/** 0 = Sunday, following the browser's language where it says. */
function weekStart() {
  try {
    const locale = new Intl.Locale(navigator.language);
    const info = locale.getWeekInfo?.() ?? locale.weekInfo;
    return info ? info.firstDay % 7 : 1;
  } catch {
    return 1;
  }
}

/** A month as 8 rows of cells, each row 20 characters wide. */
function monthRows(year, month, first, title) {
  const rows = [[{ text: title.padStart(Math.floor((20 + title.length) / 2)).padEnd(20), head: true }]];
  rows.push([{ text: Array.from({ length: 7 }, (_, i) => WEEKDAYS[(first + i) % 7].slice(0, 2)).join(' '), muted: true }]);
  const lead = (new Date(year, month, 1).getDay() - first + 7) % 7;
  const days = new Date(year, month + 1, 0).getDate();
  const today = new Date();
  for (let week = 0; week < 6; week++) {
    const cells = [];
    for (let column = 0; column < 7; column++) {
      const day = week * 7 + column - lead + 1;
      if (column) cells.push({ text: ' ' });
      const inside = day >= 1 && day <= days;
      cells.push({ text: inside ? String(day).padStart(2) : '  ', today: inside && year === today.getFullYear() && month === today.getMonth() && day === today.getDate() });
    }
    rows.push(cells);
  }
  return rows;
}

function cal(io) {
  const now = new Date();
  const monthOf = (s) => {
    if (/^\d{1,2}$/.test(s) && s >= 1 && s <= 12) return Number(s) - 1;
    const i = MONTHS.findIndex((m) => s.length >= 3 && m.toLowerCase().startsWith(s.toLowerCase()));
    if (i < 0) throw new CmdError(`'${s}' is not a month`, 2);
    return i;
  };
  const yearOf = (s) => {
    if (!/^\d{4}$/.test(s)) throw new CmdError(`'${s}' is not a year (four digits)`, 2);
    return Number(s);
  };
  const [a, b, ...more] = io.args;
  if (more.length) throw new CmdError('usage: cal [month] [year]', 2);
  const first = weekStart();
  const print = (cells) => {
    for (const c of cells) {
      if (c.today) io.out.span(c.text, 'terminal-today');
      else if (c.head) io.out.span(c.text, 'terminal-head');
      else if (c.muted) io.out.span(c.text, 'terminal-muted');
      else io.out.write(c.text);
    }
  };
  if (a !== undefined && b === undefined && /^\d{4}$/.test(a)) {
    const year = Number(a);
    io.out.write(`${' '.repeat(30)}${year}\n\n`);
    for (let row = 0; row < 12; row += 3) {
      const months = [0, 1, 2].map((i) => monthRows(year, row + i, first, MONTHS[row + i]));
      for (let line = 0; line < 8; line++) {
        months.forEach((m, i) => {
          if (i) io.out.write('   ');
          print(m[line]);
        });
        io.out.write('\n');
      }
    }
    return;
  }
  const month = a === undefined ? now.getMonth() : monthOf(a);
  const year = b === undefined ? now.getFullYear() : yearOf(b);
  const rows = monthRows(year, month, first, `${MONTHS[month]} ${year}`);
  while (rows.at(-1).every((c) => !c.text.trim())) rows.pop();
  for (const row of rows) {
    print(row);
    io.out.write('\n');
  }
}

// ---------------------------------------------------------------- about this computer

function duration(seconds) {
  const s = Math.floor(seconds);
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (d) return `${plural(d, 'day')}, ${h} h ${m} min`;
  if (h) return `${h} h ${m} min`;
  return m ? `${m} min ${s % 60} s` : `${s} s`;
}

const whoami = (io) => { io.out.write(`${io.ctx.user.username}\n`); };
const hostname = (io) => { io.out.write('understory\n'); };

async function uptime(io) {
  const health = await io.ctx.api.get('/api/health');
  io.out.write(`Server up ${duration(health.uptime)}, this page open ${duration(performance.now() / 1000)}, ${plural(health.users, 'account')}\n`);
}

const ART = [
  ['      _.---._       ', 'terminal-cap'],
  ["    .'  o    '.     ", 'terminal-cap'],
  ['   /     o   o \\    ', 'terminal-cap'],
  ['  (_____________)   ', 'terminal-cap'],
  ['       |   |        ', 'terminal-stem'],
  ['       |   |        ', 'terminal-stem'],
  ['      /     \\       ', 'terminal-stem'],
  [',;,;,;;,;,;;,;,;;,  ', 'terminal-ground'],
];
const SEASONS = [
  ['winter', 'the forest floor is resting'], ['spring', 'fiddleheads are unrolling'],
  ['summer', 'the canopy keeps the shade'], ['autumn', 'mushrooms are coming up'],
];

async function moss(io) {
  const [usage, health] = await Promise.all([io.ctx.fs.usage(), io.ctx.api.get('/api/health')]);
  const theme = { light: 'Mist', auto: 'Auto' }[io.ctx.settings.get('theme', 'dark')] || 'Dusk';
  const [season, note] = SEASONS[Math.floor(((new Date().getMonth() + 1) % 12) / 3)];
  const who = `${io.ctx.user.username}@understory`;
  const info = [
    [who],
    ['-'.repeat(who.length)],
    ['OS', 'Understory, in your browser'],
    ['Shell', `sh with ${Object.keys(io.shell.commands).length} commands`],
    ['Uptime', duration(health.uptime)],
    ['Theme', `${theme} with ${io.ctx.settings.get('accent', 'moss')} accent`],
    ['Apps', `${io.ctx.apps().filter((a) => !a.hidden).length} installed`],
    ['Files', `${plural(usage.files, 'file')}, ${plural(usage.folders, 'folder')}, ${human(usage.bytes)}`],
    ['Screen', `${window.innerWidth} x ${window.innerHeight}`],
    ['Season', `${season}: ${note}`],
  ];
  for (let i = 0; i < Math.max(ART.length, info.length); i++) {
    const [art, cls] = ART[i] || [' '.repeat(20), ''];
    io.out.span(art, cls);
    const [key, value] = info[i] || [''];
    if (value === undefined) io.out.span(key, i ? 'terminal-muted' : 'terminal-head');
    else {
      io.out.span(key.padEnd(8), 'terminal-key');
      io.out.write(value);
    }
    io.out.write('\n');
  }
}

async function calc(io) {
  const text = (io.args.length ? io.args.join(' ') : io.stdin || '').trim();
  if (!text) throw new CmdError('usage: calc expression, for example calc (2 + 3) * 4', 2);
  const { convert } = await import('/core/shell-calc.js').catch(() => ({}));
  const unit = convert?.(text);
  if (unit) return void io.out.write(`${unit.from} = ${unit.display}\n`);
  try {
    io.out.write(`${evaluate(text)}\n`);
  } catch (e) {
    throw new CmdError(e.message);
  }
}

async function js(io) {
  const code = io.args.join(' ');
  if (!code) throw new CmdError('usage: js code, for example js [1,2,3].map(x => x * 2)', 2);
  const { logs, result, error } = await io.shell.sandbox().run(code, { signal: io.signal });
  for (const line of logs) io.out.write(`${line}\n`);
  if (error) throw new CmdError(error);
  if (result !== undefined) io.out.write(`${result}\n`);
}

// ---------------------------------------------------------------- appearance

const THEMES = { dusk: 'dark', mist: 'light', auto: 'auto', dark: 'dark', light: 'light' };

async function theme(io) {
  const [name] = io.args;
  if (!name) {
    const current = { dark: 'dusk', light: 'mist', auto: 'auto' }[io.ctx.settings.get('theme', 'dark')];
    return void io.out.write(`The theme is ${current}. Choose dusk, mist or auto.\n`);
  }
  if (!Object.hasOwn(THEMES, name)) throw new CmdError(`unknown theme '${name}' (dusk, mist or auto)`);
  await io.ctx.settings.set('theme', THEMES[name]);
  io.out.write(`Theme set to ${name}.\n`);
}

async function accent(io) {
  const [name] = io.args;
  if (!name) {
    const current = io.ctx.settings.get('accent', 'moss');
    for (const [id, { color }] of Object.entries(ACCENTS)) {
      io.out.span('  ', 'terminal-swatch', color);
      io.out.write(' ');
      io.out.link(id, { run: `accent ${id}` }, 'terminal-command');
      io.out.write(id === current ? '  (current)\n' : '\n');
    }
    return;
  }
  if (!Object.hasOwn(ACCENTS, name)) throw new CmdError(`unknown accent '${name}' (${Object.keys(ACCENTS).join(', ')})`);
  await io.ctx.settings.set('accent', name);
  io.out.write(`Accent set to ${name}.\n`);
}

export const systemCommands = {
  help, man, history, alias, unalias, export: exportCmd, unset, env, which, type: which,
  sh, source, '.': source, set, sleep, true: () => 0, false: () => 1, clear: (io) => { io.term.clear(); }, exit, fontsize,
  test, '[': test, '[[': test, break: breakLoop, continue: continueLoop, xargs,
  date, cal, whoami, hostname, uptime, moss, calc, js, theme, accent,
};
