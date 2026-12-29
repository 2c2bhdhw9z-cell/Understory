// Tokenizer and parser for the Understory shell. Pure: no DOM, no network.

export class SyntaxErr extends Error {}
/** A quote, bracket or pipe was left open: the shell asks for another line. */
export class Incomplete extends Error {}

const BREAK = ' \t\n|&;<>';
const NAME = /[A-Za-z_][A-Za-z0-9_]*/y;
export const isName = (s) => /^[A-Za-z_][A-Za-z0-9_]*$/.test(s);
const REDIRECTS = ['>', '>>', '<', '>&', '&>'];
/** Commands that take plain words: there "don't" is a word, not an opening quote. */
export const PROSE = new Set(['task', 'note', 'remind', 'notify']);
const LETTER = /\p{L}/u;
/** Words after which another command follows. */
const OPENERS = new Set(['if', 'then', 'elif', 'else', 'while', 'do', '{']);
const CLOSERS = ['then', 'elif', 'else', 'fi', 'do', 'done', '}'];

/** Index of the ")" that closes the "$(" whose body starts at `i`. */
function closingParen(src, i) {
  for (let depth = 1; i < src.length; i++) {
    const c = src[i];
    if (c === '\\') i++;
    else if (c === "'") {
      i = src.indexOf("'", i + 1);
      if (i < 0) break;
    } else if (c === '"') {
      for (i++; i < src.length && src[i] !== '"'; i++) if (src[i] === '\\') i++;
    } else if (c === '(') depth++;
    else if (c === ')' && --depth === 0) return i;
  }
  throw new Incomplete('$(');
}

function readDollar(src, i, q) {
  const c = src[i + 1];
  if (c === '(' && src[i + 2] === '(') { // $(( arithmetic ))
    try {
      const end = closingParen(src, i + 3);
      if (src[end + 1] === ')') return [{ k: 'math', src: src.slice(i + 3, end), q }, end + 2];
    } catch (e) {
      if (!(e instanceof Incomplete)) throw e;
    }
  }
  if (c === '(') {
    const end = closingParen(src, i + 2);
    return [{ k: 'sub', src: src.slice(i + 2, end), q }, end + 1];
  }
  if (c === '{') {
    const end = src.indexOf('}', i + 2);
    if (end < 0) throw new Incomplete('${');
    const name = src.slice(i + 2, end);
    if (!isName(name) && !/^[?#@*0-9]$/.test(name)) throw new SyntaxErr(`\${${name}}: bad substitution`);
    return [{ k: 'var', name, q }, end + 1];
  }
  NAME.lastIndex = i + 1;
  const m = NAME.exec(src);
  if (m) return [{ k: 'var', name: m[0], q }, i + 1 + m[0].length];
  if (c && '?#@*0123456789'.includes(c)) return [{ k: 'var', name: c, q }, i + 2];
  return [{ k: 'lit', v: '$', q }, i + 1];
}

function readBacktick(src, i, q) {
  const end = src.indexOf('`', i + 1);
  if (end < 0) throw new Incomplete('`');
  return [{ k: 'sub', src: src.slice(i + 1, end), q }, end + 1];
}

function readWord(src, i, prose) {
  const parts = [];
  let lit = '';
  const flush = () => {
    if (lit) parts.push({ k: 'lit', v: lit, q: false });
    lit = '';
  };
  while (i < src.length && !BREAK.includes(src[i])) {
    const c = src[i];
    if (c === "'" && prose && LETTER.test(src[i - 1] || '') && LETTER.test(src[i + 1] || '')) {
      lit += c;
      i++;
    } else if (c === "'") {
      const end = src.indexOf("'", i + 1);
      if (end < 0) throw new Incomplete("'");
      flush();
      parts.push({ k: 'lit', v: src.slice(i + 1, end), q: true });
      i = end + 1;
    } else if (c === '"') {
      flush();
      let text = '';
      for (i++; ;) {
        if (i >= src.length) throw new Incomplete('"');
        const d = src[i];
        if (d === '"') break;
        if (d === '\\' && i + 1 < src.length && '"\\$`\n'.includes(src[i + 1])) {
          if (src[i + 1] !== '\n') text += src[i + 1];
          i += 2;
        } else if (d === '$' || d === '`') {
          const [part, next] = (d === '$' ? readDollar : readBacktick)(src, i, true);
          if (part.k === 'lit') text += part.v;
          else {
            if (text) parts.push({ k: 'lit', v: text, q: true });
            text = '';
            parts.push(part);
          }
          i = next;
        } else {
          text += d;
          i++;
        }
      }
      parts.push({ k: 'lit', v: text, q: true }); // even "" is a word
      i++;
    } else if (c === '\\') {
      if (i + 1 >= src.length) throw new Incomplete('\\');
      if (src[i + 1] !== '\n') {
        flush();
        parts.push({ k: 'lit', v: src[i + 1], q: true });
      }
      i += 2;
    } else if (c === '$' || c === '`') {
      const [part, next] = (c === '$' ? readDollar : readBacktick)(src, i, false);
      if (part.k === 'lit') lit += part.v;
      else {
        flush();
        parts.push(part);
      }
      i = next;
    } else {
      lit += c;
      i++;
    }
  }
  flush();
  return { parts, end: i };
}

export const isAssignment = (parts) => parts[0]?.k === 'lit' && !parts[0].q && /^[A-Za-z_][A-Za-z0-9_]*=/.test(parts[0].v);

/**
 * Splits a line into words and operators. Aliases are replaced here, where command names are known.
 * `js` takes the rest of the line as it is, because JavaScript is full of shell punctuation.
 */
export function tokenize(input, aliases = {}) {
  let src = input;
  const tokens = [];
  const blocked = new Map(); // alias name -> where its own expansion ends
  let i = 0;
  let command = true; // is the next word a command name?
  let redirect = false; // is the next word the file of a redirect?
  let name = null; // the current command
  while (i < src.length) {
    const c = src[i];
    if (c === ' ' || c === '\t' || c === '\r') { i++; continue; }
    // "# comment" and a leading "#!" are comments; "#tag" is an ordinary word.
    if (c === '#' && (/^[ \t]*$/.test(src.slice(src.lastIndexOf('\n', i - 1) + 1, i)) || /^\s?$/.test(src[i + 1] || ''))) {
      const nl = src.indexOf('\n', i);
      i = nl < 0 ? src.length : nl;
      continue;
    }
    const fd = (c === '1' || c === '2') && src[i + 1] === '>' ? Number(c) : null;
    if (BREAK.includes(c) || fd !== null) {
      const at = fd !== null ? i + 1 : i;
      const two = src.slice(at, at + 2);
      let op;
      if (['||', '&&', '>>', '>&', '&>'].includes(two)) op = two;
      else if (two === '<<') throw new SyntaxErr('here-documents (<<) are not supported; use echo and a pipe');
      else if (src[at] === '&') throw new SyntaxErr('background jobs (&) are not supported');
      else op = src[at] === '\n' ? ';' : src[at];
      tokens.push({ type: 'op', op, fd });
      i = at + (op === ';' ? 1 : op.length);
      if (REDIRECTS.includes(op)) redirect = true;
      else {
        command = true;
        redirect = false;
        name = null;
      }
      continue;
    }
    const word = readWord(src, i, !redirect && PROSE.has(name));
    const plain = word.parts.length === 1 && word.parts[0].k === 'lit' && !word.parts[0].q ? word.parts[0].v : null;
    if (command && !redirect && plain !== null && Object.hasOwn(aliases, plain) && !(blocked.get(plain) > i)) {
      const value = String(aliases[plain]);
      const delta = value.length - (word.end - i);
      for (const [name, end] of blocked) if (end >= word.end) blocked.set(name, end + delta);
      src = src.slice(0, i) + value + src.slice(word.end);
      blocked.set(plain, i + value.length);
      continue;
    }
    tokens.push({ type: 'word', parts: word.parts, plain, text: src.slice(i, word.end) });
    i = word.end;
    if (redirect) redirect = false;
    else if (command) {
      if (plain === 'js') {
        const rest = src.slice(i).trim();
        if (rest) tokens.push({ type: 'word', parts: [{ k: 'lit', v: rest, q: true }], text: rest });
        break;
      }
      if (!isAssignment(word.parts) && !OPENERS.has(plain)) {
        command = false;
        name = plain;
      }
    }
  }
  return tokens;
}

function assignment(parts) {
  const eq = parts[0].v.indexOf('=');
  const rest = parts[0].v.slice(eq + 1);
  return { name: parts[0].v.slice(0, eq), value: { parts: [...(rest ? [{ k: 'lit', v: rest, q: false }] : []), ...parts.slice(1)] } };
}

/**
 * A line as a list of pipelines: [{ commands, sep: ';'|'&&'|'||' }]. `sep` is the operator after the
 * pipeline, which decides whether the next one runs. A command is { assigns, words, redirs }, or a
 * compound: { type: 'for'|'while'|'if'|'{', ..., redirs }.
 */
export function parse(src, aliases) {
  const tokens = tokenize(src, aliases);
  let i = 0;
  const isOp = (...ops) => tokens[i]?.type === 'op' && ops.includes(tokens[i].op);
  const isWord = (...words) => tokens[i]?.type === 'word' && words.includes(tokens[i].plain);
  const skipLines = () => {
    while (isOp(';')) i++;
  };
  const expect = (word) => {
    skipLines();
    if (i >= tokens.length) throw new Incomplete(word);
    if (!isWord(word)) throw new SyntaxErr(`syntax error: expected '${word}'`);
    i++;
  };
  const redirect = (cmd) => {
    const { op, fd } = tokens[i];
    const target = tokens[++i];
    if (target?.type !== 'word') throw new SyntaxErr(`syntax error: missing file name after ${op}`);
    cmd.redirs.push({ op, fd, target });
    i++;
  };
  const atRedirect = () => tokens[i]?.type === 'op' && REDIRECTS.includes(tokens[i].op);

  const compound = () => {
    const node = { type: tokens[i++].plain, redirs: [] };
    if (node.type === 'for') {
      if (i >= tokens.length) throw new Incomplete('for');
      node.name = tokens[i].plain;
      if (!node.name || !isName(node.name)) throw new SyntaxErr("syntax error: write it as 'for f in *.txt; do ...; done'");
      i++;
      node.words = null; // without "in": the script's arguments
      if (isWord('in')) {
        i++;
        node.words = [];
        while (tokens[i]?.type === 'word') node.words.push(tokens[i++]);
      }
      expect('do');
      node.body = block(['done']);
      expect('done');
    } else if (node.type === '{') {
      node.body = block(['}']);
      expect('}');
    } else if (node.type === 'while') {
      node.test = block(['do']);
      expect('do');
      node.body = block(['done']);
      expect('done');
    } else {
      node.branches = [];
      do {
        const test = block(['then']);
        expect('then');
        node.branches.push({ test, body: block(['elif', 'else', 'fi']) });
      } while (isWord('elif') && ++i);
      if (isWord('else')) {
        i++;
        node.otherwise = block(['fi']);
      }
      expect('fi');
    }
    while (atRedirect()) redirect(node);
    return node;
  };

  const command = () => {
    if (isWord('for', 'while', 'if', '{')) return compound();
    if (isWord(...CLOSERS)) throw new SyntaxErr(`syntax error near '${tokens[i].plain}'`);
    const cmd = { assigns: [], words: [], redirs: [] };
    while (i < tokens.length) {
      const t = tokens[i];
      if (t.type === 'word') {
        if (!cmd.words.length && isAssignment(t.parts)) cmd.assigns.push(assignment(t.parts));
        else cmd.words.push(t);
        i++;
      } else if (atRedirect()) redirect(cmd);
      else break;
    }
    if (!cmd.words.length && !cmd.assigns.length && !cmd.redirs.length) {
      if (i >= tokens.length) throw new Incomplete('|');
      throw new SyntaxErr(`syntax error near '${tokens[i].op}'`);
    }
    return cmd;
  };

  const pipeline = () => {
    const commands = [command()];
    while (isOp('|')) {
      i++;
      skipLines(); // the line may break after a pipe
      commands.push(command());
    }
    let sep = ';';
    if (isOp('&&', '||')) {
      sep = tokens[i].op;
      i++;
      skipLines();
      if (i >= tokens.length) throw new Incomplete(sep);
    } else if (isOp(';')) i++;
    return { commands, sep };
  };

  /** The commands inside a compound, up to one of the closing words. */
  const block = (stops) => {
    const items = [];
    for (;;) {
      skipLines();
      if (i >= tokens.length) throw new Incomplete(stops[0]);
      if (isWord(...stops)) break;
      items.push(pipeline());
    }
    if (!items.length) throw new SyntaxErr(`syntax error near '${tokens[i].plain}'`);
    return items;
  };

  const list = [];
  for (skipLines(); i < tokens.length; skipLines()) list.push(pipeline());
  return list;
}

/** A line typed over several lines, joined so that history can run it again. */
export function oneLine(source) {
  return source.split('\n').reduce((all, line) => {
    if (!all) return line;
    if (!line.trim()) return all;
    const quoteOpen = (all.match(/(?<!\\)["']/g) || []).length % 2;
    const joins = quoteOpen || /(\||&&|;|\\|\bdo|\bthen|\belse)\s*$/.test(all);
    return `${all}${joins ? ' ' : '; '}${line}`;
  }, '');
}
