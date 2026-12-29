// Fireflies: hang a lantern, and every firefly that can see it flies over. Bring each one to a bloom.
import { html, render, useState, useEffect, useRef, useMemo, usePref, Button, IconButton, Icon, cls, fmt } from '@os/ui';
import { parse, flash, solved, solve, generate, hash, stars, readGarden } from './engine.js';
import { CHAPTERS, LEVELS } from './levels.js';
import { chime } from './sound.js';
import { Board } from './board.js';
import { Workshop, freeName } from './workshop.js';
import { isTouch } from '/core/device.js';

const DAILY = { w: 6, h: 6, trees: 4, ponds: 2, moss: 1, a: 2, b: 1, minPar: 5, maxPar: 7 };
// Drawn, not typed: not every computer's fonts have star characters.
const Stars = ({ n, size = 14 }) => html`<span class="fireflies-stars" role="img" aria-label=${`${n} of 3 stars`} data-stars=${n}>
  ${[1, 2, 3].map((k) => html`<${Icon} name="star" size=${size} class=${k <= n ? 'on' : 'off'} />`)}</span>`;

function replay(p, moves) {
  let pos = p.flies.map((f) => f.at);
  const done = [];
  for (const at of moves) {
    const f = flash(p, pos, at);
    if (!f || !f.moved) break;
    pos = f.next;
    done.push(at);
  }
  return { pos, moves: done };
}

const dayCache = new Map();
function dailyLevel(day) {
  if (!dayCache.has(day)) {
    let level = null;
    for (let n = 0; !level && n < 5; n++) level = generate(hash(`${day}#${n}`), DAILY);
    dayCache.set(day, { ...level, name: `Puzzle of ${day}` });
  }
  return dayCache.get(day);
}

/** The tips were written for a mouse. */
const tapWords = (text) => (isTouch() ? text.replace(/\bClick\b/g, 'Tap').replace(/\bclick\b/g, 'tap') : text);

function showHelp(ctx) {
  return ctx.modal(({ close }) => html`
    <h3>How to play Fireflies</h3>
    <div class="body fireflies-help">
      <p><b>Goal:</b> get every firefly to rest on a bloom of its colour.</p>
      <p>${isTouch() ? 'Tap' : 'Click'} a free square to light your lantern there. It shines up, down, left and right. The <b>first firefly on each beam</b> sees it and flies straight toward it.</p>
      <p>If <b>one</b> firefly sees the light, it lands on the lantern. If <b>two or more</b> see it, they all stop one square short.</p>
      <ul>
        <li><b>Tree:</b> blocks light and flight.</li>
        <li><b>Pond:</b> light and fireflies cross it, but no lantern can hang there.</li>
        <li><b>Moss:</b> a firefly flying onto it stops there.</li>
      </ul>
      <p><b>Stars:</b> three for the fewest possible lanterns (without a hint), two for up to two more, one for finishing.</p>
      ${isTouch()
        ? html`<p><b>Fingers:</b> tap a square to light it. Touch and hold one first to see where the fireflies would fly.</p>`
        : html`<p><b>Keys:</b> arrows move, Enter or Space lights, U or Ctrl+Z undoes, R restarts, H hints, N next puzzle.</p>`}
    </div>
    <div class="actions"><${Button} variant="primary" onClick=${() => close()}>Got it<//></div>`);
}

function Play({ ctx, puzzle, board, save, record, best, onBack, onNext, muted, setMuted }) {
  const p = useMemo(() => parse(puzzle.level), [puzzle.key]);
  const { pos, moves } = useMemo(() => replay(p, board?.moves || []), [p, board]);
  const hinted = !!board?.hinted;
  const done = solved(p, pos);
  const [cursor, setCursor] = useState(0);
  const [hover, setHover] = useState(null);
  const [keys, setKeys] = useState(false); // show the keyboard cursor only once it is used
  const [effect, setEffect] = useState(null);
  const [hint, setHint] = useState(null);
  const [message, setMessage] = useState('');
  const [thinking, setThinking] = useState(false);
  const root = useRef();
  const timer = useRef(null);

  const sound = (notes, opts) => { if (!muted && ctx.settings.get('sounds', true)) chime(notes, opts); };
  const clear = () => { setHint(null); setMessage(''); };

  useEffect(() => { root.current?.focus(); setHint(null); setMessage(''); setEffect(null); setCursor(0); }, [puzzle.key]);
  useEffect(() => () => clearTimeout(timer.current), []);
  // Coming back to the window (dock, taskbar, title bar) gives the keys back to the garden.
  useEffect(() => {
    const frame = ctx.window.el;
    const give = (e) => { if (e.target === frame) root.current?.focus({ preventScroll: true }); };
    frame.addEventListener('focus', give);
    return () => frame.removeEventListener('focus', give);
  }, []);

  const preview = (at) => {
    if (done || thinking) return;
    const f = flash(p, pos, at);
    setHint(null);
    setHover(at);
    setMessage(f?.moved ? 'This is where they would fly. Tap the square to light it.' : 'Nothing would move from that square.');
  };
  const light = (at) => {
    if (done || thinking) return;
    if (isTouch()) setHover(null);
    const f = flash(p, pos, at);
    if (!f) {
      setMessage(p.terrain[at] === 'T' ? 'A tree stands there.' : p.terrain[at] === '~' ? 'A lantern cannot hang over water.' : 'A firefly is sitting there.');
      sound([150], { type: 'triangle' });
      return;
    }
    if (!f.moved) { setMessage(f.called.length ? 'They are already as close as they can get.' : 'No firefly can see that spot.'); sound([150], { type: 'triangle' }); return; }
    const next = [...moves, at];
    clear();
    setEffect({ at, beams: f.beams, n: next.length });
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setEffect(null), 700);
    save({ moves: next, hinted });
    if (solved(p, f.next)) {
      record(next.length, stars(next.length, puzzle.level.par) - (hinted && next.length <= puzzle.level.par ? 1 : 0));
      sound([523, 659, 784, 1047, 1319], { gap: 0.11, length: 0.5 });
    } else sound(f.called.map((_, i) => 440 + i * 165));
  };
  const undo = () => { if (moves.length) { clear(); setEffect(null); save({ moves: moves.slice(0, -1), hinted }); sound([392, 294]); } };
  const restart = () => { clear(); setEffect(null); save({ moves: [], hinted: false }); };
  const askHint = () => {
    if (done || thinking) return;
    setThinking(true);
    setMessage('Listening to the forest…');
    setTimeout(() => {
      const answer = solve(p, { from: pos, maxDepth: 16, maxStates: 400_000 });
      setThinking(false);
      if (!answer) { setHint(null); setMessage(answer === false ? 'Too tangled to work out from here. Try undo.' : 'There is no way home from here. Undo or restart.'); return; }
      const at = answer.moves[0];
      setHint(at);
      setCursor(at);
      setMessage(`Light row ${Math.floor(at / p.w) + 1}, column ${(at % p.w) + 1}. ${answer.moves.length} lantern${answer.moves.length === 1 ? '' : 's'} to go from here. With a hint this run earns two stars at most.`);
      save({ moves, hinted: true });
    }, 30);
  };

  const onKey = (e) => {
    const k = e.key.toLowerCase();
    const step = { arrowup: [0, -1], arrowdown: [0, 1], arrowleft: [-1, 0], arrowright: [1, 0] }[k];
    if (step) {
      e.preventDefault();
      setKeys(true);
      setCursor((c) => {
        const x = Math.min(p.w - 1, Math.max(0, (c % p.w) + step[0]));
        const y = Math.min(p.h - 1, Math.max(0, Math.floor(c / p.w) + step[1]));
        return y * p.w + x;
      });
    } else if ((k === 'enter' || k === ' ') && (e.target === root.current || e.target.closest?.('.fireflies-board'))) {
      e.preventDefault();
      setKeys(true);
      if (done) onNext?.(); else light(cursor);
    } else if (k === 'u' || k === 'backspace' || (k === 'z' && (e.ctrlKey || e.metaKey))) { e.preventDefault(); undo(); }
    else if (e.ctrlKey || e.metaKey || e.altKey) return;
    else if (k === 'r') restart();
    else if (k === 'h') askHint();
    else if (k === 'n') onNext?.();
  };

  const won = done && moves.length ? stars(moves.length, puzzle.level.par) - (hinted && moves.length <= puzzle.level.par ? 1 : 0) : 0;
  const look = keys ? cursor : hover ?? hint; // pointing elsewhere previews that square, even after a hint
  return html`<div class="fireflies-play" ref=${root} tabindex="0" onKeyDown=${onKey}>
    <div class="toolbar">
      <${Button} icon="chevron-left" variant="ghost" onClick=${onBack}>Puzzles<//>
      <span class="title ellipsis fireflies-name">${puzzle.title}</span>
      <div class="spacer"></div>
      <span class="chip fireflies-moves" aria-live="polite">Lanterns ${moves.length}</span>
      <span class="chip fireflies-par">Best possible ${puzzle.level.par}</span>
      <${IconButton} class="fireflies-act" icon="undo-2" title="Undo (U)" disabled=${!moves.length} onClick=${() => { undo(); root.current.focus(); }} />
      <${IconButton} icon="rotate-ccw" title="Restart (R)" disabled=${!moves.length} onClick=${() => { restart(); root.current.focus(); }} />
      <${IconButton} icon="sparkles" title="Hint (H)" disabled=${done} onClick=${() => { askHint(); root.current.focus(); }} />
      <${IconButton} icon=${muted ? 'volume-x' : 'volume-2'} title=${muted ? 'Turn sounds on' : 'Turn sounds off'} onClick=${() => { setMuted(!muted); root.current.focus(); }} />
      <${IconButton} icon="help-circle" title="How to play" onClick=${async () => { await showHelp(ctx); root.current?.focus(); }} />
    </div>
    <div class="fireflies-stage">
      <${Board} p=${p} pos=${pos} effect=${effect} hint=${hint} cursor=${keys ? cursor : null} look=${done ? null : look}
        onCell=${(at) => { setKeys(false); setCursor(at); root.current.focus(); light(at); }} onHover=${setHover} onHold=${preview} />
      ${done && moves.length > 0 && html`<div class="fireflies-win" role="dialog" aria-label="Puzzle solved">
        <div class="fireflies-bigstars"><${Stars} n=${won} size=${38} /></div>
        <h2>All home</h2>
        <p>Solved with ${moves.length} lantern${moves.length === 1 ? '' : 's'}. Best possible: ${puzzle.level.par}.${best ? ` Your record: ${best.moves}.` : ''}</p>
        <div class="row wrap fireflies-winbtns">
          ${onNext && html`<${Button} variant="primary" icon="arrow-right" onClick=${onNext}>Next puzzle<//>`}
          <${Button} icon="rotate-ccw" onClick=${() => { restart(); root.current.focus(); }}>Play again<//>
          <${Button} onClick=${onBack}>All puzzles<//>
        </div>
      </div>`}
    </div>
    <div class="statusbar fireflies-say" role="status">${message || tapWords(puzzle.level.tip || 'Bring every firefly to a flower of its colour: click a square to light your lantern there.')}</div>
  </div>`;
}

function Home({ ctx, progress, day, daily, gardens, open, next }) {
  const total = LEVELS.reduce((sum, _, i) => sum + (progress[`c${i + 1}`]?.stars || 0), 0);
  const finished = LEVELS.filter((_, i) => progress[`c${i + 1}`]).length;
  const today = progress[`day:${day}`];
  // The streak counts puzzles solved on their own day; catching up later earns stars but not a streak.
  const onTime = (d) => progress[`day:${d}`]?.on === d;
  let streak = 0;
  for (let t = new Date(); streak <= 3660; t.setDate(t.getDate() - 1)) {
    if (onTime(fmt.iso(t.getTime()))) streak++;
    else if (fmt.iso(t.getTime()) !== day) break;
  }
  const earlier = [1, 2, 3, 4, 5, 6].map((back) => { const t = new Date(); t.setDate(t.getDate() - back); return t.getTime(); });
  return html`<div class="fireflies-home">
    <header class="fireflies-hero">
      <div class="grow"><h1>Fireflies</h1><p>Hang a lantern. Call them home.</p></div>
      <div class="fireflies-total"><b>${total}</b> of ${LEVELS.length * 3} stars · ${finished} of ${LEVELS.length} solved</div>
      <${IconButton} icon="help-circle" title="How to play" onClick=${() => showHelp(ctx)} />
    </header>
    <div class="row wrap fireflies-actions">
      <${Button} variant="primary" icon="play" onClick=${() => open(next)}>${finished ? 'Continue' : 'Start'}<//>
      <${Button} icon="calendar" onClick=${daily}>Today's puzzle ${today && html`<${Stars} n=${today.stars} size=${12} />`}<//>
      <${Button} icon="pencil" onClick=${() => open('workshop')}>Workshop<//>
      <span class="muted small fireflies-streak">${streak ? `Daily streak: ${streak} day${streak === 1 ? '' : 's'}` : 'A new puzzle grows every day.'}</span>
    </div>
    <div class="row wrap fireflies-earlier" role="group" aria-label="Earlier daily puzzles">
      <span class="muted small">Earlier puzzles</span>
      ${earlier.map((t) => {
        const rec = progress[`day:${fmt.iso(t)}`];
        return html`<${Button} small onClick=${() => open(`day:${fmt.iso(t)}`)}>${fmt.shortDate(t)} ${rec && html`<${Stars} n=${rec.stars} size=${10} />`}<//>`;
      })}
    </div>
    ${CHAPTERS.map((ch) => html`<section>
      <h3>${ch.name} <span class="muted small">${ch.hint}</span></h3>
      <div class="fireflies-tiles">
        ${LEVELS.slice(ch.from, ch.to).map((l, n) => {
          const i = ch.from + n;
          const rec = progress[`c${i + 1}`];
          return html`<button type="button" class=${cls('fireflies-tile', rec && 'done')} onClick=${() => open(`c${i + 1}`)}>
            <span class="fireflies-num">${i + 1}</span><span class="ellipsis">${l.name}</span>
            <${Stars} n=${rec?.stars || 0} />
            <span class="muted small">${rec ? `Best ${rec.moves} · par ${l.par}` : `Par ${l.par}`}</span>
          </button>`;
        })}
      </div>
    </section>`)}
    ${gardens.length > 0 && html`<section><h3>Your gardens</h3><div class="fireflies-tiles">
      ${gardens.map((g) => html`<button type="button" class=${cls('fireflies-tile', progress[`g:${g.id}`] && 'done')} onClick=${() => open(`g:${g.id}`)}>
        <span class="fireflies-num"><${Icon} name="leaf" size=${14} /></span><span class="ellipsis">${g.name}</span>
        <${Stars} n=${progress[`g:${g.id}`]?.stars || 0} /><span class="muted small">Par ${g.par}</span>
      </button>`)}
    </div></section>`}
  </div>`;
}

function Fireflies({ ctx }) {
  const [screen, setScreen] = usePref(ctx, 'screen', 'home');
  const [progress, setProgress] = usePref(ctx, 'progress', {});
  const [boards, setBoards] = usePref(ctx, 'boards', {});
  const [gardens, setGardens] = usePref(ctx, 'gardens', []);
  const [muted, setMuted] = usePref(ctx, 'muted', false);
  const [growing, setGrowing] = useState(false);
  const today = fmt.iso();
  const day = screen.startsWith('day:') ? screen.slice(4) : today;

  const open = (key) => { setScreen(key); ctx.setTitle(''); };

  // A garden someone shared as a file: from Files, a letter or a chat, or the Workshop's "Open file".
  const openFile = async (path) => {
    try {
      const garden = readGarden(await ctx.fs.readText(path));
      const id = Math.random().toString(36).slice(2, 9);
      const kept = ctx.prefs.get('gardens', []).find((g) => g.rows.join() === garden.rows.join());
      if (!kept) setGardens((list) => [...list, { id, ...garden, name: freeName(list, garden.name) }].slice(-40));
      open(`g:${kept?.id || id}`);
    } catch (e) { ctx.toast(`Cannot open that garden. ${e.message}`); }
  };
  useEffect(() => {
    const take = (args) => { if (args?.path) { openFile(args.path); ctx.remember({}); } };
    take(ctx.args);
    return ctx.onArgs(take);
  }, []);
  const daily = () => {
    setGrowing(true);
    setTimeout(() => { dailyLevel(fmt.iso()); setGrowing(false); open(`day:${fmt.iso()}`); }, 30);
  };
  let next = 'c1';
  const unsolved = LEVELS.findIndex((_, i) => !progress[`c${i + 1}`]);
  if (unsolved >= 0) next = `c${unsolved + 1}`;

  const puzzle = useMemo(() => {
    if (/^c\d+$/.test(screen)) {
      const i = Number(screen.slice(1)) - 1;
      return LEVELS[i] && { key: screen, level: LEVELS[i], title: `${i + 1} · ${LEVELS[i].name}`, next: LEVELS[i + 1] ? `c${i + 2}` : null };
    }
    if (screen.startsWith('day:')) return { key: screen, level: dailyLevel(day), title: `${day === today ? "Today's puzzle" : 'Daily puzzle'} · ${day}`, next: null };
    if (screen.startsWith('g:')) {
      const g = gardens.find((x) => `g:${x.id}` === screen);
      return g && { key: `${screen}:${g.rows.join('')}`, id: screen, level: g, title: g.name, next: null };
    }
    return null;
  }, [screen, gardens]);

  if (growing) return html`<div class="app fireflies"><div class="empty"><${Icon} name="sparkles" size=${38} /><h3>Growing today's puzzle…</h3></div></div>`;
  let view;
  if (screen === 'workshop') view = html`<${Workshop} ctx=${ctx} gardens=${gardens} setGardens=${setGardens} onBack=${() => open('home')} onPlay=${(id) => open(`g:${id}`)} openFile=${openFile} />`;
  else if (puzzle) {
    const id = puzzle.id || puzzle.key;
    view = html`<${Play} ctx=${ctx} puzzle=${puzzle} key=${puzzle.key} muted=${muted} setMuted=${setMuted}
      board=${boards[puzzle.key]} save=${(board) => setBoards((all) => {
        const out = { ...all };
        if (board.moves.length || board.hinted) out[puzzle.key] = board; else delete out[puzzle.key];
        return out;
      })}
      best=${progress[id]} record=${(moves, got) => setProgress((all) => {
        const old = all[id];
        return { ...all, [id]: { moves: Math.min(moves, old?.moves ?? Infinity), stars: Math.max(got, old?.stars ?? 0), on: old?.on || fmt.iso() } };
      })}
      onBack=${() => open('home')} onNext=${puzzle.next ? () => open(puzzle.next) : null} />`;
  } else view = html`<${Home} ctx=${ctx} progress=${progress} day=${today} daily=${daily} gardens=${gardens} open=${open} next=${next} />`;
  return html`<div class="app fireflies">${view}</div>`;
}

export default function mount(el, ctx) {
  if (!document.getElementById('css-fireflies')) document.head.append(Object.assign(document.createElement('link'), { id: 'css-fireflies', rel: 'stylesheet', href: '/apps/fireflies/style.css' }));
  render(html`<${Fireflies} ctx=${ctx} />`, el);
  return () => render(null, el);
}
