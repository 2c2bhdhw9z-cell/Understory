/**
 * The demo account's world. When "demo" registers (the "Explore with the demo account" button on the sign-in
 * screen) its empty account is filled with one linked story: a neglected wood being brought back. Nothing is
 * written for any other account. The only shared thing is a public chat room holding demo's own messages.
 * Content lives in server/demo/; every date is worked out on the day of seeding, and again when "demo" signs
 * in on a later day.
 */
import fs from 'node:fs';
import { id } from '../lib/util.js';
import { readManifests } from '../lib/manifests.js';
import * as audio from '../demo/audio.js';
import * as C from '../demo/content.js';
import * as F from '../demo/files.js';

const picture = (name) => fs.readFileSync(new URL(`../demo/pictures/${name}.png`, import.meta.url));
const MIN = 60_000;
const DAY = 86_400_000;

/** Local dates and times relative to the moment of seeding. */
export function demoClock(now = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  const noon = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12);
  const dateAt = (k) => { const d = new Date(noon); d.setDate(d.getDate() + k); return d; };
  const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const parse = (day) => { const [y, m, d] = day.split('-').map(Number); return new Date(y, m - 1, d, 12); };
  return {
    now: now.getTime(),
    weekdayToday: noon.getDay(),
    day: (k) => iso(dateAt(k)),
    /** k days ago, but never before the 1st of this month. */
    recent: (k) => iso(dateAt(-Math.min(k, noon.getDate() - 1))),
    md: (k) => iso(dateAt(k)).slice(5),
    /** Days until the next given weekday (0 = today). */
    next: (weekday) => (weekday - noon.getDay() + 7) % 7,
    /** A moment on the day k from today, never in the future. */
    ts: (k, h = 9, m = 0) => { const d = dateAt(k); d.setHours(h, m, 0, 0); return Math.min(d.getTime(), now.getTime() - MIN); },
    pretty: (day) => parse(day).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }),
    long: (day) => parse(day).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }),
    months: (count) => Array.from({ length: count }, (_, i) => new Date(noon.getFullYear(), noon.getMonth() - (count - 1 - i), 1).toLocaleDateString('en-GB', { month: 'short' })),
  };
}

export default function ({ store, vfs, db, system, hooks, publicDir, auth, HttpError }) {
  /**
   * Fills the account. Run again on a later day (`prev` is the marker written before) it re-dates the wood to
   * today: whatever the visitor changed or deleted stays as they left it, and their own things are not touched.
   */
  function seed(user, prev = null) {
    const uid = user.id;
    const marker = `u/${uid}/demo.json`;
    if (!prev && store.read(marker, null)) return;
    const t = demoClock();
    store.write(marker, { ...prev, seededAt: t.now, day: t.day(0) });
    const stamps = { ...prev?.docs }; // "collection/id" -> updatedAt as written here
    const fileStamps = { ...prev?.files }; // path -> modified as written here
    /** Still as written? (Markers from before stamps existed fall back to the time of seeding.) */
    const untouched = (now, key, written) => now !== undefined && (written ? now === written[key] : now <= prev.seededAt);
    /** Preferences, links and the like are only set up once. */
    const prefs = (app, value) => { if (!prev) system.setPrefs(uid, app, value); };
    const activity = [];
    const ids = {}; // file path -> node id
    const manifests = readManifests(publicDir);

    /** One part failing (say an app changes its format) must not cost the visitor all the others. */
    const part = (name, fn) => { try { fn(); } catch (e) { console.error(`Demo content: ${name} failed:`, e); } };

    // ------------------------------------------------------------ files

    const stamp = (nodeId, made, changed) => {
      const node = vfs.byId(uid, nodeId);
      node.created = made;
      node.modified = changed;
    };
    const logFile = (info, made, changed) => {
      activity.push({ at: made, action: 'create', ref: `file:${info.id}`, title: info.name, app: 'files' });
      if (changed - made > MIN) activity.push({ at: changed, action: 'update', ref: `file:${info.id}`, title: info.name, app: 'files' });
    };
    /** Writes a file made `made` days ago; `drafts` are earlier contents, kept as versions. */
    function file(path, data, made, { changed = made, drafts = [] } = {}) {
      let info;
      if (prev) {
        const node = vfs.resolve(uid, path);
        if (node) ids[path] = node.id;
        if (!node || !untouched(node.modified, path, prev.files)) return node ? vfs.info(uid, node) : null;
        const bytes = Buffer.from(data);
        store.writeBin(vfs.blob(uid, node.id), bytes); // no version and no "edited" entry for a change of dates
        node.size = bytes.length;
        info = vfs.info(uid, node);
      } else {
        for (const [i, content] of [...drafts, data].entries()) info = vfs.write(uid, path, Buffer.from(content), { snapshot: i > 0 });
      }
      const from = t.ts(-made, 10, 12);
      const to = changed === made ? from : t.ts(-changed, 16, 40);
      stamp(info.id, from, to);
      if (drafts.length) {
        const rel = `u/${uid}/versions/${info.id}/index.json`;
        const list = store.read(rel, []);
        list.forEach((v, i) => { v.savedAt = v.modified = Math.round(from + ((to - from) * (i + 1)) / (list.length + 1)); });
        store.write(rel, list);
      }
      logFile(info, from, to);
      ids[path] = info.id;
      fileStamps[path] = to;
      vfs.save(uid);
      return info;
    }

    part('pictures', () => {
      for (const [name, made] of [['Wood-map', 19], ['Brook-at-dawn', 11], ['Grandmother-oak', 23], ['Bluebell-bank', 30], ['Tawny-owl', 1], ['Winter-treeline', 4]]) {
        file(`/Pictures/${name}.png`, picture(name), made);
      }
    });

    part('music', () => {
      const tracks = [
        file('/Music/Brook-lullaby.wav', audio.brookLullaby(), 14),
        file('/Music/Dawn-chorus.wav', audio.dawnChorus(), 9),
        file('/Music/Rain-on-the-leaves.wav', audio.rainOnLeaves(), 5),
        file('/Music/Willow-waltz.wav', audio.willowWaltz(), 2),
      ];
      file('/Music/Willow-Brook.song', F.willowSong(), 7, { changed: 2 });
      put('playlists', [{ id: 'demo-workparty', name: 'Work party tea break', tracks: tracks.filter(Boolean).map((f) => f.id) }], 6);
    });

    part('documents', () => {
      const map = `data:image/png;base64,${picture('Wood-map').toString('base64')}`;
      const months = t.months(6);
      file('/Documents/Planting-plan.sheet', F.plantingSheet(months), 21, { changed: 0, drafts: [F.plantingSheet(months, [30, 50, 30, 20, 15, 20, 10, 15])] });
      file('/Documents/Grant-application.page', F.grantPage(t, map), 15, { changed: 1, drafts: [F.grantPage(t, map, { draft: true })] });
      file('/Documents/Village-hall-talk.deck', F.talkDeck(t), 8, { changed: 2 });
      file('/Documents/Caring-for-young-trees.md', F.youngTrees, 13);
      file('/Documents/species.csv', F.speciesCsv(), 21);
      for (const [path, content] of Object.entries(F.projectFiles)) file(path, content, 10, { changed: path.endsWith('.js') ? 2 : 10 });
      file('/Downloads/Cwm-Nursery-invoice.txt', F.invoice(t), 2);
      if (prev) return;
      file('/Documents/Old-fence-quote.txt', 'Fencing quote, superseded by the one from Price Fencing.\n', 30);
      vfs.trash(uid, '/Documents/Old-fence-quote.txt');
      for (const path of ['/Documents/Planting-plan.sheet', '/Pictures/Wood-map.png', '/Documents/Grant-application.page', '/Projects/sapling-planner']) {
        const node = vfs.resolve(uid, path);
        if (node) node.starred = true;
      }
      // Folders are older than what is in them.
      for (const node of Object.values(vfs.tree(uid).nodes)) {
        if (node.type === 'dir' && node.id !== 'root') node.created = node.modified = t.ts(-40, 9, 0);
      }
      vfs.save(uid);
    });

    // ------------------------------------------------------------ collections

    /** Stores documents made `ago` days ago (each may say otherwise with `made` / `edited` moments). */
    function put(collection, docs, ago = 0) {
      const all = db.docs(uid, collection);
      const app = manifests.find((a) => (a.collections || []).some((c) => c.name === collection));
      const titleField = app?.collections.find((c) => c.name === collection).title || 'title';
      docs.forEach(({ made, edited, ...doc }, i) => {
        const key = `${collection}/${doc.id}`;
        if (prev && !untouched(all[doc.id]?.updatedAt, key, prev.docs)) return;
        const createdAt = made ?? Math.min(t.ts(-ago, 9, 0) + i * 1000, t.now - 1000);
        const updatedAt = Math.max(createdAt, edited ?? createdAt);
        all[doc.id] = { ...doc, createdAt, updatedAt };
        stamps[key] = updatedAt;
        if (!app) return;
        const ref = `doc:${collection}:${doc.id}`;
        const info = { ref, title: String(doc[titleField] || '(untitled)').slice(0, 80), app: app.id };
        activity.push({ at: createdAt, action: 'create', ...info });
        if (updatedAt - createdAt > MIN) activity.push({ at: updatedAt, action: 'update', ...info });
      });
      db.save(uid, collection);
    }

    part('notes', () => {
      const docs = C.notes(t).map(([key, made, edited, title, body, extra = {}]) => {
        const at = t.ts(-edited, 11, 5 + made % 50);
        return { id: `demo-n-${key}`, title, body, pinned: false, trashed: false, trashedAt: null, history: [], editedAt: at, made: t.ts(-made, 10, 30), edited: at, ...extra };
      });
      const planting = docs.find((d) => d.id === 'demo-n-planting');
      planting.history = [{ at: planting.made, takenAt: t.ts(-12, 19, 0), title: planting.title, body: C.oldPlanting }];
      put('notes', docs);
      prefs('notes', { last: 'demo-n-home' });
    });

    part('tasks', () => {
      put('tasklists', C.TASK_LISTS.map(([name, color], i) => ({ id: `demo-list-${name.toLowerCase()}`, name, color, order: i + 1 })), 30);
      put('tasks', C.tasks(t).map((task, i) => {
        const made = t.ts(-(task.done ? 12 : 8 - (i % 6)), 8, 30 + i);
        return {
          notes: '', done: false, doneAt: null, time: '', priority: 0, tags: [], subtasks: [], repeat: null, ...task, id: `demo-t-${task.id}`,
          order: made + i, addedAt: made + i, made, edited: task.doneAt || made,
        };
      }));
    });

    part('calendar', () => {
      put('events', C.events(t).map((e, i) => ({ ...e, id: `demo-e-${e.id}`, made: t.ts(-(17 - (i % 9)), 20, i) })));
    });

    part('contacts', () => put('contacts', C.contacts(t).map((c, i) => ({ ...c, id: `demo-c-${c.id}`, made: t.ts(-(38 - i * 2), 19, i) }))));

    part('habits', () => put('habits', C.habits(t).map((h) => ({ ...h, id: `demo-h-${h.id}`, made: t.ts(-33, 8, 0), edited: h.days[t.day(0)] ? t.ts(0, 8, 5) : t.ts(-1, 21, 0) }))));

    part('journal', () => {
      // One entry per date: once the visitor has written or edited one, the journal keeps its dates.
      if (prev && Object.values(db.docs(uid, 'journal')).some((d) => !untouched(d.updatedAt, `journal/${d.id}`, prev.docs))) return;
      put('journal', C.journal(t).map(({ ago, ...entry }) => ({ ...entry, made: t.ts(-ago, 20, 15) })).reverse());
    });

    part('ledger', () => {
      put('ledger_accounts', C.ACCOUNTS.map(([name, opening]) => ({ id: `acc-${name.toLowerCase()}`, name, opening })), 96);
      const colours = ['#5f9e4a', '#3b8fb8', '#c98a1c', '#bd4f77', '#8a67c2', '#c4683d', '#2a9884', '#a2912a', '#6b7fd0', '#b05555', '#7d8b7f'];
      put('ledger_categories', C.CATEGORIES.map(([name, kind], i) => ({ id: `cat-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`, name, kind, color: colours[i % colours.length] })), 96);
      const made = (date) => { const k = Math.round((new Date(`${date}T12:00`) - new Date(`${t.day(0)}T12:00`)) / DAY); return t.ts(k, 18, 0); };
      put('transactions', C.transactions(t).map((x) => ({ ...x, made: made(x.date) })));
      put('budgets', C.BUDGETS.map(([category, limit], i) => ({ id: `demo-budget${i + 1}`, category, limit })), 30);
      const first = new Date();
      const next = new Date(first.getFullYear(), first.getMonth() + 1, 1, 12);
      const due = `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, '0')}-01`;
      put('ledger_rules', [{ id: 'demo-insurance', amount: -17.5, category: 'Insurance', payee: 'Woodland cover', note: 'Monthly premium', account: 'Bank', every: 'monthly', day: 1, next: due }], 41);
    });

    part('cards', () => {
      const start = new Date(t.now);
      start.setHours(0, 0, 0, 0);
      const dueIn = (days) => { const d = new Date(start); d.setDate(d.getDate() + days); return d.getTime(); };
      put('carddecks', C.DECKS.map(([deckId, name, description]) => ({ id: deckId, name, description, newPerDay: 5 })), 17);
      const cards = [];
      const log = [];
      for (const [deckId, , , list] of C.DECKS) {
        list.forEach(([front, back], i) => {
          const learnt = i < Math.round(list.length * 0.65);
          const interval = 2 + ((i * 3) % 24);
          const s = learnt ? { state: 'review', step: 0, interval, ease: 2.5, reps: 3 + (i % 3), lapses: i % 5 === 4 ? 1 : 0, due: dueIn(i % 2 ? 0 : 1 + (i % 6)), last: t.ts(-Math.min(interval, 6), 7, 40) } : null;
          cards.push({ id: `${deckId}-${i + 1}`, deckId, front, back, reverse: false, s, r: null });
          if (!learnt) return;
          for (let k = 1; k <= 3; k++) {
            const ago = (i + k * 3) % 11 + 1;
            const at = t.ts(-ago, 7, 30 + i);
            log.push({ id: `demo-log-${deckId}-${i + 1}-${k}`, date: t.day(-ago), at, deckId, cardId: `${deckId}-${i + 1}`, dir: 's', rating: (i + k) % 7 === 0 ? 2 : 3, was: k === 1 ? 'new' : 'review', made: at });
          }
        });
      }
      put('flashcards', cards, 17);
      put('cardlog', log);
      prefs('cards', { seeded: true });
    });

    part('clock', () => {
      const alarms = [
        { id: 'demo-alarm-gauge', time: '07:30', label: 'Read the brook gauge', days: [1, 2, 3, 4, 5], enabled: true, snoozed: false },
        { id: 'demo-alarm-chorus', time: '05:45', label: 'Dawn chorus walk', days: [0], enabled: false, snoozed: false },
      ];
      const nextAt = (time, day) => {
        const [h, m] = time.split(':').map(Number);
        const d = new Date(t.now);
        d.setHours(h, m, 0, 0);
        d.setDate(d.getDate() + ((day - d.getDay() + 7) % 7));
        if (d.getTime() <= t.now) d.setDate(d.getDate() + 7);
        return d.getTime();
      };
      put('alarms', alarms.map((a) => ({ ...a, nextAt: a.enabled ? Math.min(...a.days.map((d) => nextAt(a.time, d))) : null })), 20);
      for (const day of prev ? [] : alarms[0].days) {
        system.setReminder(uid, `clock.alarm.demo-alarm-gauge.${day}`, { app: 'clock', title: alarms[0].label, body: 'Alarm · weekdays', at: nextAt(alarms[0].time, day), repeat: 'weekly', args: { tab: 'alarms', id: 'demo-alarm-gauge' } });
      }
      put('timers', [['demo-timer-kettle', 'Kettle for the volunteers', 4], ['demo-timer-tea', 'Tea break', 15]].map(([timerId, name, minutes]) => (
        { id: timerId, name, duration: minutes * MIN, remaining: minutes * MIN, endsAt: 0, state: 'idle' })), 12);
      put('focussessions', [[1, 9, 'Grant paperwork'], [1, 10, 'Grant paperwork'], [2, 19, 'Planting map'], [3, 9, 'Volunteer rota'], [6, 20, 'Talk slides'], [8, 9, 'Species list']].map(([ago, hour, label], i) => {
        const at = t.ts(-ago, hour, 25);
        return { id: `demo-focus${i + 1}`, date: t.day(-ago), start: `${String(hour).padStart(2, '0')}:00`, at, minutes: 25, label, made: at };
      }));
      prefs('clock', { cities: C.CITIES });
    });

    part('board', () => {
      let n = 0;
      const el = (type, props) => ({ id: `demo-el${++n}`, type, ...props });
      const area = (x, y, w, h, text, color) => el('rect', { x, y, w, h, text, color, fill: 'tint', sw: 2 });
      const sticky = (x, y, text, color) => el('note', { x, y, w: 180, h: 130, text, color });
      const label = (x, y, text, size) => el('text', { x, y, w: Math.ceil(text.length * size * 0.6), h: Math.ceil(size * 1.3), text, size, color: 'ink' });
      const card = (x, y, title, kind, collection, docId, app) => el('card', { x, y, w: 240, h: 86, title, label: kind, item: { type: 'doc', app, collection, id: docId } });
      const arrow = (a, b, text = '') => el('arrow', { a: { id: a.id, x: a.x, y: a.y }, b: { id: b.id, x: b.x, y: b.y }, color: 'grey', sw: 2, head: true, text });
      const title = label(0, -80, 'This winter in the wood', 40);
      const now = area(0, 0, 200, 90, 'Now: heel in and plant', 'moss');
      const next = area(300, 0, 200, 90, 'Next: coppice coupe B', 'amber');
      const later = area(600, 0, 200, 90, 'Spring: pond and boxes', 'lake');
      const elements = [title, now, next, later, arrow(now, next), arrow(next, later),
        sticky(10, 140, '240 trees\nabout 30 per work party', 'leaf'), sticky(210, 140, 'Ash by the footpath comes down before anyone plants under it', 'peach'),
        sticky(410, 140, 'Ask June about the charcoal hearth', 'lilac'), sticky(610, 140, 'Bat check before cutting anything hollow', 'rose'),
        card(20, 320, 'Winter planting plan', 'Note', 'notes', 'demo-n-planting', 'notes'),
        card(290, 320, 'Submit the woodland grant claim', 'Task', 'tasks', 'demo-t-claim', 'tasks'),
        card(560, 320, 'Ecology walk with Priya', 'Event', 'events', 'demo-e-priya', 'calendar'),
      ];
      if (ids['/Pictures/Wood-map.png']) elements.push(el('image', { x: 870, y: -10, w: 420, h: 280, path: '/Pictures/Wood-map.png', fileId: ids['/Pictures/Wood-map.png'], name: 'Wood-map.png' }));
      put('boards', [{ id: 'demo-board', name: 'Winter plan', elements, text: elements.map((e) => e.text).filter(Boolean).join('\n'), made: t.ts(-14, 20, 0), edited: t.ts(-1, 19, 30) }]);
      prefs('board', { last: 'demo-board' });
    });

    part('reader', () => {
      const fileId = ids['/Documents/Caring-for-young-trees.md'];
      if (!fileId) return;
      const mark = (markId, text, color, note) => ({ id: markId, start: 0, end: text.length, text, color, note, at: t.ts(-3, 21, 0) });
      const highlights = [
        mark('demo-h1', 'Never plant into waterlogged or frozen ground.', 'gold', 'Tell the Saturday crew.'),
        mark('demo-h2', 'A planting where nine in ten come through has gone well', 'leaf', ''),
      ];
      put('readerbooks', [{ id: fileId, path: '/Documents/Caring-for-young-trees.md', title: 'Caring-for-young-trees', block: 4, progress: 0.35, bookmarks: [], highlights, notesText: highlights.map((h) => `${h.text} ${h.note}`).join(' · '), openedAt: t.ts(-3, 21, 5), made: t.ts(-13, 21, 0), edited: t.ts(-3, 21, 5) }]);
    });

    part('app settings', () => {
      prefs('calculator', {
        history: C.SUMS.map(([expr, result], i) => ({ expr, result, at: t.ts(-2 - i, 18, 0) })),
        functions: [{ id: 1, expr: '1.2*ln(x+1)', on: true, color: 0 }, { id: 2, expr: '0.25*x', on: true, color: 1 }],
      });
      const project = '/Projects/sapling-planner';
      prefs('code', { open: ['/Projects', project], tabs: [`${project}/index.html`, `${project}/planner.js`], active: `${project}/planner.js` });
      prefs('studio', { draft: { path: '/Music/Willow-Brook.song' } });
      prefs('writer', { recent: [{ id: ids['/Documents/Grant-application.page'], path: '/Documents/Grant-application.page', at: t.ts(-1, 16, 40) }] });
    });

    part('sketch', () => {
      // Sketch opens on the brook picture, with an empty layer on top to draw on.
      put('sketch_pixels', [{ id: 'demo-paper.1.0', data: `data:image/png;base64,${picture('Brook-at-dawn').toString('base64')}` }]);
      const layer = (key, name, n) => ({ key, rev: 1, n, name, visible: true, opacity: 1 });
      put('sketch_draft', [{ id: 'meta', w: 960, h: 600, active: 'demo-ink', path: '/Pictures/Brook-at-dawn.png', dirty: false, text: null, layers: [layer('demo-paper', 'Background', 1), layer('demo-ink', 'Layer 1', 0)] }]);
    });

    part('terminal', () => {
      // Arrow up brings these back, newest first.
      put('terminal-history', ['ls /Pictures', 'cat /Documents/species.csv', 'sh /Projects/scripts/woodland.sh'].map((line, i) => ({ id: `demo-cmd${i + 1}`, line })), 2);
    });

    part('games', () => {
      const solved = [[1, 3], [2, 3], [2, 2], [3, 3]];
      prefs('fireflies', { progress: Object.fromEntries(solved.map(([moves, stars], i) => [`c${i + 1}`, { moves, stars }])) });
      prefs('rootbound', { stats: { sapling: { played: 5, won: 3, lost: 2, drawn: 0, streak: 2, best: 2, margin: 7 } } });
    });

    // ------------------------------------------------------------ Roots

    if (!prev) part('links', () => {
      const note = (k) => `doc:notes:demo-n-${k}`;
      const task = (k) => `doc:tasks:demo-t-${k}`;
      const event = (k) => `doc:events:demo-e-${k}`;
      const person = (k) => `doc:contacts:demo-c-${k}`;
      const at = (path) => (ids[path] ? `file:${ids[path]}` : null);
      const sheet = at('/Documents/Planting-plan.sheet');
      const map = at('/Pictures/Wood-map.png');
      const page = at('/Documents/Grant-application.page');
      const deck = at('/Documents/Village-hall-talk.deck');
      const pairs = [
        [note('home'), note('planting')], [note('home'), map], [note('home'), 'doc:boards:demo-board'], [note('home'), person('june')],
        [note('planting'), sheet], [note('planting'), map], [note('planting'), note('order')], [note('planting'), task('heel')], [note('planting'), at('/Projects/sapling-planner/index.html')],
        [note('order'), event('delivery')], [note('order'), person('elis')], [note('order'), at('/Downloads/Cwm-Nursery-invoice.txt')], [note('order'), task('heel')],
        [note('ash'), person('tom')], [note('ash'), event('tom')], [note('ash'), task('felling')], [person('tom'), task('felling')], [note('ash'), person('ben')],
        [note('oak'), at('/Pictures/Grandmother-oak.png')], [note('oak'), person('june')], [person('june'), event('june')], [note('oak'), note('wildlife')],
        [note('grant'), page], [note('grant'), task('claim')], [task('claim'), event('deadline')], [note('grant'), person('priya')], [person('priya'), event('priya')], [task('map'), person('priya')], [task('map'), map],
        [event('talk'), deck], [deck, map], [deck, person('june')],
        [note('volunteers'), person('sam')], [note('volunteers'), event('party')], [note('volunteers'), task('signin')], [note('guards'), task('guards')],
        [note('wildlife'), at('/Pictures/Tawny-owl.png')], [person('nina'), event('nina')], [note('wildlife'), person('nina')], [task('owlbox'), note('wildlife')],
        [note('orchard'), task('prune')], [note('spring'), at('/Pictures/Bluebell-bank.png')], [note('spring'), person('rosa')], [note('dams'), event('gauge')], [task('maya'), person('maya')],
        [note('guards'), person('jonah')], [note('coppice'), event('coppice')], [at('/Documents/Caring-for-young-trees.md'), note('volunteers')],
      ];
      const links = store.read(`u/${uid}/links.json`, []);
      for (const [a, b] of pairs) if (a && b) links.push({ id: id(), a, b, createdAt: t.now - links.length * 1000 });
      store.write(`u/${uid}/links.json`, links);
    });

    // ------------------------------------------------------------ mail, chat, notification

    part('mail', () => {
      const TEAM = { id: 'system', username: 'understory', displayName: 'Understory', color: '#7fb069' };
      const me = { id: uid, username: user.username, displayName: user.displayName, color: user.color };
      const box = store.read(`u/${uid}/mail.json`, {});
      for (const { id: mailId, ago, attach, ...letter } of C.letters(t)) {
        const at = ago ? t.ts(-ago, 8, 45) : t.now + 2000; // today's letter sits above the standard welcome
        if (prev) { // read, starred and filed stay as the visitor has them
          if (box[mailId]) Object.assign(box[mailId], { createdAt: at, updatedAt: at });
          continue;
        }
        const attachments = [];
        if (attach && ids[attach]) {
          const { node, data } = vfs.read(uid, attach);
          const attId = id();
          store.writeBin(`u/${uid}/mail-att/${attId}`, data);
          attachments.push({ id: attId, name: node.name, size: data.length, mime: node.mime });
        }
        box[mailId] = { id: mailId, folder: 'inbox', home: 'inbox', from: TEAM, to: [me], attachments, createdAt: at, updatedAt: at, ...letter };
      }
      const at = t.ts(-1, 21, 10);
      if (!prev || untouched(box['demo-draft']?.updatedAt, 'mail/demo-draft', prev.docs)) {
        box['demo-draft'] = { id: 'demo-draft', folder: 'drafts', home: 'drafts', from: me, to: [], ...C.draftLetter(t), attachments: [], read: true, starred: false, createdAt: at, updatedAt: at };
        stamps['mail/demo-draft'] = at;
      }
      store.write(`u/${uid}/mail.json`, box);
    });

    part('chat', () => {
      if (prev) {
        const file = 'shared/chat/messages/demo-willow-brook.json';
        const when = new Map(C.chatLines.map(([ago, hour, minute], i) => [`demo-msg${i + 1}`, t.ts(-ago, hour, minute)]));
        const messages = store.read(file, null);
        if (!messages) return;
        for (const m of messages) if (m.seeded && m.from === uid && when.has(m.id)) m.createdAt = when.get(m.id);
        store.write(file, messages.sort((a, b) => a.createdAt - b.createdAt));
        return;
      }
      // The same starting value as the chat module, so #general is never lost if this is the first read.
      const rooms = store.read('shared/chat/rooms.json', () => ({
        general: { id: 'general', type: 'room', name: 'general', topic: 'Everyone on this server', members: [], createdBy: null, createdAt: 0 },
      }));
      const rid = 'demo-willow-brook';
      if (!rooms[rid] && Object.values(rooms).some((r) => r.type === 'room' && r.name.toLowerCase() === 'willow-brook')) return;
      rooms[rid] = { id: rid, type: 'room', name: 'willow-brook', topic: 'Work parties and sightings (the demo wood)', members: [uid], createdBy: uid, createdAt: t.ts(-7, 18, 0) };
      store.write('shared/chat/rooms.json', rooms);
      const kept = store.read(`shared/chat/messages/${rid}.json`, []).filter((m) => !m.seeded);
      const mine = C.chatLines.map(([ago, hour, minute, text, emoji], i) => ({ id: `demo-msg${i + 1}`, from: uid, text, createdAt: t.ts(-ago, hour, minute), reactions: { [emoji]: [uid] }, seeded: true }));
      store.write(`shared/chat/messages/${rid}.json`, [...mine, ...kept].sort((a, b) => a.createdAt - b.createdAt));
      system.setPrefs(uid, 'chat', { room: rid });
    });

    if (!prev) part('notification', () => {
      system.notify(uid, { title: 'Willow Brook Wood is ready to explore', body: 'This demo account is full of a small woodland. Open this to start at the home note.', app: 'notes', args: { id: 'demo-n-home', collection: 'notes' } });
    });

    // Last, so that the history reads as weeks of work instead of one busy second.
    part('activity', () => {
      // On a refresh, what was written here before for the re-dated items goes; everything else stays.
      const fresh = new Set(activity.map((a) => a.ref));
      const seeded = (a) => a.seed || (!prev.docs && a.at <= prev.seededAt);
      const kept = prev ? system.activity(uid).filter((a) => !(seeded(a) && fresh.has(a.ref))) : [];
      const all = [...activity.map((a) => ({ ...a, seed: true })), ...kept].sort((a, b) => b.at - a.at);
      store.write(`u/${uid}/activity.json`, all.slice(0, 2000));
    });

    store.write(marker, { seededAt: t.now, day: t.day(0), docs: stamps, files: fileStamps });
  }

  const isDemo = (user) => user.username.toLowerCase() === 'demo';
  hooks.register.push((user) => {
    if (isDemo(user)) seed(user);
  });

  // An account made by hand under this name, with another password, would leave the demo button unable to sign in.
  const register = auth.register.bind(auth);
  auth.register = (details) => {
    if (String(details?.username ?? '').trim().toLowerCase() === 'demo' && details.password !== 'understory') {
      throw new HttpError(409, 'The name “demo” belongs to the demo account. Use “Explore with the demo account”, or pick another name.');
    }
    return register(details);
  };

  // "Explore with the demo account" signs in to the same account every time: on a later day, bring the wood up to date.
  const login = auth.login.bind(auth);
  auth.login = (credentials) => {
    const user = login(credentials);
    if (isDemo(user)) {
      try {
        const prev = store.read(`u/${user.id}/demo.json`, null);
        if (prev && (prev.day || demoClock(new Date(prev.seededAt)).day(0)) < demoClock().day(0)) seed(user, prev);
      } catch (e) {
        console.error('Demo content: could not bring the dates up to today:', e);
      }
    }
    return user;
  };
}
