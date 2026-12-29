// Integer arithmetic for programmers: BigInt, a chosen word size, two's complement. No eval.
import { CalcError } from './engine.js';

const fail = (m) => { throw new CalcError(m); };
export const maskOf = (word) => (1n << BigInt(word)) - 1n;
export const toSigned = (v, word) => (v >= 1n << BigInt(word - 1) ? v - (1n << BigInt(word)) : v);

const WORDS = { and: '&', or: '|', xor: '^', not: '~', shl: '<<', shr: '>>', mod: '%' };
const DIGITS = { 2: /^[01]+/, 8: /^[0-7]+/, 10: /^\d+/, 16: /^[0-9a-f]+/i };

function tokenize(source, base) {
  const s = String(source).replace(/×/g, '*').replace(/÷/g, '/').replace(/−/g, '-').replace(/_/g, '');
  const out = [];
  let i = 0;
  while (i < s.length) {
    const rest = s.slice(i);
    let m;
    if ((m = /^\s+/.exec(rest))) { i += m[0].length; continue; }
    if ((m = /^(and|xor|or|not|shl|shr|mod)/i.exec(rest))) { out.push({ op: WORDS[m[1].toLowerCase()] }); i += m[0].length; continue; }
    // 0x… is always hexadecimal; 0b… and 0o… only outside hex, where B and digits are already numbers.
    if ((m = /^0x([0-9a-f]+)/i.exec(rest)) || (base !== 16 && (m = /^0[bo]([0-7]+)/i.exec(rest)))) {
      try { out.push({ num: BigInt(m[0]) }); } catch { fail(`Not a number: ${m[0]}`); }
      i += m[0].length;
      continue;
    }
    if ((m = DIGITS[base].exec(rest))) {
      const prefix = { 2: '0b', 8: '0o', 10: '', 16: '0x' }[base];
      out.push({ num: BigInt(prefix + m[0]) });
      i += m[0].length;
      continue;
    }
    if ((m = /^(<<|>>|[+\-*/%&|^~()])/.exec(rest))) { out.push({ op: m[0] }); i += m[0].length; continue; }
    fail(`“${s[i]}” is not allowed in ${{ 2: 'binary', 8: 'octal', 10: 'decimal', 16: 'hexadecimal' }[base]}`);
  }
  return out;
}

/** Returns the result as an unsigned BigInt within the word size. */
export function evaluateInt(source, { base = 10, word = 64, signed = true } = {}) {
  const tokens = tokenize(source, base);
  if (!tokens.length) fail('Nothing to calculate');
  const mask = maskOf(word);
  const wrap = (v) => v & mask;
  const num = (v) => (signed ? toSigned(v, word) : v);
  let pos = 0;
  let depth = 0;
  const isOp = (...ops) => ops.includes(tokens[pos]?.op);
  const shift = (v, n, left) => {
    if (n >= BigInt(word)) return left || !signed || num(v) >= 0n ? 0n : mask;
    return wrap(left ? v << n : num(v) >> n);
  };
  const LEVELS = [['|'], ['^'], ['&'], ['<<', '>>'], ['+', '-'], ['*', '/', '%']];
  const APPLY = {
    '|': (a, b) => a | b,
    '^': (a, b) => a ^ b,
    '&': (a, b) => a & b,
    '<<': (a, b) => shift(a, b, true),
    '>>': (a, b) => shift(a, b, false),
    '+': (a, b) => wrap(a + b),
    '-': (a, b) => wrap(a - b),
    '*': (a, b) => wrap(a * b),
    '/': (a, b) => (b === 0n ? fail('Cannot divide by zero') : wrap(num(a) / num(b))),
    '%': (a, b) => (b === 0n ? fail('Cannot divide by zero') : wrap(num(a) % num(b))),
  };
  function level(n) {
    if (n === LEVELS.length) return unary();
    let left = level(n + 1);
    while (isOp(...LEVELS[n])) {
      const op = tokens[pos++].op;
      left = APPLY[op](left, level(n + 1));
    }
    return left;
  }
  function unary() {
    if (++depth > 200) fail('Too deeply nested');
    let out;
    if (isOp('-')) { pos++; out = wrap(-unary()); }
    else if (isOp('~')) { pos++; out = wrap(~unary()); }
    else if (isOp('+')) { pos++; out = unary(); }
    else out = primary();
    depth--;
    return out;
  }
  function primary() {
    const t = tokens[pos++];
    if (!t) fail('The expression is not finished');
    if (t.num !== undefined) {
      if (t.num > mask) fail(`Too big for ${word} bits`);
      return t.num;
    }
    if (t.op !== '(') fail(`Unexpected “${t.op}”`);
    const v = level(0);
    if (isOp(')')) pos++;
    else if (tokens[pos]) fail('A bracket is not closed');
    return v;
  }
  const result = level(0);
  if (pos < tokens.length) fail('Missing an operator');
  return result;
}

/** Text of an unsigned word value in a base. Only decimal shows a minus sign. */
export function showInt(v, base, { word = 64, signed = true, group = false } = {}) {
  if (base === 10) {
    const n = signed ? toSigned(v, word) : v;
    const s = n.toString();
    return group ? s.replace(/\B(?=(\d{3})+$)/g, ',') : s;
  }
  const s = v.toString(base).toUpperCase();
  return group ? s.replace(new RegExp(`\\B(?=(.{${base === 8 ? 3 : 4}})+$)`, 'g'), ' ') : s;
}
