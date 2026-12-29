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
    tokens.push({ type: 'word', parts: word.parts, text: src.slice(i, word.end) });
    i = word.end;
    if (redirect) redirect = false;
    else if (command) {
      if (plain === 'js') {
        const rest = src.slice(i).trim();
        if (rest) tokens.push({ type: 'word', parts: [{ k: 'lit', v: rest, q: true }], text: rest });
        break;
      }
      if (!isAssignment(word.parts)) {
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
 * A line as a list of pipelines: [{ commands: [{ assigns, words, redirs }], sep: ';'|'&&'|'||' }].
 * `sep` is the operator after the pipeline, which decides whether the next one runs.
 */
export function parse(src, aliases) {
  const tokens = tokenize(src, aliases);
  let i = 0;
  const isOp = (...ops) => tokens[i]?.type === 'op' && ops.includes(tokens[i].op);
  const command = () => {
    const cmd = { assigns: [], words: [], redirs: [] };
    while (i < tokens.length) {
      const t = tokens[i];
      if (t.type === 'word') {
        if (!cmd.words.length && isAssignment(t.parts)) cmd.assigns.push(assignment(t.parts));
        else cmd.words.push(t);
        i++;
      } else if (REDIRECTS.includes(t.op)) {
        const target = tokens[++i];
        if (target?.type !== 'word') throw new SyntaxErr(`syntax error: missing file name after ${t.op}`);
        cmd.redirs.push({ op: t.op, fd: t.fd, target });
        i++;
      } else break;
    }
    if (!cmd.words.length && !cmd.assigns.length && !cmd.redirs.length) {
      if (i >= tokens.length) throw new Incomplete('|');
      throw new SyntaxErr(`syntax error near '${tokens[i].op}'`);
    }
    return cmd;
  };

  const list = [];
  while (i < tokens.length) {
    if (isOp(';')) { i++; continue; }
    const commands = [command()];
    while (isOp('|')) {
      i++;
      while (isOp(';')) i++; // the line may break after a pipe
      commands.push(command());
    }
    let sep = ';';
    if (isOp('&&', '||')) {
      sep = tokens[i].op;
      i++;
      while (isOp(';')) i++;
      if (i >= tokens.length) throw new Incomplete(sep);
    } else if (isOp(';')) i++;
    list.push({ commands, sep });
  }
  return list;
}
