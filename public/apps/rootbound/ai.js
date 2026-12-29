// The computer gardener. Sprout wanders, Sapling takes the best-looking root, Old growth weighs whole turns and your reply.
import { N, WATER, STONE, neighbours, costOf, frontier, legal, play } from './engine.js';

export const LEVELS = [
  { id: 'sprout', name: 'Sprout', blurb: 'Gentle: often wanders' },
  { id: 'sapling', name: 'Sapling', blurb: 'Steady: heads for good water' },
  { id: 'oldgrowth', name: 'Old growth', blurb: 'Sharp: plans the turn and your reply' },
];

/** Growth needed for the player to reach each free square. */
export function reachCost(s, player) {
  const dist = Array(N).fill(Infinity);
  const buckets = [[]]; // costs are small whole numbers, so a list per cost is enough
  for (let i = 0; i < N; i++) if (s.own[i] === player + 1) { dist[i] = 0; buckets[0].push(i); }
  for (let d = 0; d < buckets.length; d++) {
    for (const c of buckets[d] || []) {
      if (dist[c] !== d) continue;
      for (const n of neighbours[c]) {
        if (s.own[n] || s.terrain[n] === STONE || s.terrain[n] === WATER) continue;
        const next = d + costOf(s, n);
        if (next < dist[n]) { dist[n] = next; (buckets[next] ||= []).push(n); }
      }
    }
  }
  return dist;
}

/** How good the position looks for `me`: water in hand plus the water each side can expect from every pocket. */
export function judge(s, me) {
  if (s.over) return s.over.winner === me ? 100_000 + s.score[me] : s.over.winner === -1 ? 0 : -100_000 + s.score[me];
  const dist = [reachCost(s, 0), reachCost(s, 1)];
  const expect = [s.score[0], s.score[1]];
  for (let pocket = 0; pocket < N; pocket++) {
    if (s.terrain[pocket] !== WATER || !s.drops[pocket]) continue;
    const side = [0, 1].map((p) => {
      let touching = 0;
      let away = Infinity;
      for (const n of neighbours[pocket]) {
        if (s.own[n] === p + 1) touching++;
        else if (!s.own[n]) away = Math.min(away, dist[p][n]);
      }
      if (touching) return { wait: 0, rate: Math.min(2, touching) + (touching === 1 && away <= 2 ? 0.4 : 0), sure: 1 };
      return { wait: Math.ceil(away / 2), rate: 1.2, sure: Math.pow(0.86, Math.ceil(away / 2)) };
    });
    let left = s.drops[pocket];
    for (let t = 0; t < 14 && left > 0; t++) {
      const takes = side.map((x) => (t >= x.wait ? x.rate : 0));
      const sum = takes[0] + takes[1];
      if (!sum) continue;
      const share = Math.min(1, left / sum);
      for (const p of [0, 1]) expect[p] += takes[p] * share * side[p].sure * Math.pow(0.95, t);
      left -= sum * share;
    }
  }
  return (expect[me] - expect[1 - me]) * 10 + (frontier(s, me).length - frontier(s, 1 - me).length) * 0.3;
}

/** Every different way to play out the rest of this turn (same squares in another order count once). */
export function turns(state) {
  const me = state.turn;
  const found = new Map();
  const seen = new Set();
  const walk = (s, actions, cells) => {
    const key = cells.slice().sort((a, b) => a - b).join();
    if (seen.has(key) || seen.size > 1500) return;
    seen.add(key);
    if (s.over || s.turn !== me) { found.set(key, { actions, after: s }); return; }
    const moves = legal(s);
    if (!moves.length || actions.length >= 5) { walk(play(s, -1), [...actions, -1], [...cells, -1]); return; }
    for (const c of moves) walk(play(s, c), [...actions, c], [...cells, c]);
  };
  walk(state, [], []);
  return [...found.values()];
}

function oldGrowth(state, rand) {
  const me = state.turn;
  const options = turns(state).map((t) => ({ ...t, value: judge(t.after, me) + rand() * 0.01 }));
  options.sort((a, b) => b.value - a.value);
  let best = null;
  for (const option of options.slice(0, 16)) {
    let value = option.value;
    if (!option.after.over) {
      let reply = option.after;
      for (const a of stepwise(option.after, 'reply', rand)) reply = play(reply, a);
      value = (judge(reply, me) + option.value) / 2;
    }
    if (!best || value > best.value) best = { ...option, value };
  }
  return best ? best.actions : [-1];
}

/** One square at a time: the best-looking one (Sapling), or a wandering one (Sprout). */
function stepwise(state, level, rand) {
  const me = state.turn;
  let s = state;
  const actions = [];
  while (!s.over && s.turn === me) {
    const moves = legal(s);
    let pick = -1;
    if (moves.length) {
      if (level === 'sprout' && rand() < 0.45) pick = moves[Math.floor(rand() * moves.length)];
      else {
        let top = -Infinity;
        for (const c of moves) {
          const v = judge(play(s, c), me) + (level === 'reply' ? 0 : rand() * (level === 'sprout' ? 40 : 6));
          if (v > top) { top = v; pick = c; }
        }
      }
    }
    actions.push(pick);
    s = play(s, pick);
  }
  return actions;
}

/** The actions for the whole of the current turn at this level. */
export function chooseTurn(state, level, rand = Math.random) {
  if (state.over) return [];
  return level === 'oldgrowth' ? oldGrowth(state, rand) : stepwise(state, level, rand);
}
