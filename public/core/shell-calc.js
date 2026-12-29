/** Forage's calculator and unit converter. Pure functions: a small parser, never eval. */

// ---------------------------------------------------------------- calculator

const NUMBER = String.raw`\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d*)?|\.\d+`;

function tokenize(text) {
  const re = new RegExp(String.raw`\s*(?:(${NUMBER})|(sqrt|pi|π|of)|(\*\*|[-+*/^()%×÷x·−–]))`, 'iy');
  const tokens = [];
  while (re.lastIndex < text.length) {
    const m = re.exec(text);
    if (!m) return null;
    if (m[1]) tokens.push(Number(m[1].replace(/,/g, '')));
    else if (m[2]) tokens.push(m[2].toLowerCase().replace('π', 'pi'));
    else tokens.push({ '×': '*', x: '*', X: '*', '·': '*', '÷': '/', '−': '-', '–': '-', '**': '^' }[m[3]] || m[3]);
  }
  return tokens;
}

/** Recursive descent. Percent works like a pocket calculator: 200 + 15% = 230, 15% of 80 = 12. */
function parse(tokens) {
  let i = 0;
  let operations = 0;
  const peek = () => tokens[i];
  const take = () => tokens[i++];
  const fail = (why = 'syntax') => { throw new Error(why); };

  const sum = () => {
    let left = product();
    while (peek() === '+' || peek() === '-') {
      const op = take();
      const right = product();
      const amount = right.percent ? left.value * right.value : right.value;
      left = { value: op === '+' ? left.value + amount : left.value - amount };
      operations++;
    }
    return left;
  };
  const product = () => {
    let left = signed();
    for (;;) {
      const t = peek();
      if (t === '*' || t === '/') {
        take();
        const right = signed();
        if (t === '/' && right.value === 0) fail('zero');
        left = { value: t === '*' ? left.value * right.value : left.value / right.value };
      } else if (t === 'of' && left.percent) {
        take();
        left = { value: left.value * signed().value };
      } else if (t === '(' || t === 'sqrt' || t === 'pi') {
        left = { value: left.value * signed().value }; // 2(3+4), 2pi
      } else return left;
      operations++;
    }
  };
  const signed = () => {
    if (peek() === '-') { take(); const v = signed(); return { value: -v.value, percent: v.percent }; }
    if (peek() === '+') { take(); return signed(); }
    const base = postfix();
    if (peek() !== '^') return base;
    take();
    operations++;
    return { value: base.value ** signed().value };
  };
  const postfix = () => {
    let v = atom();
    while (peek() === '%') { take(); operations++; v = { value: v.value / 100, percent: true }; }
    return v;
  };
  const atom = () => {
    const t = take();
    if (typeof t === 'number') return { value: t };
    if (t === 'pi') return { value: Math.PI };
    if (t === 'sqrt') { operations++; return { value: Math.sqrt(atom().value) }; }
    if (t === '(') {
      const inner = sum();
      if (take() !== ')') fail();
      return { value: inner.value };
    }
    return fail();
  };

  const result = sum();
  if (i !== tokens.length) fail();
  return { value: result.value, operations };
}

/** Twelve significant digits hides floating-point noise (0.1 + 0.2 = 0.3). */
const tidy = (v) => Number(v.toPrecision(12)) || 0;

export function pretty(v) {
  if (Math.abs(v) >= 1e15 || (v !== 0 && Math.abs(v) < 1e-7)) return v.toExponential(6).replace(/\.?0+e/, 'e');
  return v.toLocaleString('en-US', { maximumFractionDigits: 10 });
}

/** { value, display, copy } for a sum, { error } for one that cannot be done, or null if it is not a sum. */
export function calculate(input) {
  const text = input.trim().replace(/^=|=$/g, '').trim();
  // Dates such as 2026-12-29 are not subtractions.
  if (!/\d|pi|π/i.test(text) || /^\d{4}-\d\d?(-\d\d?)?$/.test(text)) return null;
  const tokens = tokenize(text);
  if (!tokens) return null;
  try {
    const { value, operations } = parse(tokens);
    if (!operations) return null;
    if (Number.isNaN(value)) return { error: 'Not a real number' };
    if (!Number.isFinite(value)) return { error: 'Too large to calculate' };
    const v = tidy(value);
    return { value: v, display: pretty(v), copy: String(v) };
  } catch (e) {
    return e.message === 'zero' ? { error: 'Cannot divide by zero' } : null;
  }
}

// ---------------------------------------------------------------- units

const UNITS = [
  { symbol: 'km', kind: 'length', size: 1000, partner: 'mi', names: ['km', 'kms', 'kilometer', 'kilometers', 'kilometre', 'kilometres'] },
  { symbol: 'mi', kind: 'length', size: 1609.344, partner: 'km', names: ['mi', 'mile', 'miles'] },
  { symbol: 'cm', kind: 'length', size: 0.01, partner: 'in', names: ['cm', 'cms', 'centimeter', 'centimeters', 'centimetre', 'centimetres'] },
  { symbol: 'in', kind: 'length', size: 0.0254, partner: 'cm', names: ['in', 'inch', 'inches', '"', '″'] },
  { symbol: 'kg', kind: 'mass', size: 1, partner: 'lb', names: ['kg', 'kgs', 'kilo', 'kilos', 'kilogram', 'kilograms'] },
  { symbol: 'lb', kind: 'mass', size: 0.45359237, partner: 'kg', names: ['lb', 'lbs', 'pound', 'pounds'] },
  { symbol: '°C', kind: 'temperature', partner: '°F', names: ['c', '°c', 'celsius', 'centigrade'] },
  { symbol: '°F', kind: 'temperature', partner: '°C', names: ['f', '°f', 'fahrenheit'] },
];

const unitNamed = (name) => UNITS.find((u) => u.names.includes(name.toLowerCase().replace(/\s/g, '')));

const UNIT = String.raw`(°\s?[cf]|[a-z]+|"|″)`;
const CONVERSION = new RegExp(
  String.raw`^([-−]?(?:${NUMBER}|\d+,\d+))\s*(?:degrees?\s+)?${UNIT}(?:(?:\s+(?:to|in|as|into)\s+|\s*(?:->|→|=)\s*)(?:degrees?\s+)?${UNIT})?\s*\??$`, 'i');

/** "10 km", "72 f to c", "5 kg in lb" → { from, display, copy }, or null. */
export function convert(input) {
  const m = CONVERSION.exec(input.trim());
  if (!m) return null;
  const from = unitNamed(m[2]);
  const to = m[3] ? unitNamed(m[3]) : from && UNITS.find((u) => u.symbol === from.partner);
  if (!from || !to || from === to || from.kind !== to.kind) return null;
  // A comma is a thousands separator in "1,000" and a decimal point in "2,5".
  const raw = m[1].replace('−', '-');
  const amount = Number(/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(raw) ? raw.replace(/,/g, '') : raw.replace(',', '.'));
  let value;
  if (from.kind === 'temperature') value = from.symbol === '°C' ? (amount * 9) / 5 + 32 : ((amount - 32) * 5) / 9;
  else value = (amount * from.size) / to.size;
  const v = Math.abs(value) >= 1 ? Number(value.toFixed(4)) : Number(value.toPrecision(4));
  return { from: `${pretty(amount)} ${from.symbol}`, display: `${pretty(v)} ${to.symbol}`, copy: String(v || 0) };
}
