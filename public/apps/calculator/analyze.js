// Finds where curves cross zero, turn round, or meet each other, by sampling and then closing in.

const SAMPLES = 800;

function bisect(g, a, b) {
  let low = g(a);
  for (let i = 0; i < 60; i++) {
    const mid = (a + b) / 2;
    const v = g(mid);
    if (v === 0) return mid;
    if (low * v < 0) b = mid;
    else { a = mid; low = v; }
  }
  return (a + b) / 2;
}

/** x values in [from, to] where g is zero. A jump through infinity (1/x, tan) is not a zero. */
export function zeros(g, from, to) {
  const out = [];
  const step = (to - from) / SAMPLES;
  let a = from;
  let ga = g(a);
  for (let i = 1; i <= SAMPLES; i++) {
    const b = from + i * step;
    const gb = g(b);
    if (ga === 0) out.push(a);
    else if (ga * gb < 0) {
      const x = bisect(g, a, b);
      if (Math.abs(g(x)) <= 1e-6 * Math.max(1, Math.abs(ga), Math.abs(gb))) out.push(x);
    }
    a = b;
    ga = gb;
  }
  return out.length > 60 ? [] : out; // a function that is zero everywhere has no points worth listing
}

/** Peaks and troughs: where the slope changes sign. */
export function turns(f, from, to) {
  const out = [];
  const step = (to - from) / SAMPLES;
  let y0 = f(from);
  let y1 = f(from + step);
  for (let i = 2; i <= SAMPLES; i++) {
    const y2 = f(from + i * step);
    const peak = y1 > y0 && y1 > y2;
    if (peak || (y1 < y0 && y1 < y2)) {
      let a = from + (i - 2) * step;
      let b = from + i * step;
      for (let k = 0; k < 80; k++) {
        const c = a + (b - a) / 3;
        const d = b - (b - a) / 3;
        if (f(c) > f(d) === peak) b = d;
        else a = c;
      }
      const x = (a + b) / 2;
      // Next to a pole the "peak" runs away instead of settling.
      if (Math.abs(f(x) - y1) <= Math.abs(y1 - y0) + Math.abs(y1 - y2) + 1e-9) out.push({ x, y: f(x), kind: peak ? 'maximum' : 'minimum' });
    }
    y0 = y1;
    y1 = y2;
  }
  return out.length > 60 ? [] : out;
}

const clean = (v) => (Math.abs(v) < 1e-7 ? 0 : v);

/** Every point of interest for curves [{name, fn}] between two x values, left to right. */
export function keyPoints(curves, from, to) {
  const points = [];
  curves.forEach((c, i) => {
    for (const x of zeros(c.fn, from, to)) points.push({ x: clean(x), y: 0, kind: 'zero', curve: c.name });
    for (const t of turns(c.fn, from, to)) points.push({ ...t, x: clean(t.x), y: clean(t.y), curve: c.name });
    for (const d of curves.slice(i + 1)) {
      for (const x of zeros((v) => c.fn(v) - d.fn(v), from, to)) points.push({ x: clean(x), y: clean(c.fn(x)), kind: 'crossing', curve: `${c.name} and ${d.name}` });
    }
  });
  return points.sort((a, b) => a.x - b.x).slice(0, 60);
}
