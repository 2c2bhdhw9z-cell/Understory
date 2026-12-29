// Tab completion for command names, paths, variables and the fixed words of a few commands.
import { resolve } from './paths.js';
import { ACCENTS } from '/core/state.js';
import { MAN } from '../commands/man.js';

/** The word ending at the cursor: where it starts, its text without quotes, and the words before it. */
export function wordAt(text, cursor) {
  let words = [];
  let start = -1;
  let value = '';
  let quote = null;
  let redirect = false;
  const finish = () => {
    if (start >= 0) {
      if (redirect) redirect = false;
      else words.push(value);
    }
    start = -1;
    value = '';
  };
  for (let i = 0; i < cursor; i++) {
    const c = text[i];
    if (quote) {
      if (c === quote) quote = null;
      else if (quote === '"' && c === '\\' && i + 1 < cursor) value += text[++i];
      else value += c;
    } else if (c === ' ' || c === '\t') finish();
    else if (c === '|' || c === ';' || c === '&') {
      finish();
      words = [];
      redirect = false;
    } else if (c === '>' || c === '<') {
      finish();
      redirect = true;
    } else if (c === '$' && text[i + 1] === '(') {
      words = [];
      start = -1;
      value = '';
      i++;
    } else {
      if (start < 0) start = i;
      if (c === '"' || c === "'") quote = c;
      else if (c === '\\' && i + 1 < cursor) value += text[++i];
      else value += c;
    }
  }
  return { start: start < 0 ? cursor : start, value, words: words.filter((w) => !/^[A-Za-z_]\w*=/.test(w)), redirect };
}

const escape = (value) => value.replace(/[\s'"\\$`|&;<>()*?[\]#!]/g, '\\$&');

const SUBCOMMANDS = { task: ['add', 'list', 'done', 'undone'], note: ['new', 'list', 'show', 'append', 'open'], remind: ['list', 'cancel'] };

/**
 * { text, cursor } -> { start, insert } to replace [start, cursor], and/or { choices } to show.
 */
export async function complete({ text, cursor, scope, ctx, commands }) {
  const word = wordAt(text, cursor);
  const quote = text[word.start] === '"' || text[word.start] === "'" ? text[word.start] : '';
  const { value } = word;
  const command = word.words[0];
  const plain = (names, end = ' ') => names.map((n) => ({ value: n, label: n, end }));
  let candidates;
  let raw = false; // insert as is, without escaping

  if (value.startsWith('$') && quote !== "'") {
    raw = true;
    candidates = plain([...new Set(['HOME', 'PWD', 'OLDPWD', 'USER', 'SHELL', 'HOSTNAME', 'RANDOM', ...Object.keys(scope.env), ...Object.keys(scope.vars)])].map((n) => `$${n}`), '');
  } else if (!word.words.length && !word.redirect && !value.includes('/') && !value.startsWith('~')) {
    candidates = plain([...new Set([...Object.keys(commands), ...Object.keys(scope.aliases), 'for', 'while', 'if'])].filter((n) => !/^[.[]/.test(n)));
  } else if (!word.redirect && ['man', 'help', 'which', 'type'].includes(command)) {
    candidates = plain([...Object.keys(MAN), ...(command === 'man' ? ['syntax', 'keys'] : [])]);
  } else if (!word.redirect && command === 'theme') candidates = plain(['dusk', 'mist', 'auto']);
  else if (!word.redirect && command === 'accent') candidates = plain(Object.keys(ACCENTS));
  else if (!word.redirect && SUBCOMMANDS[command] && word.words.length === 1) candidates = plain(SUBCOMMANDS[command]);
  else {
    if (value === '~' || value === '..') return { start: word.start, insert: `${quote}${value}/` };
    const slash = value.lastIndexOf('/');
    const folder = value.slice(0, slash + 1);
    const base = value.slice(slash + 1);
    const entries = await ctx.fs.list(folder ? resolve(scope.cwd, folder) : scope.cwd).catch(() => []);
    const foldersOnly = !word.redirect && ['cd', 'rmdir'].includes(command);
    candidates = entries
      .filter((e) => (!foldersOnly || e.type === 'dir') && (base.startsWith('.') || !e.name.startsWith('.')))
      .map((e) => ({ value: folder + e.name + (e.type === 'dir' ? '/' : ''), label: e.name + (e.type === 'dir' ? '/' : ''), end: e.type === 'dir' ? '' : ' ' }));
    if (!word.redirect && command === 'open' && !folder) {
      candidates.push(...plain(ctx.apps().filter((a) => !a.hidden && !entries.some((e) => e.name === a.id)).map((a) => a.id)));
    }
  }

  let found = candidates.filter((c) => c.value.startsWith(value));
  if (!found.length) found = candidates.filter((c) => c.value.toLowerCase().startsWith(value.toLowerCase()));
  if (!found.length) return {};

  const written = (v) => {
    if (raw) return `${quote}${v}`;
    if (quote === '"') return `"${v.replace(/["\\$`]/g, '\\$&')}`;
    if (quote === "'") return `'${v}`;
    return v.startsWith('~/') ? `~/${escape(v.slice(2))}` : escape(v);
  };
  if (found.length === 1) {
    const [only] = found;
    const close = only.end === ' ' && quote && !raw ? quote : '';
    return { start: word.start, insert: written(only.value) + close + only.end };
  }
  let common = found[0].value;
  for (const c of found) while (!c.value.toLowerCase().startsWith(common.toLowerCase())) common = common.slice(0, -1);
  if (common.length > value.length) return { start: word.start, insert: written(common) };
  return { choices: found.map((c) => c.label).sort((a, b) => a.localeCompare(b)) };
}
