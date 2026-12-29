/** Turns the activity log, every app collection and the file system into one list of "what happened on which day". */
import { fmt } from '@os/ui';

/** Data colours, chosen to stay readable on both the dark and the light wood. */
const COLORS = {
  notes: '#6fb54e', tasks: '#e59a2c', calendar: '#3f9bd1', files: '#8d9aa8', journal: '#d65a82', habits: '#26a88d',
  contacts: '#8f79dd', ledger: '#d9533f', cards: '#e6bd2e', clock: '#f07f4a', board: '#5275d9', music: '#b852b8', reader: '#97b833',
};
export const colorOf = (app) => COLORS[app] || `hsl(${[...String(app)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7)} 55% 52%)`;

/** When one item was touched several ways on a day, the most telling verb wins. */
const RANK = { removed: 7, trashed: 6, finished: 5, 'checked off': 4, made: 3, restored: 2, moved: 1, edited: 0 };
const VERB = { create: 'made', update: 'edited', delete: 'removed', move: 'moved', rename: 'moved', trash: 'trashed', restore: 'restored', copy: 'made' };

export const dayKey = (t) => fmt.iso(t);
export const parseDay = (key) => { const [y, m, d] = key.split('-').map(Number); return new Date(y, m - 1, d, 12); };
export const addDays = (key, n) => { const d = parseDay(key); d.setDate(d.getDate() + n); return dayKey(d.getTime()); };
export const longDay = (key) => parseDay(key).toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

export async function loadData(ctx) {
  const apps = ctx.apps();
  const collections = apps.flatMap((a) => (a.collections || []).map((c) => ({ name: c.name, app: a.id, label: c.label || a.name, title: c.title || 'title' })));
  const [log, files, trash, ...lists] = await Promise.all([
    ctx.api.get('/api/activity'),
    ctx.fs.all(),
    ctx.fs.listTrash(),
    ...collections.map((c) => ctx.db(c.name).list()),
  ]);

  const days = new Map(); // day -> Map(ref -> item)
  // timed: false for things that carry only a date (a habit check-off): no clock time is shown for them.
  const add = (ref, at, action, info, timed = true) => {
    if (!at || !Number.isFinite(at)) return;
    const day = dayKey(at);
    if (!days.has(day)) days.set(day, new Map());
    const items = days.get(day);
    const old = items.get(ref);
    if (!old) items.set(ref, { ref, day, at, action, timed, ...info });
    else {
      if (timed && (!old.timed || at > old.at)) Object.assign(old, { at, timed });
      if (RANK[action] > RANK[old.action]) old.action = action;
    }
  };

  const docs = new Map(); // ref -> info for documents that still exist
  const hidden = new Set(); // notes in the Trash are ignored everywhere
  const dated = []; // entries that carry their own date, for "On this day"
  const birthdays = []; // [{ md: 'MM-DD', ...contact }]
  collections.forEach((c, i) => {
    for (const doc of lists[i]) {
      const ref = `doc:${c.name}:${doc.id}`;
      if (doc.trashed) { hidden.add(ref); continue; }
      const raw = String(doc[c.title] || '').trim();
      const title = c.name === 'journal' && raw ? `Journal, ${parseDay(raw).toLocaleDateString([], { day: 'numeric', month: 'short' })}` : raw || '(untitled)';
      const info = { app: c.app, label: c.label, title, collection: c.name, id: doc.id, exists: true };
      docs.set(ref, info);
      add(ref, doc.createdAt, 'made', info);
      if (doc.updatedAt - doc.createdAt > 60_000) add(ref, doc.updatedAt, 'edited', info);
      if (c.name === 'tasks' && doc.done && doc.doneAt) add(ref, typeof doc.doneAt === 'number' ? doc.doneAt : Date.parse(doc.doneAt), 'finished', info);
      if (c.name === 'habits') {
        for (const [d, on] of Object.entries(doc.days || {})) if (on) add(ref, parseDay(d).setHours(0, 0, 0, 0), 'checked off', info, false);
      }
      if (c.name === 'contacts' && /-\d\d-\d\d$/.test(doc.birthday || '')) birthdays.push({ ref, md: doc.birthday.slice(-5), action: 'has a birthday', ...info });
      if ((c.name === 'journal' || c.name === 'events') && /^\d{4}-\d\d-\d\d$/.test(doc.date || '')) {
        dated.push({ ref, day: doc.date, action: c.name === 'journal' ? 'written for' : 'planned for', ...info });
      }
    }
  });

  const byId = new Map(files.map((f) => [f.id, f]));
  const fileInfo = (f) => ({ app: 'files', label: f.type === 'dir' ? 'Folder' : 'File', title: f.name, path: f.path, isDir: f.type === 'dir', exists: true });
  for (const f of files) {
    if (f.type !== 'file') continue;
    add(`file:${f.id}`, f.created, 'made', fileInfo(f));
    if (f.modified - f.created > 60_000) add(`file:${f.id}`, f.modified, 'edited', fileInfo(f));
  }

  const trashed = new Set(trash.map((f) => `file:${f.id}`));
  for (const e of log) {
    if (hidden.has(e.ref)) continue;
    let info = docs.get(e.ref);
    if (!info && e.ref.startsWith('file:') && byId.has(e.ref.slice(5))) info = fileInfo(byId.get(e.ref.slice(5)));
    info ||= { app: e.app, label: apps.find((a) => a.id === e.app)?.name || e.app, title: e.title || '(untitled)', exists: false, inTrash: trashed.has(e.ref) };
    add(e.ref, e.at, info.inTrash ? 'trashed' : VERB[e.action] || 'edited', info);
  }

  const out = new Map();
  for (const [day, items] of days) out.set(day, [...items.values()].sort((a, b) => b.at - a.at));
  const appNames = Object.fromEntries(apps.map((a) => [a.id, a.name]));
  return { days: out, dated, birthdays, appNames };
}

export const itemsOn = (data, day) => data.days.get(day) || [];

/** Consecutive active days: the run that ends today (or yesterday, while today is still empty) and the best run ever. */
export function streaks(data, today) {
  let current = 0;
  for (let d = itemsOn(data, today).length ? today : addDays(today, -1); itemsOn(data, d).length; d = addDays(d, -1)) current++;
  let longest = 0;
  let run = 0;
  let prev = null;
  for (const d of [...data.days.keys()].filter((k) => k <= today).sort()) {
    run = prev && addDays(prev, 1) === d ? run + 1 : 1;
    longest = Math.max(longest, run);
    prev = d;
  }
  return { current, longest };
}

/** The same date a week, one or three months, and whole years ago, with whatever happened or is dated then. */
export function onThisDay(data, today) {
  const now = parseDay(today);
  const monthsBack = (n) => {
    const d = new Date(now.getFullYear(), now.getMonth() - n, 1, 12);
    if (now.getDate() > new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()) return null;
    d.setDate(now.getDate());
    return dayKey(d.getTime());
  };
  const marks = [['One week ago', addDays(today, -7)], ['One month ago', monthsBack(1)], ['Three months ago', monthsBack(3)], ['Six months ago', monthsBack(6)]];
  for (let y = 1; y <= 10; y++) marks.push([y === 1 ? 'One year ago' : `${y} years ago`, monthsBack(12 * y)]);
  const born = data.birthdays.filter((b) => b.md === today.slice(5));
  const found = marks.map(([label, day]) => {
    if (!day) return null;
    const items = [...itemsOn(data, day)];
    for (const d of data.dated) if (d.day === day && !items.some((i) => i.ref === d.ref)) items.push(d);
    return items.length ? { label, day, items } : null;
  }).filter(Boolean);
  return born.length ? [{ label: 'Birthdays today', day: today, items: born }, ...found] : found;
}
