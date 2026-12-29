// Rootbound: your roots against the computer's, racing for the water under the forest floor.
import { html, render, useState, useEffect, useRef, useMemo, usePref, Button, IconButton, Segmented, cls } from '@os/ui';
import { replay, legal, frontier, costOf, sip, neighbours, W, H, STONE, WATER, CLAY, MAX_ROUNDS } from './engine.js';
import { chooseTurn, LEVELS } from './ai.js';
import { Soil, cellLabel } from './board.js';
import { isPhone, isTouch } from '/core/device.js';
import { chime } from './sound.js';

const SEEDS_START = W + 1; // the keyboard cursor starts just under your seedling
const newSeed = () => Math.floor(Math.random() * 1_000_000);
const levelName = (id) => LEVELS.find((l) => l.id === id)?.name || id;
const EMPTY_STATS = { played: 0, won: 0, lost: 0, drawn: 0, streak: 0, best: 0, margin: 0 };
const WHY = {
  majority: 'holds more than half of all the water',
  dry: 'The last pocket ran dry.',
  stuck: 'No root can grow any further.',
  season: `The season ended after ${MAX_ROUNDS} rounds.`,
};

function addResult(old = EMPTY_STATS, state) {
  const { winner } = state.over;
  const streak = winner === 0 ? old.streak + 1 : 0;
  return {
    played: old.played + 1,
    won: old.won + (winner === 0 ? 1 : 0),
    lost: old.lost + (winner === 1 ? 1 : 0),
    drawn: old.drawn + (winner === -1 ? 1 : 0),
    streak,
    best: Math.max(old.best, streak),
    margin: Math.max(old.margin, winner === 0 ? state.score[0] - state.score[1] : 0),
  };
}

function showHelp(ctx) {
  return ctx.modal(({ close }) => html`
    <h3>How to play Rootbound</h3>
    <div class="body rootbound-help">
      <p>Your seedling is top left (<b>Y</b>), the computer's top right (<b>C</b>). Drink <b>more than half of all the water</b> to win.</p>
      <p>Each turn you have <b>2 growth</b> (only 1 on the very first turn, because you go first). ${isTouch() ? 'Tap' : 'Click'} a dashed square beside your roots:</p>
      <ul>
        <li><b>Loam</b> costs 1, <b>clay</b> (striped) costs 2.</li>
        <li><b>Compost</b> costs 1 and gives 2 back.</li>
        <li><b>Stone</b>, water and the other roots block the way, so you can fence the computer off.</li>
      </ul>
      <p>When your turn ends, every water pocket beside your roots gives you <b>1 drop</b>, or <b>2</b> if two of your squares touch it. Pockets run out, so get there first.</p>
      <p>The turn ends by itself when growth runs out, or ${isTouch() ? 'tap' : 'press'} <b>End turn</b>.</p>
      ${isTouch()
        ? html`<p><b>Fingers:</b> tap any other square to read what is there.</p>`
        : html`<p><b>Keys:</b> arrows move, Enter or Space grows, E ends the turn, U or Ctrl+Z undoes, H hints, N starts a new game.</p>`}
    </div>
    <div class="actions"><${Button} variant="primary" onClick=${() => close()}>Got it<//></div>`);
}

function showStats(ctx, stats, reset) {
  return ctx.modal(({ close }) => html`
    <h3>Statistics</h3>
    <div class="body"><table class="grid rootbound-stats">
      <tr><th>Level</th><th>Played</th><th>Won</th><th>Lost</th><th>Drawn</th><th>Streak</th><th>Best streak</th><th>Best margin</th></tr>
      ${LEVELS.map((l) => {
        const r = stats[l.id] || EMPTY_STATS;
        return html`<tr data-level=${l.id}><td>${l.name}</td><td>${r.played}</td><td>${r.won}</td><td>${r.lost}</td><td>${r.drawn}</td><td>${r.streak}</td><td>${r.best}</td><td>${r.margin}</td></tr>`;
      })}
    </table></div>
    <div class="actions">
      <${Button} variant="danger" onClick=${async () => { if (await ctx.confirm('Set every number back to zero?', { title: 'Reset statistics', ok: 'Reset', danger: true })) { reset(); close(); } }}>Reset statistics<//>
      <${Button} variant="primary" onClick=${() => close()}>Close<//>
    </div>`, { wide: true });
}

function whyNot(s, cell) {
  if (s.own[cell]) return 'There is already a root there.';
  if (s.terrain[cell] === STONE) return 'Stone: no root can pass.';
  if (s.terrain[cell] === WATER) return 'Roots drink from beside a pocket, not inside it.';
  if (!neighbours[cell].some((n) => s.own[n] === 1)) return 'Roots only grow from your own roots: pick a square beside them.';
  if (costOf(s, cell) > s.growth) return 'Clay needs 2 growth. End the turn and try next time.';
  return 'You cannot grow there.';
}

function Rootbound({ ctx }) {
  const [level, setLevel] = usePref(ctx, 'level', 'sapling');
  const [game, setGame] = usePref(ctx, 'game', null);
  const [stats, setStats] = usePref(ctx, 'stats', {});
  const [muted, setMuted] = usePref(ctx, 'muted', false);
  const current = useMemo(() => game || { seed: newSeed(), level, actions: [], recorded: false }, [game]);
  const full = useMemo(() => replay(current.seed, current.actions), [current]);
  const [shown, setShown] = useState(current.actions.length); // how many actions are on screen (the computer's play out one by one)
  const [cursor, setCursor] = useState(SEEDS_START);
  const [keys, setKeys] = useState(false);
  const [hint, setHint] = useState([]);
  const [message, setMessage] = useState('');
  const [peek, setPeek] = useState(false); // the finished board, without the result card over it
  const root = useRef();
  const count = Math.min(shown, current.actions.length);
  const view = useMemo(() => (count === current.actions.length ? full.state : replay(current.seed, current.actions.slice(0, count)).state), [full, count]);
  const animating = count < current.actions.length;
  const thinking = !full.state.over && full.state.turn === 1;
  const yours = !animating && !thinking && !view.over;

  const sound = (notes, opts) => { if (!muted && ctx.settings.get('sounds', true)) chime(notes, opts); };
  const save = (actions, extra) => setGame({ ...current, actions, ...extra });

  useEffect(() => { if (!game) setGame(current); root.current?.focus(); }, []);
  // Coming back to the window (dock, taskbar, title bar) gives the keys back to the soil.
  useEffect(() => {
    const frame = ctx.window.el;
    const give = (e) => { if (e.target === frame) root.current?.focus({ preventScroll: true }); };
    frame.addEventListener('focus', give);
    return () => frame.removeEventListener('focus', give);
  }, []);

  // The computer chooses its whole turn at once; it is saved straight away and then shown square by square.
  useEffect(() => {
    if (!thinking || animating) return undefined;
    const t = setTimeout(() => save([...current.actions, ...chooseTurn(full.state, current.level)]), 350);
    return () => clearTimeout(t);
  }, [current, thinking, animating]);

  useEffect(() => {
    if (!animating) return undefined;
    const t = setTimeout(() => { setShown(count + 1); sound([196 + (count % 3) * 30], { type: 'triangle' }); }, 380);
    return () => clearTimeout(t);
  }, [count, animating]);

  // Count the finished game once.
  useEffect(() => {
    if (!view.over || animating || current.recorded) return;
    setStats((all) => ({ ...all, [current.level]: addResult(all[current.level], view) }));
    save(current.actions, { recorded: true });
    if (view.over.winner === 0) sound([392, 523, 659, 784, 1047], { gap: 0.12, length: 0.5 });
    else sound([330, 262, 196], { gap: 0.18, length: 0.5, type: 'triangle' });
  }, [view.over, animating, current.recorded]);

  const act = (action) => {
    const next = [...current.actions, action];
    const after = replay(current.seed, next);
    setShown(next.length);
    // Following the numbered squares keeps the rest of the hint up until the turn passes.
    setHint((h) => (h[0] === action && after.state.turn === 0 && !after.state.over ? h.slice(1) : []));
    setMessage('');
    save(next);
    const drank = after.state.turn !== full.state.turn || after.state.over ? after.state.last[0]?.drank : null;
    if (drank && Object.keys(drank).length) sound([880, 1175, 1319], { gap: 0.08 });
    else sound([action === -1 ? 247 : 294], { type: 'triangle' });
  };
  const grow = (cell) => {
    if (!yours) return;
    if (!legal(full.state).includes(cell)) {
      // What a square holds is otherwise only in its hover title.
      const what = isTouch() ? cellLabel(full.state, cell).replace(/^.*?: /, '').replace(/^./, (c) => c.toUpperCase()) + '. ' : '';
      setMessage(what + whyNot(full.state, cell));
      sound([130], { type: 'triangle' });
      return;
    }
    act(cell);
  };
  const endTurn = () => { if (yours) act(-1); };

  const lastMine = full.actors.lastIndexOf(0);
  const canUndo = lastMine >= 0 && !current.recorded && !view.over && !animating;
  const undo = () => {
    if (!canUndo) return;
    setShown(lastMine);
    setHint([]);
    setMessage('Taken back.');
    save(current.actions.slice(0, lastMine));
  };
  const askHint = () => {
    if (!yours) return;
    const cells = chooseTurn(full.state, 'oldgrowth', () => 0.5).filter((c) => c >= 0);
    setHint(cells);
    setMessage(cells.length ? `Try the numbered square${cells.length > 1 ? 's, in order' : ''}.` : 'Nothing useful to grow: end the turn.');
  };
  const inPlay = current.actions.length > 0 && !full.state.over;
  const start = async (nextLevel = level, seed = newSeed()) => {
    if (inPlay && !(await ctx.confirm('The game in progress will be dropped.', { title: 'Start a new game?', ok: 'New game' }))) return;
    setLevel(nextLevel);
    setGame({ seed, level: nextLevel, actions: [], recorded: false });
    setShown(0);
    setPeek(false);
    setHint([]);
    const picked = LEVELS.find((l) => l.id === nextLevel);
    setMessage(isTouch() && nextLevel !== current.level ? `${picked.name}. ${picked.blurb}.` : '');
    setCursor(SEEDS_START);
    root.current?.focus();
  };

  const onKey = (e) => {
    const k = e.key.toLowerCase();
    const step = { arrowup: -W, arrowdown: W, arrowleft: -1, arrowright: 1 }[k];
    const onButton = e.target.closest?.('button');
    if (step) {
      e.preventDefault();
      setKeys(true);
      setCursor((c) => {
        const x = c % W;
        if (k === 'arrowleft') return x ? c - 1 : c;
        if (k === 'arrowright') return x < W - 1 ? c + 1 : c;
        return c + step >= 0 && c + step < W * H ? c + step : c;
      });
    } else if ((k === 'enter' || k === ' ') && !onButton) { e.preventDefault(); setKeys(true); grow(cursor); }
    else if (k === 'u' || (k === 'z' && (e.ctrlKey || e.metaKey))) { e.preventDefault(); undo(); }
    else if (e.ctrlKey || e.metaKey || e.altKey) return;
    else if (k === 'e') endTurn();
    else if (k === 'h') askHint();
    else if (k === 'n') start();
  };
  const back = () => root.current?.focus();

  const s = view;
  const [mine, theirs] = s.score;
  const needed = Math.floor(s.total / 2) + 1;
  const left = s.drops.reduce((a, b) => a + b, 0);
  // What each side's roots would drink if its turn ended now.
  const intake = [0, 1].map((p) => s.drops.reduce((sum, d, i) => sum + (d ? sip(s, i, p) : 0), 0));
  const report = (p) => {
    const t = s.last[p];
    if (!t) return null;
    const got = Object.values(t.drank).reduce((a, b) => a + b, 0);
    return `${p ? 'Computer' : 'You'} grew ${t.grew.length} and drank ${got}.`;
  };
  const touch = isTouch();
  const phone = isPhone();
  const press = touch ? 'tap' : 'press';
  const say = message || (s.over ? 'Game over.' : animating || thinking ? 'The computer is growing…'
    : !legal(s).length ? (frontier(s, 0).length ? `Not enough growth for that clay: ${press} End turn.` : `Your roots have no room left: ${press} End turn.`)
      : s.round === 1 ? `${touch ? 'Tap' : 'Click'} a dashed square beside your roots. You go first, so only 1 growth. Roots next to a blue pool drink it.`
        : `Your turn (${s.growth} growth): ${touch ? 'tap' : 'click'} a dashed square beside your roots. Roots next to a blue pool drink it.`);
  const stats_ = async () => { await showStats(ctx, stats, () => setStats({})); back(); };
  const help = async () => { await showHelp(ctx); back(); };
  const moreMenu = (e) => ctx.contextMenu(e, [
    { label: 'How to play', icon: 'help-circle', onClick: help },
    { label: 'Statistics', icon: 'bar-chart-3', onClick: stats_ },
    { label: muted ? 'Turn sounds on' : 'Turn sounds off', icon: muted ? 'volume-x' : 'volume-2', onClick: () => setMuted(!muted) },
  ]);

  return html`<div class="app rootbound" ref=${root} tabindex="0" onKeyDown=${onKey}>
    <div class="toolbar">
      <${Button} icon="refresh-cw" title="New game" aria-label="New game" onClick=${() => start()}>${phone ? '' : 'New game'}<//>
      <${Segmented} options=${LEVELS.map((l) => ({ value: l.id, label: l.name, title: l.blurb }))} value=${current.level}
        onChange=${(id) => { if (id !== current.level) start(id); }} />
      <div class="spacer"></div>
      <${IconButton} icon="undo-2" title="Undo (U)" disabled=${!canUndo} onClick=${() => { undo(); back(); }} />
      <${IconButton} icon="sparkles" title="Hint (H)" disabled=${!yours} onClick=${() => { askHint(); back(); }} />
      ${phone ? html`<${IconButton} icon="more-horizontal" title="More: how to play, statistics, sound" onClick=${moreMenu} />` : html`
      <${IconButton} icon="bar-chart-3" title="Statistics" onClick=${stats_} />
      <${IconButton} icon=${muted ? 'volume-x' : 'volume-2'} title=${muted ? 'Turn sounds on' : 'Turn sounds off'} onClick=${() => { setMuted(!muted); back(); }} />
      <${IconButton} icon="help-circle" title="How to play" onClick=${help} />`}
    </div>
    <div class="rootbound-row">
      <div class="rootbound-stage">
        <${Soil} s=${s} can=${yours ? legal(s) : []} hint=${yours ? hint : []} cursor=${keys ? cursor : null}
          onCell=${(c) => { setKeys(false); setCursor(c); back(); grow(c); }} />
        ${s.over && !animating && !peek && html`<div class="rootbound-over" role="dialog" aria-label="Game over">
          <h2>${s.over.winner === 0 ? 'You win!' : s.over.winner === 1 ? 'The computer wins' : 'A draw'}</h2>
          <p>${s.over.why === 'majority' ? `${s.over.winner ? 'It' : 'You'} ${s.over.winner ? WHY.majority : 'hold more than half of all the water'}.` : WHY[s.over.why]}</p>
          <p class="rootbound-final">${mine} to ${theirs}</p>
          <div class="row wrap"><${Button} variant="primary" icon="refresh-cw" onClick=${() => start(current.level)}>Play again<//>
          <${Button} icon="repeat" title="A rematch on the very same map" onClick=${() => start(current.level, current.seed)}>Same patch<//>
          <${Button} icon="bar-chart-3" onClick=${async () => { await showStats(ctx, stats, () => setStats({})); back(); }}>Statistics<//>
          <${Button} icon="eye" variant="ghost" onClick=${() => { setPeek(true); back(); }}>See the board<//></div>
        </div>`}
      </div>
      <aside class="rootbound-side">
        <div class="rootbound-scores">
          <div class=${cls('rootbound-score you', s.turn === 0 && !s.over && 'turn')}><span>You</span><small title="Drops your roots drink at the end of each turn">+${intake[0]} a turn</small><b data-score="you">${mine}</b></div>
          <div class=${cls('rootbound-score foe', s.turn === 1 && !s.over && 'turn')}><span>Computer</span><small title="Drops its roots drink at the end of each turn">+${intake[1]} a turn</small><b data-score="foe">${theirs}</b></div>
        </div>
        <div class="rootbound-meter" aria-hidden="true"><i class="you" style=${`width:${(mine / s.total) * 100}%`}></i><i class="foe" style=${`width:${(theirs / s.total) * 100}%`}></i><u></u></div>
        <div class="small muted rootbound-need">First to ${needed} of ${s.total} drops · ${left} left · round ${s.round} · ${levelName(current.level)}</div>
        <div class="rootbound-growth" aria-label=${`Growth left: ${yours ? s.growth : 0}`}>Growth
          ${Array.from({ length: Math.max(2, s.growth) }, (_, i) => html`<i class=${cls(yours && i < s.growth && 'on')}></i>`)}</div>
        ${s.over && !animating && peek ? html`<${Button} variant="primary" icon="trophy" onClick=${() => setPeek(false)}>Show result<//>`
          : html`<${Button} variant="primary" icon="check" disabled=${!yours} onClick=${() => { endTurn(); back(); }}>End turn<//>`}
        <div class="rootbound-log small" role="log">${[report(0), report(1)].filter(Boolean).map((line) => html`<div>${line}</div>`)}</div>
        <div class="rootbound-key small muted">
          <span><i class="loam"></i>loam 1</span><span><i class="clay"></i>clay 2</span><span><i class="stone"></i>stone</span>
          <span><i class="water"></i>water (drops)</span><span><i class="compost"></i>compost +2</span>
        </div>
      </aside>
    </div>
    <div class="statusbar rootbound-say" role="status">${say}</div>
  </div>`;
}

export default function mount(el, ctx) {
  if (!document.getElementById('css-rootbound')) document.head.append(Object.assign(document.createElement('link'), { id: 'css-rootbound', rel: 'stylesheet', href: '/apps/rootbound/style.css' }));
  render(html`<${Rootbound} ctx=${ctx} />`, el);
  return () => render(null, el);
}
