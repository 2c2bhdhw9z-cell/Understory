// The rules of Rootbound. No DOM here: the tests run it in Node.
//
// Two seedlings share one patch of soil. On your turn you have 2 growth: a root grows into a free square beside one of
// your roots (loam costs 1, clay 2; compost costs 1 and gives 2 back). The very first turn has only 1 growth.
// When the turn ends you drink from every water
// pocket your roots touch: 1 drop, or 2 where two of your squares touch it. More than half of all the water wins.
export const W = 9;
export const H = 9;
export const N = W * H;
export const SEEDS = [1, 7]; // top row: you on the left, the computer on the right
export const GROWTH = 2;
export const MAX_ROUNDS = 30;
export const LOAM = 0, CLAY = 1, STONE = 2, WATER = 3, COMPOST = 4;
export const TERRAIN = ['loam', 'clay', 'stone', 'water', 'compost'];

export const neighbours = Array.from({ length: N }, (_, i) => {
  const x = i % W;
  const y = (i - x) / W;
  return [y > 0 && i - W, x < W - 1 && i + 1, y < H - 1 && i + W, x > 0 && i - 1].filter((n) => n !== false);
});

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

const mirror = (i) => i - (i % W) + (W - 1 - (i % W));
const apart = (a, b) => Math.abs((a % W) - (b % W)) + Math.abs(Math.floor(a / W) - Math.floor(b / W));

/** A patch of soil that is the same seen from either side, with every pocket reachable by both seedlings. */
export function soil(seed) {
  const rand = rng(seed);
  for (;;) {
    const terrain = Array(N).fill(LOAM);
    const drops = Array(N).fill(0);
    const pockets = [];
    const left = [...Array(N).keys()].filter((i) => i % W < 4 && SEEDS.every((s) => apart(i, s) > 1));
    const middle = [...Array(H).keys()].map((y) => y * W + 4);
    const take = (list, ok = () => true) => {
      const fit = list.filter((i) => terrain[i] === LOAM && ok(i));
      return fit.length ? fit[Math.floor(rand() * fit.length)] : null;
    };
    const roomy = (i) => SEEDS.every((s) => apart(i, s) > 3) && pockets.every((p) => apart(i, p) > 2 && apart(mirror(i), p) > 2);
    const pocket = (list, lo, hi) => {
      const i = take(list, roomy);
      if (i === null) return;
      const amount = lo + Math.floor(rand() * (hi - lo + 1));
      for (const c of new Set([i, list === middle ? i : mirror(i)])) { terrain[c] = WATER; drops[c] = amount; pockets.push(c); }
    };
    pocket(middle, 9, 12);
    pocket(left, 5, 8);
    pocket(left, 4, 7);
    pocket(left, 3, 6);
    const scatter = (kind, pairs, mids) => {
      for (let n = 0; n < pairs; n++) { const i = take(left); if (i !== null) terrain[i] = terrain[mirror(i)] = kind; }
      for (let n = 0; n < mids; n++) { const i = take(middle); if (i !== null) terrain[i] = kind; }
    };
    scatter(STONE, 4, 2);
    scatter(CLAY, 6, 2);
    scatter(COMPOST, 2, 0);
    const reach = new Set([SEEDS[0]]);
    for (const c of reach) for (const n of neighbours[c]) if (terrain[n] !== STONE && terrain[n] !== WATER) reach.add(n);
    if (pockets.length >= 5 && reach.has(SEEDS[1]) && pockets.every((p) => neighbours[p].some((n) => reach.has(n)))) return { terrain, drops };
  }
}

export function newGame(seed) {
  const { terrain, drops } = soil(seed);
  const own = Array(N).fill(0);
  const parent = Array(N).fill(-1);
  own[SEEDS[0]] = 1;
  own[SEEDS[1]] = 2;
  return {
    seed, terrain, drops, own, parent, score: [0, 0], total: drops.reduce((a, b) => a + b, 0),
    turn: 0, growth: 1, round: 1, over: null, last: [null, null], // going first is worth a lot, so turn one is short
    current: { grew: [], drank: {} },
  };
}

export const clone = (s) => ({
  ...s, terrain: s.terrain.slice(), drops: s.drops.slice(), own: s.own.slice(), parent: s.parent.slice(), score: s.score.slice(),
  last: s.last.slice(), current: { grew: s.current.grew.slice(), drank: { ...s.current.drank } },
});

export const costOf = (s, cell) => (s.terrain[cell] === CLAY ? 2 : 1);
const open = (s, cell) => !s.own[cell] && s.terrain[cell] !== STONE && s.terrain[cell] !== WATER;

/** Free squares beside the player's roots, whatever they cost. */
export function frontier(s, player) {
  const out = [];
  for (let i = 0; i < N; i++) if (open(s, i) && neighbours[i].some((n) => s.own[n] === player + 1)) out.push(i);
  return out;
}

export const legal = (s) => (s.over ? [] : frontier(s, s.turn).filter((c) => costOf(s, c) <= s.growth));

/** How many drops the player takes from a pocket at the end of a turn. */
export function sip(s, pocket, player) {
  let touching = 0;
  for (const n of neighbours[pocket]) if (s.own[n] === player + 1) touching++;
  return Math.min(s.drops[pocket], touching, 2);
}

function decide(s, why) {
  const [a, b] = s.score;
  s.over = { winner: a === b ? -1 : a > b ? 0 : 1, why };
}

function finishTurn(s) {
  const p = s.turn;
  for (let i = 0; i < N; i++) {
    if (s.terrain[i] !== WATER) continue;
    const n = sip(s, i, p);
    if (!n) continue;
    s.drops[i] -= n;
    s.score[p] += n;
    s.current.drank[i] = n;
  }
  s.last[p] = s.current;
  s.current = { grew: [], drank: {} };
  if (s.score[p] * 2 > s.total) { s.over = { winner: p, why: 'majority' }; return; }
  if (s.drops.every((d) => !d)) { decide(s, 'dry'); return; }
  if (p === 1) s.round++;
  if (s.round > MAX_ROUNDS) { s.round = MAX_ROUNDS; decide(s, 'season'); return; }
  s.turn = 1 - p;
  s.growth = GROWTH;
  // Nobody can grow any more: let the roots drink until the pockets they hold are empty.
  if (!frontier(s, 0).length && !frontier(s, 1).length) {
    const thirsty = s.drops.some((d, i) => d && (sip(s, i, 0) || sip(s, i, 1)));
    if (thirsty) finishTurn(s);
    else decide(s, 'stuck');
  }
}

/** Plays one action on a copy: a square to grow into, or -1 to end the turn. Returns null when not allowed. */
export function play(state, action) {
  if (state.over) return null;
  const s = clone(state);
  if (action === -1) { finishTurn(s); return s; }
  if (!legal(s).includes(action)) return null;
  const p = s.turn;
  s.growth -= costOf(s, action);
  if (s.terrain[action] === COMPOST) { s.growth += 2; s.terrain[action] = LOAM; }
  s.own[action] = p + 1;
  s.parent[action] = neighbours[action].find((n) => s.own[n] === p + 1 && (s.parent[n] >= 0 || n === SEEDS[p]));
  s.current.grew.push(action);
  if (!legal(s).length) finishTurn(s);
  return s;
}

/** The whole game from its seed and the list of actions, with who made each one. */
export function replay(seed, actions) {
  let state = newGame(seed);
  const actors = [];
  for (const a of actions) {
    const next = play(state, a);
    if (!next) break;
    actors.push(state.turn);
    state = next;
  }
  return { state, actors };
}
