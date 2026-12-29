// The calculator behind `calc`: a small parser with functions and constants. Never eval.

const FUNCTIONS = {
  sqrt: Math.sqrt, cbrt: Math.cbrt, abs: Math.abs, round: Math.round, floor: Math.floor, ceil: Math.ceil,
  sin: Math.sin, cos: Math.cos, tan: Math.tan, asin: Math.asin, acos: Math.acos, atan: Math.atan,
  ln: Math.log, log: Math.log10, log10: Math.log10, log2: Math.log2, exp: Math.exp, pow: Math.pow,
  min: Math.min, max: Math.max,
};
const CONSTANTS = { pi: Math.PI, π: Math.PI, e: Math.E, tau: 2 * Math.PI };

export class CalcError extends Error {}

function tokenize(text) {
  const re = /\s*(?:(0x[0-9a-f]+|(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?)|([a-zπ_][a-z0-9_]*)|(\*\*|[-+*/^%!(),×÷−]))/iy;
  const tokens = [];
  const end = text.trimEnd().length;
  while (re.lastIndex < end) {
    const at = re.lastIndex;
    const m = re.exec(text);
    if (!m) throw new CalcError(`I can't read '${text.slice(at).trim()}'`);
    if (m[1]) tokens.push(Number(m[1]));
    else if (m[2]) tokens.push(m[2].toLowerCase() === 'x' ? '*' : m[2].toLowerCase());
    else tokens.push({ '**': '^', '×': '*', '÷': '/', '−': '-' }[m[3]] || m[3]);
  }
  return tokens;
}

/** "200 + 15%" = 230 and "15% of 80" = 12, as on a pocket calculator; "7 % 3" is the remainder. */
export function evaluate(text, { integer = false } = {}) {
  const tokens = tokenize(text);
  if (!tokens.length) throw new CalcError('nothing to calculate');
  let i = 0;
  const peek = () => tokens[i];
  const take = () => tokens[i++];
  const expect = (t) => {
    if (take() !== t) throw new CalcError(`missing '${t}'`);
  };
  const startsOperand = (t) => typeof t === 'number' || t === '(' || Object.hasOwn(FUNCTIONS, t) || Object.hasOwn(CONSTANTS, t);

  const sum = () => {
    let left = product();
    while (peek() === '+' || peek() === '-') {
      const op = take();
      const right = product();
      const amount = right.percent ? left.value * right.value : right.value;
      left = { value: op === '+' ? left.value + amount : left.value - amount };
    }
    return left;
  };
  const product = () => {
    let left = signed();
    for (;;) {
      const t = peek();
      if (t === '*' || t === '/' || t === 'mod' || (t === '%' && !left.percent)) {
        take();
        const right = signed();
        if (t !== '*' && right.value === 0) throw new CalcError('cannot divide by zero');
        let quotient = left.value / right.value;
        if (integer) quotient = Math.trunc(quotient);
        left = { value: t === '*' ? left.value * right.value : t === '/' ? quotient : left.value % right.value };
      } else if (t === 'of' && left.percent) {
        take();
        left = { value: left.value * signed().value };
      } else if (t !== undefined && typeof t !== 'number' && startsOperand(t)) {
        left = { value: left.value * signed().value }; // 2pi, 3(4 + 1)
      } else return left;
    }
  };
  const signed = () => {
    if (peek() === '-') {
      take();
      const v = signed();
      return { value: -v.value, percent: v.percent };
    }
    if (peek() === '+') { take(); return signed(); }
    const base = postfix();
    if (peek() !== '^') return base;
    take();
    return { value: base.value ** signed().value };
  };
  const postfix = () => {
    let v = atom();
    for (;;) {
      if (peek() === '!') {
        take();
        if (v.value < 0 || !Number.isInteger(v.value) || v.value > 170) throw new CalcError('factorial needs a whole number from 0 to 170');
        let f = 1;
        for (let n = 2; n <= v.value; n++) f *= n;
        v = { value: f };
      } else if (peek() === '%' && !startsOperand(tokens[i + 1])) {
        take();
        v = { value: v.value / 100, percent: true };
      } else return v;
    }
  };
  const atom = () => {
    const t = take();
    if (typeof t === 'number') return { value: t };
    if (t === '(') {
      const inner = sum();
      expect(')');
      return { value: inner.value };
    }
    if (Object.hasOwn(CONSTANTS, t)) return { value: CONSTANTS[t] };
    if (Object.hasOwn(FUNCTIONS, t)) {
      if (peek() !== '(') return { value: FUNCTIONS[t](signed().value) }; // sqrt 16
      take();
      const args = [sum().value];
      while (peek() === ',') { take(); args.push(sum().value); }
      expect(')');
      return { value: FUNCTIONS[t](...args) };
    }
    throw new CalcError(t === undefined ? 'the sum is not finished' : /^[a-z]/i.test(t) ? `unknown name '${t}'` : `unexpected '${t}'`);
  };

  const result = sum();
  if (i !== tokens.length) throw new CalcError(`unexpected '${peek()}'`);
  if (Number.isNaN(result.value)) throw new CalcError('the result is not a real number');
  if (!Number.isFinite(result.value)) throw new CalcError('the result is too large');
  return Number((integer ? Math.trunc(result.value) : result.value).toPrecision(12)) || 0; // hides 0.1 + 0.2 = 0.30000000000000004
}

/** True for lines that are plainly sums, so "2 * (3 + 4)" works without typing calc. */
export const looksLikeSum = (line) => /^\s*[\d(.=-]/.test(line) && /\d\s*[-+*/^%!)]|[-+*/^(]\s*\d/.test(line);
