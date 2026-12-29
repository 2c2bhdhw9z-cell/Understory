// Pure task logic: dates, views, grouping, sorting, repeats and ordering. No imports, so tests can use it in Node.

export const LIST_COLORS = ['#8cc474', '#6cbfdc', '#edae49', '#e07a9d', '#ab9ae8', '#e29066', '#63bfa6', '#c2b255'];
export const PRIORITY_LABELS = ['None', 'Low', 'Medium', 'High'];
export const REPEATS = ['daily', 'weekly', 'monthly', 'yearly'];
export const SORTS = [
  { value: 'manual', label: 'My order' },
  { value: 'due', label: 'Due date' },
  { value: 'priority', label: 'Priority' },
  { value: 'title', label: 'Title' },
  { value: 'created', label: 'Newest first' },
];

// ---------------------------------------------------------------- dates (local 'YYYY-MM-DD' and 'HH:MM')

export const pad = (n) => String(n).padStart(2, '0');
export const iso = (t = Date.now()) => { const d = new Date(t); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
export const hhmm = (t = Date.now()) => { const d = new Date(t); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
export const parseISO = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
export const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && iso(parseISO(s)) === s;
export const isTime = (s) => typeof s === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
/** "17:30", "5pm", "930", "noon" → 'HH:MM'; '' for an empty box; null if it is not a time. */
export function parseClock(text) {
  const s = String(text).trim().toLowerCase().replace(/\s+/g, '').replace(/[.h]/g, ':').replace(/:(?=[ap]m?$|$)/, '');
  if (!s) return '';
  if (s === 'noon') return '12:00';
  if (s === 'midnight') return '00:00';
  const m = /^(\d{1,2})(?::?([0-5]\d))?(a|p|am|pm)?$/.exec(s.replace(/([ap]):m:?$/, '$1m'));
  if (!m) return null;
  let h = Number(m[1]);
  const min = Number(m[2] || 0);
  if (m[3]) {
    if (h < 1 || h > 12) return null;
    h = (h % 12) + (m[3][0] === 'p' ? 12 : 0);
  }
  return h <= 23 ? `${pad(h)}:${pad(min)}` : null;
}
export const addDays = (s, n) => { const d = parseISO(s); d.setDate(d.getDate() + n); return iso(d); };
export const diffDays = (a, b) => Math.round((parseISO(a) - parseISO(b)) / 86_400_000);
const lastDay = (year, month) => new Date(year, month + 1, 0).getDate();
export function addMonths(s, n, day) {
  const d = parseISO(s);
  const target = new Date(d.getFullYear(), d.getMonth() + n, 1);
  target.setDate(Math.min(day || d.getDate(), lastDay(target.getFullYear(), target.getMonth())));
  return iso(target);
}
/** Milliseconds of the due moment, or null. */
export const dueMoment = (t) => (t.due ? new Date(`${t.due}T${t.time || '00:00'}`).getTime() : null);
export const nextMonday = (today) => addDays(today, ((8 - parseISO(today).getDay()) % 7) || 7);

/** "Today", "Tomorrow", "Friday", "5 Jan", "5 Jan 2028". */
export function dayLabel(day, today) {
  const n = diffDays(day, today);
  if (n === 0) return 'Today';
  if (n === 1) return 'Tomorrow';
  if (n === -1) return 'Yesterday';
  const d = parseISO(day);
  if (n > 1 && n < 7) return d.toLocaleDateString([], { weekday: 'long' });
  return d.toLocaleDateString([], d.getFullYear() === parseISO(today).getFullYear()
    ? { day: 'numeric', month: 'short' }
    : { day: 'numeric', month: 'short', year: 'numeric' });
}
export const longDay = (day) => parseISO(day).toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' });

// ---------------------------------------------------------------- documents

/** Tasks can come from other apps (Forage, Calendar...), so never trust the shape. */
export function normalize(t) {
  return {
    ...t,
    title: typeof t.title === 'string' ? t.title : '',
    notes: typeof t.notes === 'string' ? t.notes : '',
    done: !!t.done,
    doneAt: Number(t.doneAt) || null,
    due: isDate(t.due) ? t.due : '',
    time: isDate(t.due) && isTime(t.time) ? t.time : '',
    priority: [1, 2, 3].includes(t.priority) ? t.priority : 0,
    list: typeof t.list === 'string' ? t.list.trim() : '',
    tags: Array.isArray(t.tags) ? [...new Set(t.tags.filter((x) => typeof x === 'string' && x.trim()))] : [],
    subtasks: Array.isArray(t.subtasks) ? t.subtasks.filter(Boolean).map((s, i) => ({ id: String(s.id || `s${i}`), title: String(s.title || ''), done: !!s.done })) : [],
    repeat: REPEATS.includes(t.repeat) ? t.repeat : null,
    every: Math.min(999, Math.max(1, Math.round(Number(t.every) || 1))),
    weekdays: t.repeat === 'daily' && !!t.weekdays,
    order: Number.isFinite(t.order) ? t.order : t.createdAt || 0,
  };
}

export const listKey = (name) => String(name || '').trim().toLowerCase();

// ---------------------------------------------------------------- views

export const isOverdue = (t, today, time) => !t.done && !!t.due && (t.due < today || (t.due === today && !!t.time && t.time < time));

/** view: 'today' | 'upcoming' | 'overdue' | 'all' | 'done' | 'inbox' | 'list:<name>' */
export function inView(t, view, today, time) {
  if (view === 'done') return t.done;
  if (t.done) return false;
  if (view === 'today') return !!t.due && t.due <= today;
  if (view === 'upcoming') return !!t.due && t.due > today;
  if (view === 'overdue') return isOverdue(t, today, time);
  if (view === 'inbox') return !t.list;
  if (view.startsWith('list:')) return listKey(t.list) === listKey(view.slice(5));
  return true;
}

/** Finished tasks that belong under a view's "Completed" heading. */
export function doneInView(t, view, today) {
  if (!t.done) return false;
  if (view === 'today') return !!t.doneAt && iso(t.doneAt) === today;
  if (view === 'inbox') return !t.list;
  if (view.startsWith('list:')) return listKey(t.list) === listKey(view.slice(5));
  return false;
}

export function matchesQuery(t, query) {
  const hay = [t.title, t.notes, t.list && '@' + t.list, ...t.tags.map((x) => '#' + x), ...t.subtasks.map((s) => s.title)].join('\n').toLowerCase();
  return query.toLowerCase().split(/\s+/).filter(Boolean).every((word) => hay.includes(word));
}

const byOrder = (a, b) => a.order - b.order || (a.createdAt || 0) - (b.createdAt || 0) || String(a.id).localeCompare(String(b.id));
const dueKey = (t) => (t.due ? `${t.due} ${t.time || '99:99'}` : '9999');
export function comparator(sort) {
  if (sort === 'due') return (a, b) => dueKey(a).localeCompare(dueKey(b)) || b.priority - a.priority || byOrder(a, b);
  if (sort === 'priority') return (a, b) => b.priority - a.priority || dueKey(a).localeCompare(dueKey(b)) || byOrder(a, b);
  if (sort === 'title') return (a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: 'base', numeric: true }) || byOrder(a, b);
  if (sort === 'created') return (a, b) => (b.addedAt || b.createdAt || 0) - (a.addedAt || a.createdAt || 0) || byOrder(a, b);
  return byOrder;
}

const byDoneAt = (a, b) => (b.doneAt || 0) - (a.doneAt || 0);

/**
 * The sections of the list view: [{ key, label, tasks, patch?, muted? }].
 * `patch` is what a task takes on when it is dropped into the section.
 */
export function groupTasks(tasks, { view, today, time, sort, lists = [], query = '', tag = null }) {
  const cmp = comparator(sort);
  const tagged = tag ? tasks.filter((t) => t.tags.includes(tag)) : tasks;
  const section = (key, label, list, extra = {}) => ({ key, label, tasks: list, ...extra });
  const groupBy = (list, keyOf) => {
    const map = new Map();
    for (const t of list) {
      const k = keyOf(t);
      if (!map.has(k)) map.set(k, []);
      map.get(k).push(t);
    }
    return map;
  };

  if (query.trim()) {
    const found = tagged.filter((t) => matchesQuery(t, query));
    return [
      section('open', 'Open', found.filter((t) => !t.done).sort(cmp)),
      section('done', 'Completed', found.filter((t) => t.done).sort(byDoneAt), { muted: true }),
    ].filter((g) => g.tasks.length);
  }

  const open = tagged.filter((t) => inView(t, view, today, time));
  const done = tagged.filter((t) => doneInView(t, view, today)).sort(byDoneAt);
  const completed = done.length ? [section('completed', view === 'today' ? 'Completed today' : 'Completed', done, { muted: true, collapsible: true })] : [];
  let groups;

  if (view === 'done') {
    const byDay = groupBy(open.sort(byDoneAt), (t) => (t.doneAt ? iso(t.doneAt) : ''));
    groups = [...byDay].map(([day, list]) => section('done-' + day, day ? dayLabel(day, today) : 'Earlier', list, { muted: true }));
  } else if (view === 'today') {
    groups = [
      section('overdue', 'Overdue', open.filter((t) => t.due < today).sort(sort === 'manual' ? comparator('due') : cmp), { danger: true, fixed: true }),
      section('today', 'Today', open.filter((t) => t.due === today).sort(cmp), { patch: { due: today } }),
    ];
  } else if (view === 'upcoming' || view === 'overdue') {
    const byDay = groupBy([...open].sort((a, b) => a.due.localeCompare(b.due)), (t) => t.due);
    groups = [...byDay].map(([day, list]) => {
      const n = diffDays(day, today);
      const label = n === 1 || (n <= 0 && n >= -1) ? `${dayLabel(day, today)} · ${longDay(day)}` : longDay(day) + (day.slice(0, 4) !== today.slice(0, 4) ? ` ${day.slice(0, 4)}` : '');
      return section('day-' + day, label, list.sort(cmp), { patch: view === 'upcoming' ? { due: day } : undefined, danger: view === 'overdue' });
    });
  } else if (view === 'all') {
    const names = new Map(lists.map((l) => [listKey(l), l]));
    for (const t of open) if (t.list && !names.has(listKey(t.list))) names.set(listKey(t.list), t.list);
    const byList = groupBy(open, (t) => listKey(t.list));
    groups = [['', 'Inbox'], ...names].map(([key, name]) => section('list-' + key, name, (byList.get(key) || []).sort(cmp), { patch: { list: key ? name : '' } }));
  } else {
    const name = view === 'inbox' ? '' : view.slice(5);
    groups = [section('open', '', open.sort(cmp), { patch: { list: name } })];
  }
  return [...groups.filter((g) => g.tasks.length), ...completed];
}

/** Today's progress: what was finished today against what is still due. */
export function daySummary(tasks, today, time) {
  const done = tasks.filter((t) => t.done && t.doneAt && iso(t.doneAt) === today).length;
  const open = tasks.filter((t) => !t.done && t.due && t.due <= today);
  const overdue = tasks.filter((t) => isOverdue(t, today, time)).length;
  return { done, left: open.length, total: done + open.length, overdue };
}

// ---------------------------------------------------------------- repeating

export function repeatLabel(t) {
  if (!t.repeat) return '';
  if (t.weekdays) return 'Every weekday';
  const unit = { daily: 'day', weekly: 'week', monthly: 'month', yearly: 'year' }[t.repeat];
  if ((t.every || 1) > 1) return `Every ${t.every} ${unit}s`;
  return { daily: 'Daily', weekly: 'Weekly', monthly: 'Monthly', yearly: 'Yearly' }[t.repeat];
}

/** The day after `day` on which a repeating task comes round again. */
export function stepRepeat(t, day) {
  const every = t.every || 1;
  if (t.repeat === 'daily') {
    if (!t.weekdays) return addDays(day, every);
    let next = addDays(day, 1);
    while ([0, 6].includes(parseISO(next).getDay())) next = addDays(next, 1);
    return next;
  }
  if (t.repeat === 'weekly') return addDays(day, 7 * every);
  // "The 31st" must not drift to the 28th for good after February: keep the day it was set up with.
  const d = parseISO(day);
  const clamped = d.getDate() === lastDay(d.getFullYear(), d.getMonth());
  const anchor = clamped && t.monthDay > d.getDate() ? t.monthDay : d.getDate();
  return addMonths(day, (t.repeat === 'yearly' ? 12 : 1) * every, anchor);
}

/** The new document to create when a repeating task is completed today. */
export function nextOccurrence(t, today) {
  let due = stepRepeat(t, t.due || today);
  let monthDay = t.monthDay || (t.due ? parseISO(t.due).getDate() : parseISO(today).getDate());
  for (let i = 0; due <= today && i < 5000; i++) due = stepRepeat({ ...t, monthDay }, due);
  const { id, createdAt, updatedAt, spawned, ...rest } = t;
  return { ...rest, done: false, doneAt: null, due, monthDay, subtasks: t.subtasks.map((s) => ({ ...s, done: false })), addedAt: Date.now() };
}

// ---------------------------------------------------------------- manual order

/**
 * New `order` values that place `moving` (in this sequence) before index `at` of `rest`
 * (the section's other tasks, in display order). Returns [{ id, order }].
 */
export function placeAt(rest, moving, at) {
  const before = rest[at - 1]?.order;
  const after = rest[at]?.order;
  const sorted = rest.every((t, i) => !i || rest[i - 1].order < t.order);
  const k = moving.length;
  if (sorted && !(before !== undefined && after !== undefined && after - before < 1e-6 * (k + 1))) {
    const lo = before ?? (after ?? Date.now()) - (k + 1);
    const hi = after ?? lo + (k + 1);
    return moving.map((t, i) => ({ id: t.id, order: lo + ((hi - lo) * (i + 1)) / (k + 1) }));
  }
  const all = [...rest.slice(0, at), ...moving, ...rest.slice(at)];
  const base = Math.min(...all.map((t) => t.order));
  return all.map((t, i) => ({ id: t.id, order: base + i }));
}
