// Cards: decks, a card editor, spaced repetition with visible next intervals, stats and CSV in and out.
import {
  html, render, useState, useEffect, useLayoutEffect, useRef, useCollection, usePref,
  Button, IconButton, Icon, SearchBox, EmptyState, cls, fmt, downloadBlob,
} from '@os/ui';
import {
  RATINGS, STARTERS, fresh, answer, nextLabel, dueLabel, items, waiting, nextItem, cardsFromCSV, toCSV, dayStart,
} from './model.js';
import { isPhone, isTouch } from '/core/device.js';

const tidy = (s) => s.normalize('NFC').toLowerCase().replace(/[.,;:!?¡¿"']/g, '').replace(/\s+/g, ' ').trim();
const bare = (s) => tidy(s).normalize('NFD').replace(/\p{M}/gu, '');
/** How a typed answer compares: 'right', 'accents' (only the accents differ) or 'wrong'. */
const judge = (typed, real) => (tidy(typed) === tidy(real) ? 'right' : bare(typed) === bare(real) ? 'accents' : 'wrong');
const VERDICT = { right: 'Correct', accents: 'Nearly: check the accents', wrong: 'Not quite' };
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

const useNow = (ms) => {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), ms); return () => clearInterval(t); }, []);
  return Math.max(now, Date.now());
};

function CardForm({ close, card, title, draft }) {
  const [front, setFrontState] = useState(draft.front);
  const [back, setBackState] = useState(draft.back);
  const [reverse, setReverseState] = useState(draft.reverse);
  const setFront = (v) => { draft.front = v; setFrontState(v); };
  const setBack = (v) => { draft.back = v; setBackState(v); };
  const setReverse = (v) => { draft.reverse = v; setReverseState(v); };
  const first = useRef();
  useEffect(() => first.current.focus(), []);
  const submit = (e) => {
    e?.preventDefault();
    if (front.trim() && back.trim()) close({ front: front.trim(), back: back.trim(), reverse });
  };
  return html`<form class="cards-form" onSubmit=${submit} onKeyDown=${(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) submit(e); }}>
    <h3>${title}</h3>
    <label>Front<textarea ref=${first} class="input" rows="3" value=${front} onInput=${(e) => setFront(e.target.value)}></textarea></label>
    <label>Back<textarea class="input" rows="3" value=${back} onInput=${(e) => setBack(e.target.value)}></textarea></label>
    <label class="cards-check"><input type="checkbox" checked=${reverse} onChange=${(e) => setReverse(e.target.checked)} /> Also study reversed (back to front)</label>
    <div class="actions"><button type="button" class="btn" onClick=${() => close('cancel')}>Cancel</button><button class="btn btn-primary" disabled=${!front.trim() || !back.trim()}>Save card</button></div>
  </form>`;
}

const Counts = ({ w, now }) => html`<span class="cards-counts">
  <span class="cards-new" title="New cards today">${w.fresh.length} new</span>
  <span class="cards-learn" title="Cards still being learnt today">${w.learning.length} learning</span>
  <span class="cards-due" title="Reviews due">${w.review.length} due</span></span>`;

function Home({ ctx, decks, cards, log, today, now, open, study, newDeck, importCSV, addStarter }) {
  const stats = decks.map((deck) => ({ deck, w: waiting(deck, cards, log, today, now) }));
  const total = stats.reduce((n, s) => n + s.w.fresh.length + s.w.learning.length + s.w.review.length, 0);
  const missing = STARTERS.filter((s) => !decks.some((d) => d.id === s.id));
  return html`<div class="cards-page">
    <div class="row wrap cards-homehead"><div class="grow"><h2>Your decks</h2>
      <span class="muted">${!decks.length ? 'Make a deck or import a CSV file.' : total ? `${total} ${total === 1 ? 'card' : 'cards'} waiting today` : 'All caught up for now.'}</span></div>
      <${Button} icon="upload" onClick=${importCSV}>Import CSV</${Button}>
      <${Button} icon="plus" variant="primary" onClick=${newDeck}>New deck</${Button}></div>
    ${!decks.length && html`<${EmptyState} icon="graduation-cap" title="No decks yet" hint="A deck is a stack of cards you learn together." />`}
    <div class="cards-decks">
      ${stats.map(({ deck, w }) => {
        const waitingNow = w.fresh.length + w.learning.length + w.review.length;
        return html`<article class="cards-deck" key=${deck.id}>
          <button type="button" class="cards-deckname" onClick=${() => open(deck.id)}>${deck.name}</button>
          <p class="muted small">${deck.description || plural(cards.filter((c) => c.deckId === deck.id).length, 'card')}</p>
          <${Counts} w=${w} />
          <div class="row"><${Button} variant="primary" icon="play" disabled=${!waitingNow} onClick=${() => study(deck.id)}>Study</${Button}>
            <${Button} icon="list" onClick=${() => open(deck.id)}>Cards</${Button}></div>
        </article>`;
      })}
    </div>
    ${missing.length > 0 && html`<div class="row wrap cards-starters"><span class="muted small">Starter decks:</span>
      ${missing.map((s) => html`<${Button} small icon="plus" key=${s.id} onClick=${() => addStarter(s)}>${s.name}</${Button}>`)}</div>`}
  </div>`;
}

function Deck({ ctx, deck, cards, log, today, now, focusCard, actions }) {
  const [front, setFront] = useState('');
  const [back, setBack] = useState('');
  const [reverse, setReverse] = usePref(ctx, 'reverse', false);
  const [query, setQuery] = useState('');
  const frontRef = useRef();
  const mine = cards.filter((c) => c.deckId === deck.id).sort((a, b) => a.createdAt - b.createdAt);
  const w = waiting(deck, cards, log, today, now);
  const needle = query.trim().toLowerCase();
  const shown = needle ? mine.filter((c) => `${c.front}\n${c.back}`.toLowerCase().includes(needle)) : mine;
  const ready = front.trim() && back.trim();
  const add = async (e) => {
    e?.preventDefault();
    if (!ready) return;
    const card = { deckId: deck.id, front: front.trim(), back: back.trim(), reverse, s: null, r: null };
    setFront('');
    setBack('');
    frontRef.current.focus();
    await actions.addCard(card);
  };
  const keys = (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) add(e); };
  // A deck with no cards yet: the person can start typing the first one at once.
  useEffect(() => {
    if (mine.length || isPhone()) return undefined; // a phone's keyboard waits to be asked
    const t = setTimeout(() => frontRef.current?.focus({ preventScroll: true }), 50);
    return () => clearTimeout(t);
  }, [deck.id]);
  // Only the card list scrolls (scrollIntoView would nudge the window and desktop around it too).
  useEffect(() => {
    const row = focusCard && document.getElementById('cards-row-' + focusCard);
    const pane = row?.closest('.cards-main');
    if (pane) pane.scrollTop += row.getBoundingClientRect().top - pane.getBoundingClientRect().top - pane.clientHeight / 2;
  }, [focusCard, mine.length]);
  const menu = (e, c) => {
    e.preventDefault();
    ctx.contextMenu(e, [
      { label: 'Edit', icon: 'pencil', onClick: () => actions.editCard(c) },
      { label: 'Reset progress', icon: 'rotate-ccw', onClick: () => actions.reset([c]) },
      'separator',
      { label: 'Delete', icon: 'trash-2', danger: true, onClick: () => actions.removeCard(c) },
    ]);
  };
  return html`<div class="cards-page">
    <div class="row wrap cards-homehead"><div class="grow"><h2>${deck.name}</h2><${Counts} w=${w} />${w.held > 0 && html`<span class="muted small"> · ${w.held} new for later days</span>`}</div>
      <${Button} variant="primary" icon="play" disabled=${!(w.fresh.length + w.learning.length + w.review.length)} onClick=${() => actions.study(deck.id)}>Study</${Button}>
      <${Button} icon="shuffle" disabled=${!mine.length} title="Go through every card without changing the schedule" onClick=${() => actions.practise(deck.id)}>Practise</${Button}>
      <${Button} icon="more-horizontal" onClick=${(e) => actions.deckMenu(e, deck)}>Deck</${Button}></div>
    <form class="cards-add" onSubmit=${add}>
      <textarea ref=${frontRef} class="input" rows="2" aria-label="Front" placeholder="Front, e.g. a question" value=${front} onInput=${(e) => setFront(e.target.value)} onKeyDown=${keys}></textarea>
      <textarea class="input" rows="2" aria-label="Back" placeholder="Back, the answer" value=${back} onInput=${(e) => setBack(e.target.value)} onKeyDown=${keys}></textarea>
      <div class="row wrap"><label class="cards-check grow"><input type="checkbox" checked=${reverse} onChange=${(e) => setReverse(e.target.checked)} /> Also study reversed</label>
        ${!isTouch() && html`<span class="muted small">Ctrl+Enter adds</span>`}<button class="btn btn-primary" disabled=${!ready}>Add card</button></div>
    </form>
    ${mine.length > 0 && html`<${SearchBox} value=${query} onInput=${setQuery} placeholder="Search this deck" />`}
    ${!mine.length ? html`<${EmptyState} icon="layers" title="This deck is empty" hint="Add the first card above, or import a CSV file from the Deck menu." />` : html`
      <table class="grid cards-table"><thead><tr><th>Front</th><th>Back</th><th>Next</th><th></th></tr></thead>
        <tbody>${shown.map((c) => html`<tr key=${c.id} id=${'cards-row-' + c.id} class=${focusCard === c.id ? 'cards-found' : ''} onContextMenu=${(e) => menu(e, c)} onDblClick=${() => actions.editCard(c)}>
          <td>${c.front}</td><td>${c.back}</td>
          <td class="cards-next"><span>${dueLabel(c.s, now)}</span>${c.reverse && html`<span title="Reversed side"><${Icon} name="repeat" size=${11} /> ${dueLabel(c.r, now)}</span>`}</td>
          <td class="cards-rowbtns"><${IconButton} icon="pencil" title=${`Edit card ${c.front}`} onClick=${() => actions.editCard(c)} />
            <${IconButton} icon="trash-2" title=${`Delete card ${c.front}`} onClick=${() => actions.removeCard(c)} /></td></tr>`)}</tbody></table>
      ${!shown.length && html`<p class="muted pad">No card matches.</p>`}`}
  </div>`;
}

function Study({ ctx, deck, cards, log, today, cardCol, logCol, editCard, done }) {
  const now = useNow(5000);
  const [key, setKey] = useState(null);
  const [shown, setShown] = useState(false);
  const [history, setHistory] = useState([]);
  const [count, setCount] = useState(0);
  const [typing, setTyping] = usePref(ctx, 'typing', false);
  const [typed, setTyped] = useState('');
  const answerBox = useRef();
  const last = useRef(null);
  const busy = useRef(false);
  const box = useRef();
  const w = waiting(deck, cards, log, today, now);
  const all = items(cards.filter((c) => c.deckId === deck.id));
  const item = all.find((i) => i.key === key);
  // Before the screen is painted, so "done" never flashes between two cards.
  useLayoutEffect(() => {
    if (item || busy.current) return;
    const n = nextItem(w, Date.now(), count, last.current);
    if (n) { setKey(n.key); setShown(false); setTyped(''); }
  });
  useLayoutEffect(() => { (answerBox.current || box.current)?.focus({ preventScroll: true }); }, [key, shown, !!item, typing]);

  const rate = async (rating) => {
    if (!item || !shown || busy.current) return;
    busy.current = true;
    const { card, dir } = item;
    const prev = card[dir] || null;
    try {
      const at = Date.now();
      await cardCol.update(card.id, { [dir]: answer(item.state, rating, at) });
      const rec = await logCol.create({ date: fmt.iso(at), at, deckId: deck.id, cardId: card.id, dir, rating, was: item.state.state });
      setHistory((h) => [...h.slice(-30), { cardId: card.id, dir, prev, logId: rec.id }]);
      last.current = card.id;
      setCount((c) => c + 1);
      setKey(null);
      setShown(false);
    } catch (e) { ctx.toast('Could not save the answer: ' + e.message); }
    busy.current = false;
  };
  const undo = async () => {
    const h = history.at(-1);
    if (!h || busy.current) return;
    busy.current = true;
    try {
      await cardCol.update(h.cardId, { [h.dir]: h.prev });
      await logCol.remove(h.logId);
      setHistory((x) => x.slice(0, -1));
      setKey(h.cardId + ':' + h.dir);
      setShown(false);
      setTyped('');
      setCount((c) => c - 1);
    } catch (e) { ctx.toast(e.message); }
    busy.current = false;
  };
  const live = useRef({});
  live.current = { rate, undo, show: () => item && setShown(true), shown };
  useEffect(() => {
    // While an answer is being typed the keys belong to the text field.
    const free = (fn) => (e) => (e.target.matches?.('input[type="text"], textarea') ? false : fn(e));
    const offs = [
      ctx.shortcut('space', free(() => { if (live.current.shown) live.current.rate(3); else live.current.show(); })),
      ctx.shortcut('enter', free((e) => { if (e.target.closest?.('button')) return false; if (live.current.shown) live.current.rate(3); else live.current.show(); })),
      ...RATINGS.map((r) => ctx.shortcut(String(r.v), free(() => { live.current.rate(r.v); }))),
      ctx.shortcut('ctrl+z', free(() => { live.current.undo(); })),
    ];
    return () => offs.forEach((off) => off());
  }, []);

  const later = w.learning.filter((i) => i.state.due > now)[0];
  const [question, reply] = !item ? [] : item.dir === 's' ? [item.card.front, item.card.back] : [item.card.back, item.card.front];
  return html`<div class="cards-study" ref=${box} tabindex="-1">
    <div class="row wrap cards-studyhead"><strong class="grow ellipsis">${deck.name}</strong><${Counts} w=${w} />
      <label class="cards-check small"><input type="checkbox" checked=${typing} onChange=${(e) => setTyping(e.target.checked)} /> Type answers</label>
      <${Button} small icon="undo-2" disabled=${!history.length} title="Undo the last answer (Ctrl+Z)" onClick=${undo}>Undo</${Button}>
      ${item && html`<${Button} small icon="pencil" onClick=${() => editCard(item.card)}>Edit</${Button}>`}
      <${Button} small onClick=${done}>End</${Button}></div>
    ${!item ? html`<div class="cards-finished"><${EmptyState} icon="check-circle" title=${count ? 'Done for now' : 'Nothing is due'}
        hint=${`${count ? `You answered ${count} ${count === 1 ? 'card' : 'cards'}. ` : ''}${later ? `Another comes back in ${Math.max(1, Math.round((later.state.due - now) / 60000))} min.` : 'Come back tomorrow.'}`}>
        <${Button} variant="primary" onClick=${done}>Back to decks</${Button}></${EmptyState}></div>` : html`
      <div class="cards-face" key=${key} onClick=${() => !shown && setShown(true)}>
        ${item.dir === 'r' && html`<span class="chip">Reversed</span>`}
        <div class="cards-q">${question}</div>
        ${shown && html`<hr /><div class="cards-a">${reply}</div>`}
        ${shown && typing && typed.trim() && html`<div class=${cls('cards-verdict', 'cards-' + judge(typed, reply))} role="status"><b>${VERDICT[judge(typed, reply)]}</b> You typed: ${typed}</div>`}
      </div>
      ${typing && !shown && html`<form class="cards-typed" onSubmit=${(e) => { e.preventDefault(); setShown(true); }}>
        <input ref=${answerBox} type="text" class="input" aria-label="Your answer" placeholder=${isTouch() ? 'Type the answer' : 'Type the answer, then press Enter'} enterkeyhint="done" autocomplete="off" spellcheck="false" value=${typed} onInput=${(e) => setTyped(e.target.value)} /></form>`}
      <div class="cards-answers">
        ${!shown ? html`<button type="button" class="btn btn-primary cards-show" onClick=${() => setShown(true)}>Show answer ${!typing && html`<kbd>Space</kbd>`}</button>`
          : RATINGS.map((r) => html`<button type="button" key=${r.v} class=${cls('btn cards-rate', 'cards-rate' + r.v)} onClick=${() => rate(r.v)}>
              <span>${r.name}</span><b>${nextLabel(item.state, r.v, now)}</b><kbd>${r.v}</kbd></button>`)}
      </div>`}
  </div>`;
}

/** Run through a whole deck in random order. Nothing is scheduled or counted. */
function Practise({ ctx, deck, cards, done }) {
  const shuffle = () => items(cards.filter((c) => c.deckId === deck.id)).map((i) => [Math.random(), i.key]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
  const [queue, setQueue] = useState(shuffle);
  const [total, setTotal] = useState(() => queue.length);
  const [shown, setShown] = useState(false);
  const box = useRef();
  const item = items(cards).find((i) => i.key === queue[0]);
  const next = (again) => { setQueue((q) => (again ? [...q.slice(1), q[0]] : q.slice(1))); setShown(false); };
  useLayoutEffect(() => { box.current?.focus({ preventScroll: true }); }, [queue, shown]);
  // A card deleted elsewhere drops out of the run.
  useEffect(() => { if (queue.length && !item) setQueue((q) => q.slice(1)); }, [queue, !!item]);
  const restart = () => { const q = shuffle(); setQueue(q); setTotal(q.length); setShown(false); };
  const [question, reply] = !item ? [] : item.dir === 's' ? [item.card.front, item.card.back] : [item.card.back, item.card.front];
  return html`<div class="cards-study" ref=${box} tabindex="-1" onKeyDown=${(e) => {
      if (!item || e.target.closest('button')) return;
      if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); if (shown) next(false); else setShown(true); }
    }}>
    <div class="row wrap cards-studyhead"><strong class="grow ellipsis">${deck.name}: practice</strong>
      <span class="muted small">${total - queue.length} of ${total} done · your schedule is not changed</span>
      <${Button} small onClick=${done}>End</${Button}></div>
    ${!queue.length ? html`<div class="cards-finished"><${EmptyState} icon="check-circle" title="All the way through" hint=${`You went through ${total} ${total === 1 ? 'card side' : 'card sides'}.`}>
        <div class="row"><${Button} variant="primary" icon="shuffle" onClick=${restart}>Again</${Button}><${Button} onClick=${done}>Back to decks</${Button}></div></${EmptyState}></div>` : item && html`
      <div class="cards-face" key=${queue[0] + ':' + queue.length} onClick=${() => setShown(true)}>
        <div class="cards-q">${question}</div>${shown && html`<hr /><div class="cards-a">${reply}</div>`}</div>
      <div class="cards-answers">${!shown ? html`<button type="button" class="btn btn-primary cards-show" onClick=${() => setShown(true)}>Show answer <kbd>Space</kbd></button>` : html`
        <button type="button" class="btn cards-rate cards-rate1" onClick=${() => next(true)}><span>Once more</span></button>
        <button type="button" class="btn cards-rate cards-rate3" onClick=${() => next(false)}><span>Got it</span></button>`}</div>`}
  </div>`;
}

function Stats({ ctx, decks, cards, log, today, now }) {
  const days = Array.from({ length: 14 }, (_, i) => fmt.iso(dayStart(now, i - 13)));
  const per = days.map((d) => log.filter((l) => l.date === d).length);
  const max = Math.max(1, ...per);
  const todays = log.filter((l) => l.date === today);
  const reviews = log.filter((l) => l.was === 'review' && l.at > now - 30 * 86400000);
  const retention = reviews.length ? Math.round((reviews.filter((l) => l.rating > 1).length / reviews.length) * 100) : null;
  const studied = new Set(log.map((l) => l.date));
  let streak = 0;
  for (let i = studied.has(today) ? 0 : 1; studied.has(fmt.iso(dayStart(now, -i))); i++) streak++;
  const sides = items(cards);
  const kinds = [
    ['New', sides.filter((i) => i.state.state === 'new').length],
    ['Learning', sides.filter((i) => i.state.state === 'learning' || i.state.state === 'relearning').length],
    ['Young (under 3 weeks)', sides.filter((i) => i.state.state === 'review' && i.state.interval < 21).length],
    ['Mature', sides.filter((i) => i.state.state === 'review' && i.state.interval >= 21).length],
  ];
  const ahead = Array.from({ length: 7 }, (_, i) => sides.filter((s) => s.state.state !== 'new' && (i === 0 ? s.state.due < dayStart(now, 1) : s.state.due >= dayStart(now, i) && s.state.due < dayStart(now, i + 1))).length);
  const Bars = ({ values, labels, top, label }) => html`<div class="cards-bars" role="img" aria-label=${label}>${values.map((v, i) => html`<div class="cards-barcol" key=${i} title=${`${labels[i]}: ${v}`}>
    <span>${v || ''}</span><i style=${`height:${(v / top) * 100}%`}></i><small>${labels[i]}</small></div>`)}</div>`;
  return html`<div class="cards-page">
    <h2>Statistics</h2>
    <div class="cards-tiles">
      <div><b>${todays.length}</b><span>answers today</span></div>
      <div><b>${todays.filter((l) => l.was === 'new').length}</b><span>new cards today</span></div>
      <div><b>${retention === null ? '–' : retention + '%'}</b><span>review recall, 30 days</span></div>
      <div><b>${streak}</b><span>day study streak</span></div>
    </div>
    <h3>Answers, last 14 days</h3>
    <${Bars} values=${per} top=${max} labels=${days.map((d) => d.slice(8))} label=${`Answers per day, ${per.reduce((a, b) => a + b, 0)} in two weeks`} />
    <h3>Coming up</h3>
    <${Bars} values=${ahead} top=${Math.max(1, ...ahead)} labels=${ahead.map((_, i) => (i === 0 ? 'Today' : new Date(dayStart(now, i)).toLocaleDateString([], { weekday: 'short' })))} label="Cards coming due in the next 7 days" />
    <h3>Card sides by stage</h3>
    <table class="grid cards-kinds"><tbody>${kinds.map(([k, n]) => html`<tr key=${k}><td>${k}</td><td>${n}</td></tr>`)}</tbody></table>
  </div>`;
}

function Cards({ ctx }) {
  const [decks, deckCol] = useCollection(ctx, 'carddecks');
  const [cards, cardCol] = useCollection(ctx, 'flashcards');
  const [log, logCol] = useCollection(ctx, 'cardlog');
  const [page, setPage] = useState({ name: 'home' });
  const file = useRef();
  const into = useRef(null); // deck an imported file goes into
  const now = useNow(15000);
  const today = fmt.iso(now);
  const ready = decks && cards && log;

  const addStarter = async (s) => {
    try {
      await deckCol.create({ id: s.id, name: s.name, description: s.description, newPerDay: 20 });
      for (const [i, [front, back]] of s.cards.entries()) await cardCol.create({ id: `${s.id}-${i + 1}`, deckId: s.id, front, back, reverse: s.reverse, s: null, r: null }).catch((e) => { if (e.status !== 409) throw e; });
    } catch (e) { if (e.status !== 409) ctx.toast(e.message); }
  };
  // The first visit brings the two starter decks, once.
  useEffect(() => {
    if (!ready || decks.length || ctx.prefs.get('seeded', false)) return;
    ctx.prefs.set('seeded', true);
    (async () => { for (const s of STARTERS) await addStarter(s); })();
  }, [ready]);

  const go = (args) => {
    if (!args?.id || !cards) return;
    if (args.collection === 'carddecks') setPage({ name: 'deck', id: args.id });
    if (args.collection === 'flashcards') {
      const c = cards.find((x) => x.id === args.id);
      if (c) setPage({ name: 'deck', id: c.deckId, card: c.id });
    }
  };
  useEffect(() => { if (ready) go(ctx.args); }, [ready]);
  useEffect(() => ctx.onArgs(go), [cards]);

  const deck = ready && decks.find((d) => d.id === page.id);
  useEffect(() => { ctx.setTitle(deck ? deck.name : page.name === 'stats' ? 'Statistics' : ''); }, [deck?.name, page.name]);

  const newDeck = async () => {
    const name = (await ctx.prompt('Deck name', { title: 'New deck', ok: 'Create' }))?.trim();
    if (!name) return;
    const d = await deckCol.create({ name: name.slice(0, 80), description: '', newPerDay: 20 });
    setPage({ name: 'deck', id: d.id });
  };
  const editCard = async (card) => {
    const before = { front: card.front, back: card.back, reverse: !!card.reverse };
    const draft = { ...before };
    let next = await ctx.modal(({ close }) => html`<${CardForm} close=${close} card=${card} draft=${draft} title="Edit card" />`);
    if (next === 'cancel') return;
    // Escape or a click outside keeps what was typed, with an Undo.
    if (!next) {
      next = { front: draft.front.trim(), back: draft.back.trim(), reverse: draft.reverse };
      if (!next.front || !next.back || JSON.stringify(next) === JSON.stringify(before)) return;
      ctx.toast('Card saved.', { action: 'Undo', onAction: () => cardCol.update(card.id, before) });
    }
    await cardCol.update(card.id, next).catch((e) => ctx.toast(e.message));
  };
  const actions = {
    study: (id) => setPage({ name: 'study', id }),
    practise: (id) => setPage({ name: 'practise', id }),
    addCard: (card) => cardCol.create(card).catch((e) => ctx.toast(e.message)),
    editCard,
    removeCard: async (card) => {
      await cardCol.remove(card.id);
      ctx.toast('Card deleted.', { action: 'Undo', onAction: () => { const { createdAt, updatedAt, ...c } = card; cardCol.create(c).catch((e) => ctx.toast(e.message)); } });
    },
    reset: async (list) => {
      for (const c of list) await cardCol.update(c.id, { s: null, r: null });
      ctx.toast(list.length === 1 ? 'Card is new again.' : `${list.length} cards are new again.`);
    },
    deckMenu: (e, d) => {
      const mine = cards.filter((c) => c.deckId === d.id);
      ctx.contextMenu(e, [
        { label: 'Rename…', icon: 'pencil', onClick: async () => { const name = (await ctx.prompt('Deck name', { title: 'Rename deck', value: d.name, ok: 'Rename' }))?.trim(); if (name) deckCol.update(d.id, { name: name.slice(0, 80) }); } },
        { label: `New cards per day (${d.newPerDay ?? 20})…`, icon: 'gauge', onClick: async () => {
          const v = await ctx.prompt('How many new cards each day?', { title: 'Daily limit', value: String(d.newPerDay ?? 20), ok: 'Save' });
          if (v === null) return;
          const n = Number(v);
          if (!Number.isInteger(n) || n < 0 || n > 999) return ctx.toast('Use a whole number from 0 to 999.');
          deckCol.update(d.id, { newPerDay: n });
        } },
        'separator',
        { label: 'Import CSV into this deck…', icon: 'upload', onClick: () => chooseImport(e, d.id) },
        { label: 'Download CSV', icon: 'download', disabled: !mine.length, onClick: () => downloadBlob(`${d.name.replace(/[\\/:*?"<>|]/g, '-')}.csv`, '\uFEFF' + toCSV(mine), 'text/csv') },
        { label: 'Save CSV to Files…', icon: 'save', disabled: !mine.length, onClick: async () => {
          const path = await ctx.saveFile({ defaultName: `${d.name.replace(/[\\/:*?"<>|]/g, '-')}.csv`, extensions: ['.csv'] });
          if (path) { await ctx.fs.write(path, toCSV(mine)); ctx.toast(`Saved to ${path}`); }
        } },
        'separator',
        { label: 'Reset progress', icon: 'rotate-ccw', disabled: !mine.length, onClick: async () => { if (await ctx.confirm(`${mine.length === 1 ? 'The card' : `All ${mine.length} cards`} in “${d.name}” ${mine.length === 1 ? 'becomes' : 'become'} new again.`, { title: 'Reset progress?', ok: 'Reset', danger: true })) actions.reset(mine); } },
        { label: 'Delete deck', icon: 'trash-2', danger: true, onClick: async () => {
          if (!(await ctx.confirm(`“${d.name}” and its ${plural(mine.length, 'card')} will be deleted.`, { title: 'Delete deck?', ok: 'Delete', danger: true }))) return;
          for (const c of mine) await cardCol.remove(c.id);
          await deckCol.remove(d.id);
          setPage({ name: 'home' });
          ctx.toast('Deck deleted.', { action: 'Undo', onAction: async () => {
            const strip = ({ createdAt, updatedAt, ...x }) => x;
            await deckCol.create(strip(d));
            for (const c of mine) await cardCol.create(strip(c));
          } });
        } },
      ]);
    },
  };

  const importText = async (text, name, deckId) => {
    const { cards: found, skipped } = cardsFromCSV(text);
    if (!found.length) return ctx.alert('No cards found. The file needs two columns: front, back.', { title: 'Nothing to import' });
    if (found.length > 2000) return ctx.alert('That file has more than 2000 cards. Split it into smaller decks.', { title: 'Too many cards' });
    const target = decks.find((d) => d.id === deckId);
    const title = name.replace(/\.(csv|tsv|txt)$/i, '').slice(0, 80) || 'Imported deck';
    const skip = skipped ? ` ${skipped} ${skipped === 1 ? 'row has' : 'rows have'} only one side and will be skipped.` : '';
    if (!(await ctx.confirm(`Add ${found.length} ${found.length === 1 ? 'card' : 'cards'} to ${target ? `“${target.name}”` : `a new deck “${title}”`}?${skip} First card: ${found[0].front} → ${found[0].back}`, { title: 'Import CSV', ok: 'Import' }))) return;
    const d = target || await deckCol.create({ name: title, description: '', newPerDay: 20 });
    for (const c of found) await cardCol.create({ ...c, deckId: d.id, s: null, r: null });
    ctx.toast(`Imported ${found.length} ${found.length === 1 ? 'card' : 'cards'}.`);
    setPage({ name: 'deck', id: d.id });
  };
  const chooseImport = (e, deckId) => ctx.contextMenu(e, [
    { label: 'From this computer…', icon: 'upload', onClick: () => { into.current = deckId; file.current.click(); } },
    { label: 'From Files…', icon: 'folder-open', onClick: async () => {
      const path = await ctx.pickFile({ extensions: ['.csv', '.tsv', '.txt'] });
      if (path) importText(await ctx.fs.readText(path), ctx.paths.basename(path), deckId);
    } },
  ]);
  const reminder = async () => {
    const list = await ctx.reminders.list().catch(() => []);
    const old = list.find((r) => r.id === 'cards-daily');
    const value = await ctx.prompt(old ? 'Daily reminder time (leave empty to turn it off)' : 'Remind me to study every day at', { title: 'Daily reminder', value: ctx.prefs.get('remindAt', '18:00'), ok: 'Save', allowEmpty: true });
    if (value === null) return;
    if (!value.trim()) { await ctx.reminders.remove('cards-daily').catch(() => {}); return ctx.toast('Daily reminder off.'); }
    const m = value.trim().match(/^([01]?\d|2[0-3]):([0-5]\d)$/);
    if (!m) return ctx.toast('Use a time like 18:30.');
    const at = new Date();
    at.setHours(Number(m[1]), Number(m[2]), 0, 0);
    if (at.getTime() <= Date.now()) at.setDate(at.getDate() + 1);
    await ctx.reminders.set('cards-daily', { at: at.getTime(), title: 'Your cards are waiting', body: 'A few minutes of review keeps them fresh.', repeat: 'daily' });
    ctx.prefs.set('remindAt', value.trim());
    ctx.toast(`Reminder set for ${value.trim()} every day.`);
  };

  if (!ready) return html`<div class="app cards"><div class="app-loading muted pad">Shuffling your cards…</div></div>`;
  const props = { ctx, decks, cards, log, today, now };
  const current = ['deck', 'study', 'practise'].includes(page.name) && !deck ? 'home' : page.name;
  return html`<div class="app cards">
    <div class="toolbar">
      <${Button} small icon=${current === 'home' ? 'layers' : 'arrow-left'} active=${current === 'home'} onClick=${() => setPage({ name: 'home' })}>Decks</${Button}>
      <${Button} small icon="bar-chart-3" active=${current === 'stats'} onClick=${() => setPage({ name: 'stats' })}>Statistics</${Button}>
      <div class="spacer"></div>
      <${IconButton} icon="bell" title="Daily study reminder" onClick=${reminder} />
    </div>
    <div class="cards-main">
      ${current === 'home' && html`<${Home} ...${props} open=${(id) => setPage({ name: 'deck', id })} study=${actions.study} newDeck=${newDeck} importCSV=${(e) => chooseImport(e, null)} addStarter=${addStarter} />`}
      ${current === 'deck' && html`<${Deck} key=${deck.id} ...${props} deck=${deck} focusCard=${page.card} actions=${actions} />`}
      ${current === 'study' && html`<${Study} key=${deck.id} ...${props} deck=${deck} cardCol=${cardCol} logCol=${logCol} editCard=${editCard} done=${() => setPage({ name: 'home' })} />`}
      ${current === 'practise' && html`<${Practise} key=${deck.id} ...${props} deck=${deck} done=${() => setPage({ name: 'home' })} />`}
      ${current === 'stats' && html`<${Stats} ...${props} />`}
    </div>
    <input ref=${file} type="file" class="hidden" accept=".csv,.tsv,.txt,text/csv" aria-label="CSV file" onChange=${async (e) => {
      const f = e.target.files[0];
      e.target.value = '';
      if (!f) return;
      if (f.size > 1_000_000) return ctx.alert('That file is larger than 1 MB.', { title: 'Too large' });
      importText(await f.text(), f.name, into.current);
    }} />
  </div>`;
}

export default function mount(el, ctx) {
  if (!document.getElementById('css-cards')) document.head.append(Object.assign(document.createElement('link'), { id: 'css-cards', rel: 'stylesheet', href: '/apps/cards/style.css' }));
  render(html`<${Cards} ctx=${ctx} />`, el);
  return () => render(null, el);
}
