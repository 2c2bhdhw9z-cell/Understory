// A small, safe expression parser and evaluator. No eval, no Function: text becomes a tree of closures.

export class CalcError extends Error {}
const fail = (message) => { throw new CalcError(message); };

const CONSTANTS = { pi: Math.PI, π: Math.PI, e: Math.E, tau: Math.PI * 2 };

const tidy = (v) => (Math.abs(v) < 1e-12 ? 0 : v);
const toRad = (v, env) => (env.deg ? (v * Math.PI) / 180 : v);
const fromRad = (v, env) => (env.deg ? (v * 180) / Math.PI : v);
const unit = (v, name) => (v < -1 || v > 1 ? fail(`${name} needs a number from -1 to 1`) : v);
const positive = (v, name) => (v <= 0 ? fail(`${name} needs a number above 0`) : v);

export function factorial(value) {
  const n = Math.abs(value - Math.round(value)) < 1e-9 ? Math.round(value) : value;
  if (!Number.isInteger(n) || n < 0) fail('Factorial needs a whole number, 0 or more');
  if (n > 170) fail('Too large for factorial (170! is the limit)');
  let out = 1;
  for (let i = 2; i <= n; i++) out *= i;
  return out;
}

const FUNCTIONS = {
  sin: (v, env) => tidy(Math.sin(toRad(v, env))),
  cos: (v, env) => tidy(Math.cos(toRad(v, env))),
  tan: (v, env) => (Math.abs(Math.cos(toRad(v, env))) < 1e-12 ? fail('tan is undefined here') : tidy(Math.tan(toRad(v, env)))),
  asin: (v, env) => fromRad(Math.asin(unit(v, 'asin')), env),
  acos: (v, env) => fromRad(Math.acos(unit(v, 'acos')), env),
  atan: (v, env) => fromRad(Math.atan(v), env),
  sinh: (v) => Math.sinh(v),
  cosh: (v) => Math.cosh(v),
  tanh: (v) => Math.tanh(v),
  ln: (v) => Math.log(positive(v, 'ln')),
  log: (v) => Math.log10(positive(v, 'log')),
  log2: (v) => Math.log2(positive(v, 'log2')),
  log10: (v) => Math.log10(positive(v, 'log')),
  sqrt: (v) => (v < 0 ? fail('Square root of a negative number is not real') : Math.sqrt(v)),
  cbrt: (v) => Math.cbrt(v),
  abs: (v) => Math.abs(v),
  exp: (v) => Math.exp(v),
  floor: (v) => Math.floor(v),
  ceil: (v) => Math.ceil(v),
  round: (v) => Math.round(v),
  sign: (v) => Math.sign(v),
};
export const FUNCTION_NAMES = Object.keys(FUNCTIONS);

const NUMBER = /^(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/;

export function tokenize(source) {
  // "1,234,567" pasted from a result reads as one number.
  const s = String(source).replace(/(?<![\d.])\d{1,3}(?:,\d{3})+(?![\d,])/g, (n) => n.replace(/,/g, '')).replace(/×/g, '*').replace(/÷/g, '/').replace(/−/g, '-').replace(/²/g, '^2').replace(/³/g, '^3');
  const out = [];
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (/\s/.test(c)) { i++; continue; }
    const num = NUMBER.exec(s.slice(i));
    if (num) { out.push({ type: 'num', value: Number(num[0]) }); i += num[0].length; continue; }
    if (c === 'π' || c === '√') { out.push(c === '√' ? { type: 'name', value: 'sqrt' } : { type: 'name', value: 'pi' }); i++; continue; }
    const word = /^[a-zA-Z]+(?:(?:10|2)(?=\s*\())?/.exec(s.slice(i));
    if (word) {
      // "2pix" or "xsin(x)": split a run of letters into the longest names that are known.
      let rest = word[0].toLowerCase();
      const known = [...FUNCTION_NAMES, ...Object.keys(CONSTANTS), 'ans', 'mod', 'x'].sort((a, b) => b.length - a.length);
      while (rest) {
        const name = known.find((k) => rest.startsWith(k));
        if (!name) fail(`Unknown name “${word[0]}”`);
        out.push(name === 'mod' ? { type: 'op', value: 'mod' } : { type: 'name', value: name });
        rest = rest.slice(name.length);
      }
      i += word[0].length;
      continue;
    }
    if ('+-*/^()!%'.includes(c)) { out.push({ type: 'op', value: c }); i++; continue; }
    fail(`Cannot read “${c}”`);
  }
  return out;
}

const check = (v) => {
  if (Number.isNaN(v)) fail('Not a real number');
  if (!Number.isFinite(v)) fail('Result is too large');
  return v;
};

/** a + b. When decimals nearly cancel, only the digits the operands can vouch for are kept: 0.1+0.2−0.3 is 0. */
const add = (a, b) => {
  const sum = a + b;
  if (Number.isInteger(a) && Number.isInteger(b)) return check(sum);
  const noise = Math.max(Math.abs(a), Math.abs(b)) * Number.EPSILON;
  if (Math.abs(sum) <= 2 * noise) return 0;
  const digits = Math.floor(Math.log10(Math.abs(sum) / noise));
  return check(digits < 15 ? Number(sum.toPrecision(Math.max(2, digits))) : sum);
};

/** Parses once; the returned function evaluates with {deg, ans, x}. */
export function compile(source) {
  const tokens = tokenize(source);
  if (!tokens.length) fail('Nothing to calculate');
  let pos = 0;
  let depth = 0;
  const peek = () => tokens[pos];
  const isOp = (v) => tokens[pos]?.type === 'op' && tokens[pos].value === v;
  const take = () => tokens[pos++];

  function expr() {
    if (++depth > 200) fail('Too many brackets');
    let left = term();
    while (isOp('+') || isOp('-')) {
      const op = take().value;
      const right = term();
      const l = left;
      // "200 + 10%" means ten per cent of 200, as on a pocket calculator.
      if (right.percent) left = (env) => { const a = l(env); const d = a * right(env); return add(a, op === '+' ? d : -d); };
      else left = op === '+' ? (env) => add(l(env), right(env)) : (env) => add(l(env), -right(env));
    }
    depth--;
    return left;
  }

  function term() {
    let left = unary();
    for (;;) {
      const t = peek();
      const l = left;
      if (isOp('*') || isOp('/') || isOp('mod')) {
        const op = take().value;
        const r = unary();
        if (op === '*') left = (env) => check(l(env) * r(env));
        else left = (env) => {
          const a = l(env);
          const b = r(env);
          if (b === 0) fail('Cannot divide by zero');
          return check(op === '/' ? a / b : a - b * Math.floor(a / b));
        };
      } else if (t && (t.type === 'name' || (t.type === 'op' && t.value === '('))) {
        const r = unary(); // implicit multiplication: 2pi, 3(4+1)
        left = (env) => check(l(env) * r(env));
      } else return left;
    }
  }

  function unary() {
    if (isOp('-') || isOp('+')) {
      const op = take().value;
      if (++depth > 200) fail('Too many signs');
      const v = unary();
      depth--;
      return op === '-' ? (env) => -v(env) : v;
    }
    return power();
  }

  function power() {
    const base = postfix();
    if (!isOp('^')) return base;
    take();
    if (++depth > 200) fail('Too many powers');
    const exp = unary();
    depth--;
    return (env) => check(Math.pow(base(env), exp(env)));
  }

  function postfix() {
    let value = primary();
    while (isOp('!') || isOp('%')) {
      const op = take().value;
      const v = value;
      if (op === '!') value = (env) => factorial(v(env));
      else { value = (env) => v(env) / 100; value.percent = true; }
    }
    return value;
  }

  function primary() {
    const t = take();
    if (!t) fail('The expression is not finished');
    if (t.type === 'num') { const v = t.value; return () => check(v); }
    if (t.type === 'op' && t.value === '(') {
      const inner = expr();
      close();
      return (env) => inner(env); // brackets end a percentage's special meaning
    }
    if (t.type === 'name') {
      if (t.value === 'x') return (env) => (env.x === undefined ? fail('x only has a value on the Graph tab') : env.x);
      if (t.value === 'ans') return (env) => env.ans ?? 0;
      if (t.value in CONSTANTS) { const v = CONSTANTS[t.value]; return () => v; }
      const fn = FUNCTIONS[t.value];
      let arg;
      if (isOp('(')) {
        take();
        arg = expr();
        close();
      } else {
        if (!peek()) fail(`${t.value} needs a number`);
        arg = unary();
      }
      return (env) => check(fn(arg(env), env));
    }
    return fail(t.value === ')' ? 'There is a “)” too many' : `Unexpected “${t.value}”`);
  }

  // A bracket left open at the very end is closed for you.
  function close() {
    if (isOp(')')) take();
    else if (peek()) fail('A bracket is not closed');
  }

  const root = expr();
  if (pos < tokens.length) fail(tokens[pos].value === ')' ? 'There is a “)” too many' : 'Missing an operator');
  return (env = {}) => check(root(env));
}

export const evaluate = (source, env = {}) => compile(source)(env);

/** Up to 12 significant digits, without binary-float noise. */
export function format(v) {
  if (!Number.isFinite(v)) return 'Error';
  if (v === 0 || Math.abs(v) < 1e-300) return '0';
  const abs = Math.abs(v);
  if (Number.isInteger(v) && abs < 1e15) return String(v);
  if (abs >= 1e15 || abs < 1e-9) return v.toExponential(11).replace(/\.?0+e/, 'e');
  const s = v.toPrecision(12);
  if (s.includes('e')) return String(Number(s));
  return s.includes('.') ? s.replace(/\.?0+$/, '') : s;
}

/** For reading only: thousands separators on the whole part. */
export function grouped(text) {
  const m = /^(-?)(\d+)(\.\d+)?$/.exec(text);
  return m ? m[1] + m[2].replace(/\B(?=(\d{3})+$)/g, ',') + (m[3] || '') : text;
}
