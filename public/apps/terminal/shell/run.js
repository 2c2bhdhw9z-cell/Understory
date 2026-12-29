// The interpreter: runs a parsed line (lists, pipes, redirects, variables, scripts).
import { parse, Incomplete } from './parse.js';
import { expandWord } from './expand.js';
import { resolve } from './paths.js';
import { commands, NOGLOB } from '../commands/index.js';
import { CmdError, Exit, Aborted, Break, Continue, friendly, stat, needParent, readText } from '../commands/util.js';
import { evaluate, looksLikeSum } from '../commands/calc.js';
import { createJsSandbox } from '../commands/js-sandbox.js';

/** Collects output for pipes, redirects and $(...). Rich output becomes plain text. */
class Capture {
  isTTY = false;
  parts = [];
  write(s) { this.parts.push(s); }
  span(s) { this.write(s); }
  link(s) { this.write(s); }
  grid(items) { this.write(items.map((i) => `${i.text}\n`).join('')); }
  get text() { return this.parts.join(''); }
}

/** What a tab or a script knows: its folder, variables, aliases and arguments. */
export class Scope {
  constructor(fields) {
    Object.assign(this, { cwd: '/', cwdId: 'root', oldpwd: '/', vars: {}, env: {}, aliases: {}, args: [], name: 'sh', depth: 0, errexit: false, status: 0, onCwd: null }, fields);
  }
  setCwd(info) {
    this.oldpwd = this.cwd;
    this.cwd = info.path;
    this.cwdId = info.id;
    this.onCwd?.();
  }
  /** A copy for a subshell: its changes stay inside it. */
  fork(extra) {
    return new Scope({ ...this, vars: { ...this.vars }, env: { ...this.env }, aliases: { ...this.aliases }, onCwd: null, ...extra });
  }
}

/** Edit distance with swapped neighbours, for "did you mean". */
function distance(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 0; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  }
  return d[a.length][b.length];
}

/** A likely typo only: whole words, and short ones must be very close. */
function closest(name, names) {
  if (!/^[a-z]{2,}$/i.test(name)) return null;
  const limit = name.length <= 4 ? 1 : 2;
  let best = null;
  let score = limit + 1;
  for (const candidate of names) {
    const d = candidate === '.' ? score : distance(name, candidate);
    if (d < score) [best, score] = [candidate, d];
  }
  return best;
}

export function createShell({ ctx, env, aliases, history, persist, clearHistory }) {
  let sandbox = null;
  const shell = {
    ctx, env, aliases, history, persist, clearHistory, commands,
    sandbox: () => (sandbox ||= createJsSandbox()),
    dispose: () => sandbox?.dispose(),
    runScript: (text, scope, io, name) => runScript(text, scope, io, name),
    invoke: (words, scope, io) => invoke(words, scope, io), // for xargs

    /** Runs a typed line. Errors are reported on the screen; resolves with the exit status. */
    async execute(list, scope, io) {
      try {
        return await runList(list, scope, io);
      } catch (e) {
        if (e instanceof Exit) {
          io.term.close();
          return e.code;
        }
        if (e instanceof Aborted) return 130;
        if (e instanceof Break || e instanceof Continue) {
          io.err(`${e instanceof Break ? 'break' : 'continue'}: only works inside a loop`);
          return 1;
        }
        io.err(`sh: ${friendly(e)}`);
        return 1;
      }
    },
  };

  const passOn = (e) => {
    if (e instanceof Exit || e instanceof Aborted || e instanceof Break || e instanceof Continue) throw e;
  };

  function lookup(scope, name) {
    switch (name) {
      case '?': return scope.status;
      case '#': return scope.args.length;
      case '@': case '*': return scope.args.join(' ');
      case '0': return scope.name;
      case 'HOME': return '/';
      case 'PWD': return scope.cwd;
      case 'OLDPWD': return scope.oldpwd;
      case 'USER': return ctx.user.username;
      case 'SHELL': return '/bin/sh';
      case 'HOSTNAME': return 'understory';
      case 'RANDOM': return Math.floor(Math.random() * 32768);
    }
    if (/^[1-9]$/.test(name)) return scope.args[name - 1] ?? '';
    if (Object.hasOwn(scope.vars, name)) return scope.vars[name];
    return Object.hasOwn(scope.env, name) ? scope.env[name] : '';
  }

  function assign(scope, name, value) {
    if (name === '__proto__') throw new CmdError(`'${name}' is not a valid variable name`);
    if (Object.hasOwn(scope.env, name)) {
      scope.env[name] = value;
      if (scope.env === env) persist();
    } else scope.vars[name] = value;
  }

  /** `condition` is the test of an if or while: failing there is not an error for `set -e`. */
  async function runList(list, scope, io, condition = false) {
    let status = 0;
    let join = ';';
    for (const item of list) {
      if (io.signal.aborted) throw new Aborted();
      const skip = (join === '&&' && status !== 0) || (join === '||' && status === 0);
      join = item.sep;
      if (skip) continue;
      status = await runPipeline(item.commands, scope, io);
      scope.status = status;
      if (scope.errexit && !condition && status && item.sep === ';') break;
    }
    return status;
  }

  async function runPipeline(stages, scope, io) {
    if (stages.length === 1) return runCommand(stages[0], scope, io);
    let input = io.stdin;
    let status = 0;
    for (const [i, stage] of stages.entries()) {
      const last = i === stages.length - 1;
      const out = last ? io.out : new Capture();
      try {
        status = await runCommand(stage, scope.fork(), { ...io, stdin: input, out });
      } catch (e) {
        if (!(e instanceof Exit)) throw e;
        status = e.code;
      }
      input = last ? null : out.text;
      if (io.signal.aborted) throw new Aborted();
    }
    return status;
  }

  async function substitute(source, scope, io) {
    if (scope.depth > 16) throw new CmdError('$( ) is nested too deeply');
    let list;
    try {
      list = parse(source, scope.aliases);
    } catch (e) {
      throw new CmdError(e instanceof Incomplete ? 'unfinished command inside $( )' : e.message);
    }
    const out = new Capture();
    try {
      await runList(list, scope.fork({ depth: scope.depth + 1 }), { ...io, out, stdin: null });
    } catch (e) {
      if (!(e instanceof Exit)) throw e;
    }
    return out.text.replace(/\n+$/, '');
  }

  /** Works out where input comes from and output goes, checking targets before anything runs. */
  async function redirections(redirs, expansion, scope, io) {
    const plan = { stdin: io.stdin, out: null, err: null, errToOut: false, outToErr: false };
    for (const r of redirs) {
      const names = await expandWord(r.target, expansion);
      if (r.op === '>&') {
        if (r.fd === 2 && names[0] === '1') plan.errToOut = true;
        else if (r.fd !== 2 && names[0] === '2') plan.outToErr = true;
        else throw new CmdError('only 2>&1 and >&2 are supported');
        continue;
      }
      if (names.length !== 1 || !names[0]) throw new CmdError('ambiguous redirect');
      const [label] = names;
      const path = label === '/dev/null' ? label : resolve(scope.cwd, label);
      if (r.op === '<') {
        plan.stdin = path === '/dev/null' ? '' : await readText(ctx, path, label);
        continue;
      }
      if (path !== '/dev/null') {
        const info = await stat(ctx, path);
        if (info?.type === 'dir') throw new CmdError(`${label}: Is a directory`);
        if (!info) {
          if (label.endsWith('/')) throw new CmdError(`${label}: No such file or directory`);
          await needParent(ctx, path, label);
        }
      }
      const target = { path, label, append: r.op === '>>' };
      if (r.op === '&>') plan.out = plan.err = target;
      else if (r.fd === 2) plan.err = target;
      else plan.out = target;
    }
    return plan;
  }

  async function writeTarget({ path, append }, text) {
    if (path === '/dev/null') return;
    if (append && (await ctx.fs.exists(path))) await ctx.fs.write(path, new Blob([await ctx.fs.readBytes(path), text]));
    else await ctx.fs.write(path, text, { snapshot: true }); // the replaced text stays as a version
  }

  /** $(( )): whole-number sums, where names mean variables. */
  function arithmetic(source, scope) {
    const filled = source.replace(/\$\{?([A-Za-z_]\w*|[0-9#?])\}?|([A-Za-z_]\w*)/g, (_, special, bare) => {
      const value = String(lookup(scope, special ?? bare)).trim();
      return /^-?\d+(\.\d+)?$/.test(value) ? `(${value})` : '0';
    });
    if (!filled.trim()) return '0';
    try {
      return String(evaluate(filled, { integer: true }));
    } catch (e) {
      throw new CmdError(`$((${source})): ${e.message}`);
    }
  }

  const expansionFor = (scope, io) => ({
    get cwd() { return scope.cwd; },
    get: (name) => lookup(scope, name),
    sub: (source) => substitute(source, scope, io),
    math: (source) => arithmetic(source, scope),
    list: (dir) => ctx.fs.list(dir).catch(() => []),
  });

  /** Runs fn with output and errors going where the redirects say, then writes those files. */
  async function redirected(redirs, expansion, scope, io, fn) {
    let plan;
    try {
      plan = await redirections(redirs, expansion, scope, io);
    } catch (e) {
      passOn(e);
      io.err(`sh: ${friendly(e)}`);
      return 1;
    }
    const outFile = plan.out && new Capture();
    const errFile = plan.err && (plan.err === plan.out ? outFile : new Capture());
    const errLine = errFile ? (text) => errFile.write(`${text}\n`) : io.err;
    const toErr = plan.outToErr && !outFile ? new Capture() : null;
    const out = outFile || toErr || io.out;
    const err = plan.errToOut && !errFile ? (text) => out.write(`${text}\n`) : errLine;
    let status = 0;
    let failed = false;
    try {
      status = await fn({ ...io, stdin: plan.stdin, out, err });
    } finally {
      if (toErr?.text) errLine(toErr.text.replace(/\n$/, ''));
      try {
        if (outFile) await writeTarget(plan.out, outFile.text);
        if (errFile && errFile !== outFile) await writeTarget(plan.err, errFile.text);
      } catch (e) {
        io.err(`sh: ${(plan.out || plan.err).label}: ${friendly(e)}`);
        failed = true;
      }
    }
    return failed ? 1 : status;
  }

  async function runCommand(cmd, scope, io) {
    if (cmd.type) return runCompound(cmd, scope, io);
    const expansion = expansionFor(scope, io);
    const words = [];
    const temporary = [];
    try {
      for (const a of cmd.assigns) {
        const value = (await expandWord(a.value, expansion, { split: false, globbing: false })).join('');
        if (cmd.words.length) temporary.push([a.name, value]);
        else assign(scope, a.name, value);
      }
      for (const word of cmd.words) words.push(...(await expandWord(word, expansion, { globbing: !(words.length && NOGLOB.has(words[0])) })));
    } catch (e) {
      passOn(e);
      io.err(`sh: ${friendly(e)}`);
      return 1;
    }
    return redirected(cmd.redirs, expansion, scope, io, async (inner) => {
      if (!words.length) return 0;
      // VAR=value command: set for this command only.
      const restore = temporary.map(([name]) => [name, Object.hasOwn(scope.vars, name), scope.vars[name]]);
      for (const [name, value] of temporary) scope.vars[name] = value;
      try {
        return await invoke(words, scope, inner);
      } finally {
        for (const [name, had, value] of restore) {
          if (had) scope.vars[name] = value;
          else delete scope.vars[name];
        }
      }
    });
  }

  /** for, while, if and { }. */
  async function runCompound(node, scope, io) {
    const expansion = expansionFor(scope, io);
    return redirected(node.redirs, expansion, scope, io, async (inner) => {
      if (node.type === '{') return runList(node.body, scope, inner);
      if (node.type === 'if') {
        for (const { test, body } of node.branches) {
          if ((await runList(test, scope, inner, true)) === 0) return runList(body, scope, inner);
        }
        return node.otherwise ? runList(node.otherwise, scope, inner) : 0;
      }
      let status = 0;
      let rounds = 0;
      const next = async () => {
        if (inner.signal.aborted) throw new Aborted();
        if (++rounds > 10_000) throw new CmdError('the loop was stopped after 10,000 rounds');
        if (rounds % 20 === 0) await new Promise((r) => setTimeout(r)); // let Ctrl+C through
      };
      /** One round; false ends the loop. */
      const body = async () => {
        try {
          status = await runList(node.body, scope, inner);
        } catch (e) {
          if (e instanceof Break) return false;
          if (!(e instanceof Continue)) throw e;
        }
        return !(scope.errexit && status);
      };
      if (node.type === 'for') {
        let values = scope.args;
        if (node.words) {
          values = [];
          for (const word of node.words) values.push(...(await expandWord(word, expansion)));
        }
        for (const value of values) {
          await next();
          assign(scope, node.name, value);
          if (!(await body())) break;
        }
      } else {
        for (;;) {
          await next();
          if ((await runList(node.test, scope, inner, true)) !== 0 || !(await body())) break;
        }
      }
      return status;
    });
  }

  async function invoke(words, scope, io) {
    const [name, ...args] = words;
    if (Object.hasOwn(commands, name)) {
      const call = name !== 'echo' && args[0] === '--help' ? ['man', [name]] : [name, args];
      try {
        return (await commands[call[0]]({ ...io, name: call[0], args: call[1], scope, shell, ctx })) ?? 0;
      } catch (e) {
        passOn(e);
        io.err(`${name}: ${friendly(e)}`);
        return e instanceof CmdError ? e.status : 1;
      }
    }
    if (name.startsWith('(') && !looksLikeSum(words.join(' '))) {
      io.err('sh: ( ) subshells are not supported; use { a; b; } or put the lines in a script');
      return 2;
    }
    if (name.includes('/') && !name.endsWith('/')) return runFile(name, args, scope, io);
    const line = words.join(' ');
    if (looksLikeSum(line)) {
      try {
        io.out.write(`${evaluate(line.replace(/^\s*=/, ''))}\n`);
        return 0;
      } catch (e) {
        io.err(`calc: ${e.message}`);
        return 1;
      }
    }
    // A file or folder name typed on its own is a common slip: say what would work.
    const info = await stat(ctx, resolve(scope.cwd, name)).catch(() => null);
    const guess = closest(name, [...Object.keys(commands), ...Object.keys(scope.aliases)]);
    let hint = guess ? `. Did you mean '${guess}'?` : " ('help' lists the commands)";
    if (info?.type === 'dir') hint = `. It is a folder: try cd ${name}`;
    else if (info) hint = `. It is a file: try cat ${name} or open ${name}`;
    io.err(`${name}: command not found${hint}`);
    return 127;
  }

  /** ./script.sh */
  async function runFile(typed, args, scope, io) {
    try {
      const info = await stat(ctx, resolve(scope.cwd, typed));
      if (!info) {
        io.err(`${typed}: No such file or directory`);
        return 127;
      }
      if (info.type === 'dir') throw new CmdError('Is a directory (use cd)', 126);
      if (!info.name.endsWith('.sh')) throw new CmdError("not a script: scripts end in .sh (use cat or open)", 126);
      const text = await readText(ctx, info.path, typed);
      return await runScript(text, scope.fork({ args, name: typed, depth: scope.depth + 1, errexit: false }), { ...io, stdin: null }, typed);
    } catch (e) {
      passOn(e);
      io.err(`${typed}: ${friendly(e)}`);
      return e instanceof CmdError ? e.status : 1;
    }
  }

  async function runScript(text, scope, io, name) {
    if (scope.depth > 8) throw new CmdError('too many scripts calling each other');
    const rows = text.replace(/^\uFEFF/, '').split(/\r?\n/);
    let pending = '';
    let status = 0;
    for (const [n, row] of rows.entries()) {
      if (io.signal.aborted) throw new Aborted();
      if (n % 20 === 19) await new Promise((r) => setTimeout(r)); // let Ctrl+C through
      pending = pending ? `${pending}\n${row}` : row;
      let list;
      try {
        list = parse(pending, scope.aliases);
      } catch (e) {
        if (e instanceof Incomplete) continue;
        throw new CmdError(`${name}: line ${n + 1}: ${e.message}`, 2);
      }
      pending = '';
      try {
        status = await runList(list, scope, io);
      } catch (e) {
        if (e instanceof Exit) return e.code;
        throw e;
      }
      if (scope.errexit && status) return status;
    }
    if (pending) throw new CmdError(`${name}: unexpected end of file (a quote or pipe is left open)`, 2);
    return status;
  }

  return shell;
}
