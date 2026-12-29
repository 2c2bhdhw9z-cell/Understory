// The rules of Fireflies, a solver and a seeded puzzle maker. No DOM here: the tests run it in Node.
//
// A level is { w, h, rows } where each character is one square:
//   .  grass      T  tree (stops light and flight)   ~  pond (no lantern there)   m  moss (catches a flying firefly)
//   a  amber firefly   A  amber bloom   b  blue firefly   B  blue bloom
export const COLORS = ['a', 'b'];
export const DIRS = [[0, -1], [1, 0], [0, 1], [-1, 0]];

export function parse(level) {
  const { w, h, rows } = level;
  const terrain = [];
  const blooms = [];
  const flies = [];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const c = rows[y]?.[x] || '.';
      const i = y * w + x;
      terrain[i] = c === 'T' || c === '~' || c === 'm' ? c : '.';
      if (c === 'a' || c === 'b') flies.push({ at: i, color: c });
      if (c === 'A' || c === 'B') blooms.push({ at: i, color: c.toLowerCase() });
    }
  }
  return { w, h, terrain, blooms, flies };
}

/** Why a level cannot be played, or null. */
export function problem(level) {
  const p = parse(level);
  if (!p.flies.length) return 'Add at least one firefly.';
  for (const color of COLORS) {
    const f = p.flies.filter((x) => x.color === color).length;
    const b = p.blooms.filter((x) => x.color === color).length;
    if (f !== b) return `The ${color === 'a' ? 'amber' : 'blue'} fireflies (${f}) need as many ${color === 'a' ? 'amber' : 'blue'} blooms (${b}).`;
  }
  if (p.flies.length > 6) return 'Six fireflies at most.';
  return null;
}

/**
 * What lighting the lantern on square `at` does: the fireflies that see it (first thing on each of the four beams)
 * and where each one lands. A lone firefly lands on the lantern; several stop one square short of it.
 * `positions` is the list of firefly squares. Returns null when the lantern cannot hang there.
 */
export function flash(p, positions, at) {
  const { w, h, terrain } = p;
  if (terrain[at] === 'T' || terrain[at] === '~' || positions.includes(at)) return null;
  const x = at % w;
  const y = (at - x) / w;
  const called = [];
  const beams = [];
  for (const [dx, dy] of DIRS) {
    let cx = x + dx;
    let cy = y + dy;
    let reach = 0;
    while (cx >= 0 && cy >= 0 && cx < w && cy < h) {
      const c = cy * w + cx;
      if (terrain[c] === 'T') break;
      reach++;
      const f = positions.indexOf(c);
      if (f >= 0) { called.push({ fly: f, dx, dy, dist: reach }); break; }
      cx += dx;
      cy += dy;
    }
    beams.push({ dx, dy, reach });
  }
  const short = called.length > 1 ? 1 : 0;
  const next = positions.slice();
  for (const c of called) {
    let pos = positions[c.fly];
    for (let d = c.dist - 1; d >= short; d--) {
      pos = (y + c.dy * d) * w + x + c.dx * d;
      if (terrain[pos] === 'm') break;
    }
    next[c.fly] = pos;
  }
  const moved = called.filter((c) => next[c.fly] !== positions[c.fly]).length;
  return { next, called, beams, moved };
}

export function solved(p, positions) {
  return p.blooms.every((b) => positions.some((at, i) => at === b.at && p.flies[i].color === b.color));
}

const keyOf = (p, positions) => {
  const a = [];
  const b = [];
  for (let i = 0; i < positions.length; i++) (p.flies[i].color === 'a' ? a : b).push(positions[i]);
  return String.fromCharCode(...a.sort((m, n) => m - n), 200, ...b.sort((m, n) => m - n));
};

/**
 * Breadth-first search for the fewest lanterns. Returns { moves: [squares] }, null when there is no answer within
 * `maxDepth` lanterns, or false when it gave up after `maxStates` positions.
 */
export function solve(level, { from, maxDepth = 30, maxStates = 250_000 } = {}) {
  const p = level.terrain ? level : parse(level);
  const start = from || p.flies.map((f) => f.at);
  if (solved(p, start)) return { moves: [] };
  const seen = new Set([keyOf(p, start)]);
  let frontier = [{ pos: start, prev: null }];
  const cells = p.w * p.h;
  for (let depth = 1; depth <= maxDepth && frontier.length; depth++) {
    const next = [];
    for (const node of frontier) {
      for (let at = 0; at < cells; at++) {
        const f = flash(p, node.pos, at);
        if (!f || !f.moved) continue;
        const key = keyOf(p, f.next);
        if (seen.has(key)) continue;
        seen.add(key);
        const child = { pos: f.next, prev: node, at };
        if (solved(p, f.next)) {
          const moves = [];
          for (let n = child; n.prev; n = n.prev) moves.unshift(n.at);
          return { moves };
        }
        next.push(child);
      }
      if (seen.size > maxStates) return false; // gave up
    }
    frontier = next;
  }
  return null;
}

/** Small seeded random numbers (mulberry32), so a date always makes the same puzzle. */
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const hash = (s) => [...s].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0, 2166136261);

/** Random levels until the solver finds one whose best answer is between minPar and maxPar lanterns. */
export function generate(seed, { w = 6, h = 6, trees = 4, ponds = 2, moss = 1, a = 2, b = 1, minPar = 4, maxPar = 7, tries = 400, maxStates = 60_000 } = {}) {
  const rand = rng(seed);
  for (let t = 0; t < tries; t++) {
    const free = [...Array(w * h).keys()];
    const cells = Array(w * h).fill('.');
    const put = (c, n) => { for (let i = 0; i < n; i++) cells[free.splice(Math.floor(rand() * free.length), 1)[0]] = c; };
    put('T', trees); put('~', ponds); put('m', moss);
    put('a', a); put('A', a); put('b', b); put('B', b);
    const rows = [...Array(h).keys()].map((y) => cells.slice(y * w, y * w + w).join(''));
    const level = { w, h, rows };
    const answer = solve(level, { maxDepth: maxPar, maxStates });
    if (answer && answer.moves.length >= minPar) return { ...level, par: answer.moves.length };
  }
  return null;
}

/** Reads a shared .fireflies file. Nothing in it is trusted: the shape is checked and the par worked out again. */
export function readGarden(text) {
  const bad = 'This is not a garden file.';
  let data;
  try { data = JSON.parse(text); } catch { throw new Error(bad); }
  const n = data?.w;
  if (![5, 6, 7].includes(n) || data.h !== n || !Array.isArray(data.rows) || data.rows.length !== n
    || !data.rows.every((r) => typeof r === 'string' && r.length === n && /^[.T~maAbB]+$/.test(r))) throw new Error(bad);
  const garden = { name: String(data.name || 'Shared garden').trim().slice(0, 40) || 'Shared garden', w: n, h: n, rows: data.rows };
  const why = problem(garden);
  if (why) throw new Error(why);
  const answer = solve(garden, { maxDepth: 14, maxStates: 200_000 });
  if (!answer || !answer.moves.length) throw new Error('This garden cannot be solved.');
  return { ...garden, par: answer.moves.length };
}

export const stars = (moves, par) => (moves <= par ? 3 : moves <= par + 2 ? 2 : 1);
