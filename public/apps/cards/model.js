// Spaced repetition (SM-2 with learning steps), the study queue, CSV and the starter decks.
export const MIN = 60_000;
export const DAY = 86_400_000;
const STEPS = [1, 10]; // minutes a new card waits before it graduates
const AHEAD = 20 * MIN; // learning cards this close may be shown early when nothing else is left
export const RATINGS = [{ v: 1, name: 'Again' }, { v: 2, name: 'Hard' }, { v: 3, name: 'Good' }, { v: 4, name: 'Easy' }];

export const fresh = () => ({ state: 'new', step: 0, interval: 0, ease: 2.5, reps: 0, lapses: 0, due: 0 });
export const dayStart = (t, add = 0) => { const d = new Date(t); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() + add); return d.getTime(); };
const graduate = (c, days, now) => {
  const interval = Math.min(36500, Math.max(1, days));
  return { ...c, state: 'review', step: 0, interval, due: dayStart(now, interval) };
};

/** The card's state after answering `rating` (1 Again, 2 Hard, 3 Good, 4 Easy). Pure. */
export function answer(state, rating, now = Date.now()) {
  const c = { ...fresh(), ...state };
  c.reps += 1;
  c.last = now;
  const wait = (minutes, extra) => ({ ...c, ...extra, due: now + minutes * MIN });
  if (c.state === 'new' || c.state === 'learning') {
    if (rating === 1) return wait(STEPS[0], { state: 'learning', step: 0 });
    if (rating === 2) return wait(c.step === 0 ? 6 : STEPS[c.step], { state: 'learning' });
    if (rating === 3) return c.step + 1 < STEPS.length ? wait(STEPS[c.step + 1], { state: 'learning', step: c.step + 1 }) : graduate(c, 1, now);
    return graduate(c, 4, now);
  }
  if (c.state === 'relearning') {
    if (rating === 1) return wait(10);
    if (rating === 2) return wait(15);
    return graduate(c, c.interval + (rating === 4 ? 1 : 0), now);
  }
  if (rating === 1) return wait(10, { state: 'relearning', lapses: c.lapses + 1, ease: Math.max(1.3, c.ease - 0.2), interval: 1 });
  const late = Math.max(0, Math.round((dayStart(now) - dayStart(c.due)) / DAY));
  const hard = Math.max(c.interval + 1, Math.round(c.interval * 1.2));
  const good = Math.max(hard + 1, Math.round((c.interval + late / 2) * c.ease));
  const easy = Math.max(good + 1, Math.round((c.interval + late) * c.ease * 1.3));
  if (rating === 2) return graduate({ ...c, ease: Math.max(1.3, c.ease - 0.15) }, hard, now);
  if (rating === 3) return graduate(c, good, now);
  return graduate({ ...c, ease: c.ease + 0.15 }, easy, now);
}

export function span(days) {
  if (days < 31) return `${days}d`;
  if (days < 365) return `${(days / 30.4).toFixed(1).replace(/\.0$/, '')}mo`;
  return `${(days / 365).toFixed(1).replace(/\.0$/, '')}y`;
}
/** What the button would do, e.g. "10m" or "4d". */
export const nextLabel = (state, rating, now) => {
  const n = answer(state, rating, now);
  return n.state === 'review' ? span(n.interval) : `${Math.max(1, Math.round((n.due - now) / MIN))}m`;
};
export function dueLabel(state, now = Date.now()) {
  if (!state || state.state === 'new') return 'New';
  if (state.state !== 'review') return state.due <= now ? 'Learning now' : `Learning, ${Math.max(1, Math.round((state.due - now) / MIN))}m`;
  const days = Math.round((dayStart(state.due) - dayStart(now)) / DAY);
  return days <= 0 ? 'Due today' : `In ${span(days)}`;
}

/** Every side of every card that can be studied: a reversed card is two of them. */
export const items = (cards) => cards.flatMap((card) => (card.reverse ? ['s', 'r'] : ['s']).map((dir) => ({ card, dir, key: card.id + ':' + dir, state: card[dir] || fresh() })));

/** What is waiting in one deck. `log` holds one record per answer. */
export function waiting(deck, cards, log, today, now) {
  const all = items(cards.filter((c) => c.deckId === deck.id));
  const newToday = log.filter((l) => l.deckId === deck.id && l.date === today && l.was === 'new').length;
  const limit = Math.max(0, (deck.newPerDay ?? 20) - newToday);
  const endOfDay = dayStart(now, 1);
  const learning = all.filter((i) => (i.state.state === 'learning' || i.state.state === 'relearning') && i.state.due < endOfDay).sort((a, b) => a.state.due - b.state.due);
  const review = all.filter((i) => i.state.state === 'review' && i.state.due <= now).sort((a, b) => a.state.due - b.state.due);
  // Every front before any reversed side, so a card's answer is not given away a moment earlier.
  const unseen = all.filter((i) => i.state.state === 'new').sort((a, b) => (a.dir === 'r') - (b.dir === 'r') || a.card.createdAt - b.card.createdAt);
  return { learning, review, fresh: unseen.slice(0, limit), held: Math.max(0, unseen.length - limit), total: all.length };
}

/** The next side to show: due learning, then reviews with new ones mixed in, then learn ahead. */
export function nextItem(w, now, count, lastCard) {
  const other = (list) => list.find((i) => i.card.id !== lastCard) || list[0];
  const due = w.learning.filter((i) => i.state.due <= now);
  if (due.length) return due[0];
  if (w.fresh.length && (!w.review.length || count % 4 === 3)) return other(w.fresh);
  if (w.review.length) return other(w.review);
  const soon = w.learning.filter((i) => i.state.due <= now + AHEAD);
  return soon.length ? other(soon) : null;
}

// ---------------------------------------------------------------- CSV (RFC 4180)
export function parseCSV(text) {
  const src = text.replace(/^\uFEFF/, '');
  const first = src.split(/\r?\n/, 1)[0].replace(/"[^"]*"/g, '');
  const sep = ['\t', ';', ','].map((s) => [s, first.split(s).length]).sort((a, b) => b[1] - a[1])[0];
  const d = sep[1] > 1 ? sep[0] : ',';
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') { field += '"'; i++; } else if (c === '"') quoted = false; else field += c;
    } else if (c === '"' && !field) quoted = true;
    else if (c === d) { row.push(field); field = ''; } else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else field += c;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  return rows;
}
/** Rows to cards: front, back, optional "reversed". A header row and rows missing a side are skipped. */
export function cardsFromCSV(text) {
  const rows = parseCSV(text).filter((r) => r.some((f) => f.trim()));
  if (rows.length && /^(front|question|term)$/i.test(rows[0][0].trim())) rows.shift();
  const cards = [];
  let skipped = 0;
  for (const r of rows) {
    const front = (r[0] || '').trim();
    const back = (r[1] || '').trim();
    if (!front || !back) { skipped++; continue; }
    cards.push({ front: front.slice(0, 4000), back: back.slice(0, 4000), reverse: /^(yes|true|1|reversed)$/i.test((r[2] || '').trim()) });
  }
  return { cards, skipped };
}
const cell = (s) => (/[",;\t\r\n]|^\s|\s$/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
export const toCSV = (cards) => ['front,back,reversed', ...cards.map((c) => [cell(c.front), cell(c.back), c.reverse ? 'yes' : 'no'].join(','))].join('\r\n') + '\r\n';

// ---------------------------------------------------------------- starter decks
const rows = (s) => s.trim().split('\n').map((l) => l.split('|'));
export const STARTERS = [
  {
    id: 'starter-trees', name: 'Forest trees', description: 'Latin names of 15 European trees', reverse: false,
    cards: rows(`English oak|Quercus robur
European beech|Fagus sylvatica
Silver birch|Betula pendula
Scots pine|Pinus sylvestris
Norway spruce|Picea abies
European larch|Larix decidua
Sycamore|Acer pseudoplatanus
Field maple|Acer campestre
European ash|Fraxinus excelsior
Small-leaved lime|Tilia cordata
Rowan|Sorbus aucuparia
Yew|Taxus baccata
Common alder|Alnus glutinosa
Hornbeam|Carpinus betulus
Holly|Ilex aquifolium`),
  },
  {
    id: 'starter-spanish', name: 'Spanish in the woods', description: '15 nouns, studied in both directions', reverse: true,
    cards: rows(`the tree|el árbol
the forest|el bosque
the leaf|la hoja
the root|la raíz
the branch|la rama
the trunk|el tronco
the moss|el musgo
the river|el río
the stone|la piedra
the bird|el pájaro
the fox|el zorro
the squirrel|la ardilla
the deer|el ciervo
the fog|la niebla
the mushroom|la seta`),
  },
];
