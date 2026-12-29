// Events, repeats, birthdays, due tasks and reminders as plain data. Imports only dates.js, so the test runs it in Node.
import {
  addDays, addMonths, at, diffDays, isDate, isTime, minutesOf, monthsBetween, startOfWeek, timeOf, toISO, weekdayOf, formatTime,
} from './dates.js';

export const COLOURS = [
  { value: '', label: 'Theme accent' },
  { value: '#8cc474', label: 'Moss' },
  { value: '#63bfa6', label: 'Teal' },
  { value: '#6cbfdc', label: 'Lake' },
  { value: '#ab9ae8', label: 'Violet' },
  { value: '#e07a9d', label: 'Berry' },
  { value: '#e29066', label: 'Clay' },
  { value: '#edae49', label: 'Amber' },
];
export const REPEATS = ['daily', 'weekly', 'monthly', 'yearly'];
export const REMINDERS = [null, 0, 5, 10, 15, 30, 60, 120, 1440, 2880, 10080];
export const ALL_DAY_REMINDERS = [null, 0, 1440, 2880, 10080];
export const ALL_DAY_HOUR = '09:00'; // when an all-day event's reminder counts from

export function reminderLabel(remind, allDay) {
  if (remind === null || remind === undefined) return 'No reminder';
  const unit = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
  const span = remind % 10080 === 0 && remind ? unit(remind / 10080, 'week') : remind % 1440 === 0 && remind ? unit(remind / 1440, 'day')
    : remind % 60 === 0 && remind ? unit(remind / 60, 'hour') : unit(remind, 'minute');
  if (allDay) return remind === 0 ? 'On the day at 09:00' : `${span} before at 09:00`;
  return remind === 0 ? 'At the start time' : `${span} before`;
}

const clampInt = (v, lo, hi) => Math.min(hi, Math.max(lo, Math.round(Number(v) || lo)));
const text = (v) => (typeof v === 'string' ? v : '');

/** A trustworthy copy of an event document, or null when it has no usable date. Other apps write here too. */
export function normalize(e) {
  if (!e || !isDate(e.date)) return null;
  const date = e.date;
  let endDate = isDate(e.endDate) && e.endDate >= date ? e.endDate : date;
  const allDay = !!e.allDay || !isTime(e.start);
  let start = '';
  let end = '';
  if (!allDay) {
    start = e.start;
    if (!isTime(e.end)) end = timeOf(Math.min(minutesOf(start) + 60, 1439));
    else {
      end = e.end;
      if (endDate === date && end < start) endDate = addDays(date, 1); // 22:00 → 01:00 ends the next day
    }
  }
  const repeat = REPEATS.includes(e.repeat) ? e.repeat : null;
  const remind = e.remind === null || e.remind === undefined || e.remind === '' || !Number.isFinite(Number(e.remind)) ? null : Math.max(0, Math.round(Number(e.remind)));
  return {
    ...e,
    title: text(e.title),
    date,
    endDate,
    allDay,
    start,
    end,
    location: text(e.location),
    notes: text(e.notes),
    color: /^#[0-9a-f]{6}$/i.test(e.color || '') ? e.color : '',
    repeat,
    every: repeat ? clampInt(e.every, 1, 999) : 1,
    weekdays: repeat === 'weekly' && Array.isArray(e.weekdays) ? [...new Set(e.weekdays.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))].sort() : [],
    until: repeat && isDate(e.until) && e.until >= date ? e.until : null,
    skip: repeat && Array.isArray(e.skip) ? e.skip.filter(isDate) : [],
    remind,
  };
}

export const normalizeAll = (docs) => (docs || []).map(normalize).filter(Boolean);

/** The fields an editor or a parser hands over (everything except identity and bookkeeping). */
export const FIELDS = ['title', 'date', 'endDate', 'start', 'end', 'allDay', 'location', 'notes', 'color', 'repeat', 'every', 'weekdays', 'until', 'remind'];
export const pickFields = (e) => Object.fromEntries(FIELDS.map((k) => [k, Array.isArray(e[k]) ? [...e[k]] : e[k] ?? (k === 'weekdays' ? [] : k === 'every' ? 1 : null)]));

// ---------------------------------------------------------------- repeating

const MAX_STEPS = 40000;

/** Start dates of a series, in order, beginning at `from`. Skipped dates and dates after `until` are left out. */
export function* starts(ev, from = ev.date) {
  const skip = new Set(ev.skip || []);
  const ok = (d) => d >= from && d >= ev.date && !skip.has(d);
  const done = (d) => ev.until && d > ev.until;
  if (!ev.repeat) {
    if (ok(ev.date)) yield ev.date;
    return;
  }
  const every = ev.every || 1;
  if (ev.repeat === 'daily') {
    let k = Math.max(0, Math.ceil(diffDays(from, ev.date) / every));
    for (let i = 0; i < MAX_STEPS; i++, k++) {
      const d = addDays(ev.date, k * every);
      if (done(d)) return;
      if (ok(d)) yield d;
    }
  } else if (ev.repeat === 'weekly') {
    const offsets = (ev.weekdays?.length ? ev.weekdays : [weekdayOf(ev.date)]).map((w) => (w + 6) % 7).sort((a, b) => a - b);
    const monday = startOfWeek(ev.date, 1);
    let w = Math.max(0, Math.floor(diffDays(from, monday) / (7 * every)));
    for (let i = 0; i < MAX_STEPS; i++, w++) {
      for (const off of offsets) {
        const d = addDays(monday, w * 7 * every + off);
        if (done(d)) return;
        if (ok(d)) yield d;
      }
    }
  } else {
    const step = (ev.repeat === 'yearly' ? 12 : 1) * every;
    const day = Number(ev.date.slice(8));
    let k = Math.max(0, Math.floor(monthsBetween(ev.date, from) / step));
    for (let i = 0; i < MAX_STEPS; i++, k++) {
      const d = addMonths(ev.date, k * step, day); // the 31st falls on the last day of shorter months
      if (done(d)) return;
      if (ok(d)) yield d;
    }
  }
}

export const firstStart = (ev, from = ev.date) => starts(ev, from).next().value || null;

export function occurrence(ev, date) {
  const endDate = addDays(date, diffDays(ev.endDate, ev.date));
  // `last` is the last day it shows on: something ending at midnight does not spill into the next day.
  const last = !ev.allDay && ev.end === '00:00' && endDate > date ? addDays(endDate, -1) : endDate;
  return {
    kind: 'event', ev, id: ev.id, key: `${ev.id}@${date}`, date, endDate, last,
    start: ev.start, end: ev.end, allDay: ev.allDay, title: ev.title, color: ev.color, location: ev.location, repeating: !!ev.repeat,
  };
}

/** Every occurrence of one event that touches [from, to]. */
export function occurrencesIn(ev, from, to) {
  const span = diffDays(ev.endDate, ev.date);
  const out = [];
  for (const d of starts(ev, addDays(from, -span))) {
    if (d > to) break;
    out.push(occurrence(ev, d));
    if (out.length > 1500) break;
  }
  return out;
}

export function repeatLabel(ev) {
  if (!ev.repeat) return '';
  const days = ev.repeat === 'weekly' && ev.weekdays?.length ? ev.weekdays : null;
  const every = ev.every || 1;
  const unit = { daily: 'day', weekly: 'week', monthly: 'month', yearly: 'year' }[ev.repeat];
  let out = every > 1 ? `Every ${every} ${unit}s` : { daily: 'Daily', weekly: 'Weekly', monthly: 'Monthly', yearly: 'Yearly' }[ev.repeat];
  if (days && days.join() === '1,2,3,4,5' && every === 1) out = 'Every weekday';
  else if (days && (days.length > 1 || days[0] !== weekdayOf(ev.date))) {
    const names = [...days].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7)).map((d) => ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d]);
    out += ` on ${names.join(', ')}`;
  }
  return out;
}

// ---------------------------------------------------------------- changing a series
// A plan is a list of { id, after } (after = null deletes), which the store applies and can undo.

const shiftDays = (list, delta) => (delta ? list.map((d) => addDays(d, delta)) : list);

/**
 * Saving `values` for the occurrence of `base` that started on `occDate`.
 * scope: 'one' (only this occurrence) | 'following' | 'all'. newId() supplies the id of a split-off event.
 */
export function planEdit(base, occDate, values, scope, newId) {
  const next = pickFields(values);
  if (!base.repeat) return [{ id: base.id, after: { ...base, ...next, skip: [] } }];
  const delta = diffDays(next.date, occDate);
  const span = diffDays(next.endDate, next.date);
  const first = firstStart(base);
  if (scope === 'all' || (scope === 'following' && (!first || occDate <= first))) {
    // Without a repeat the series becomes this one event, on the date the person is looking at.
    const date = next.repeat ? addDays(base.date, delta) : next.date;
    let until = next.repeat ? next.until : null;
    if (until && delta && until === base.until) until = addDays(until, delta);
    return [{ id: base.id, after: { ...base, ...next, date, endDate: addDays(date, span), until, skip: next.repeat ? shiftDays(base.skip, delta) : [] } }];
  }
  const id = newId();
  if (scope === 'one') {
    return [
      { id: base.id, after: { ...base, skip: [...base.skip, occDate] } },
      { id, after: { ...next, id, repeat: null, every: 1, weekdays: [], until: null, skip: [], series: base.id } },
    ];
  }
  let until = next.repeat ? next.until : null;
  if (until && until === base.until) until = addDays(until, delta);
  return [
    { id: base.id, after: { ...base, until: addDays(occDate, -1), skip: base.skip.filter((d) => d < occDate) } },
    { id, after: { ...next, id, until, skip: next.repeat ? shiftDays(base.skip.filter((d) => d >= occDate), delta) : [], series: base.id } },
  ];
}

export function planDelete(base, occDate, scope) {
  const gone = [{ id: base.id, after: null }];
  if (!base.repeat || scope === 'all') return gone;
  if (scope === 'following') {
    const first = firstStart(base);
    return !first || occDate <= first ? gone : [{ id: base.id, after: { ...base, until: addDays(occDate, -1) } }];
  }
  const after = { ...base, skip: [...base.skip, occDate] };
  return firstStart(after) ? [{ id: base.id, after }] : gone;
}

/** The values for moving or resizing one occurrence to new times; weekly weekdays move with it. */
export function movedValues(base, to) {
  const delta = diffDays(to.date, to.from);
  const values = { ...pickFields(base), date: to.date, endDate: to.endDate, start: to.start, end: to.end, allDay: to.allDay };
  if (delta && values.weekdays.length) values.weekdays = values.weekdays.map((d) => (((d + delta) % 7) + 7) % 7).sort();
  return values;
}

// ---------------------------------------------------------------- birthdays and tasks

export function birthdaysIn(contacts, from, to) {
  const out = [];
  for (const c of contacts || []) {
    const m = /^(\d{4}|-)-(\d{2})-(\d{2})$/.exec(c?.birthday || '');
    if (!m) continue;
    const born = m[1] === '-' ? null : Number(m[1]);
    const month = Number(m[2]);
    const day = Number(m[3]);
    if (month < 1 || month > 12 || day < 1 || day > 31) continue;
    for (let year = Number(from.slice(0, 4)); year <= Number(to.slice(0, 4)); year++) {
      if (born && year < born) continue;
      const date = addMonths(`${year}-${String(month).padStart(2, '0')}-01`, 0, day); // 29 Feb → 28 Feb
      if (date < from || date > to) continue;
      out.push({ kind: 'birthday', key: `birthday:${c.id}@${date}`, id: c.id, date, endDate: date, last: date, allDay: true, title: text(c.name) || 'Someone', age: born ? year - born : null });
    }
  }
  return out;
}

export function tasksIn(tasks, from, to) {
  return (tasks || []).filter((t) => t && isDate(t.due) && t.due >= from && t.due <= to).map((t) => ({
    kind: 'task', key: `task:${t.id}`, id: t.id, date: t.due, endDate: t.due, last: t.due, allDay: true,
    time: isTime(t.time) ? t.time : '', title: text(t.title) || 'Untitled task', done: !!t.done, doc: t,
  }));
}

/** All-day things first (events, birthdays, tasks), then timed events by start. */
export function compareItems(a, b) {
  const rank = (x) => (x.kind === 'event' ? (x.allDay || (x.last || x.endDate) !== x.date ? 0 : 3) : x.kind === 'birthday' ? 1 : 2);
  return rank(a) - rank(b) || (a.start || a.time || '').localeCompare(b.start || b.time || '') || (a.done ? 1 : 0) - (b.done ? 1 : 0) || a.title.localeCompare(b.title);
}

/** Everything to show between two dates, for the views. */
export function itemsIn({ events, tasks, contacts }, from, to) {
  const out = [];
  for (const ev of events || []) out.push(...occurrencesIn(ev, from, to));
  if (tasks) out.push(...tasksIn(tasks, from, to));
  if (contacts) out.push(...birthdaysIn(contacts, from, to));
  return out;
}

export const onDay = (items, date) => items.filter((i) => i.date <= date && (i.last || i.endDate) >= date).sort(compareItems);

// ---------------------------------------------------------------- search

/** Events whose title, location or notes hold every word. Upcoming first (soonest), then past (latest). */
export function searchEvents(events, query, today) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const found = [];
  for (const ev of events) {
    const hay = `${ev.title}\n${ev.location}\n${ev.notes}`.toLowerCase();
    if (!words.every((w) => hay.includes(w))) continue;
    const next = firstStart(ev, addDays(today, -diffDays(ev.endDate, ev.date)));
    let date = next;
    if (!date) {
      // The series is over: show its last date.
      date = ev.date;
      for (const d of starts(ev)) date = d;
    }
    found.push({ ...occurrence(ev, date), past: !next });
  }
  return found.sort((a, b) => a.past - b.past || (a.past ? b.date.localeCompare(a.date) : a.date.localeCompare(b.date)) || a.start.localeCompare(b.start));
}

// ---------------------------------------------------------------- reminders

export const reminderAt = (occ) => at(occ.date, occ.allDay ? ALL_DAY_HOUR : occ.start) - occ.ev.remind * 60_000;

function reminderBody(occ, fireAt, clock24) {
  const gap = diffDays(occ.date, toISO(fireAt));
  const day = gap === 0 ? 'Today' : gap === 1 ? 'Tomorrow' : new Date(at(occ.date)).toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' });
  const when = occ.allDay ? `${day}, all day` : `${day} at ${formatTime(occ.start, clock24)}`;
  return occ.location ? `${when} · ${occ.location}` : when;
}

/** The server can repeat these by itself, so they keep ringing while the calendar is closed. */
function serverCanRepeat(ev, fireAt) {
  if (!ev.repeat || ev.every !== 1 || ev.until || ev.skip.length || ev.weekdays.length > 1) return false;
  if (ev.repeat === 'daily' || ev.repeat === 'weekly') return true;
  return Number(ev.date.slice(8)) <= 28 && new Date(fireAt).getDate() <= 28;
}

/**
 * The reminders the server should hold now, keyed by id: the next occurrence of each event
 * (a few ahead for repeats the server cannot repeat on its own).
 */
export function plannedReminders(events, now, clock24 = true) {
  const out = new Map();
  for (const ev of events) {
    if (ev.remind === null) continue;
    const upcoming = [];
    for (const d of starts(ev, toISO(now))) {
      const occ = occurrence(ev, d);
      if (reminderAt(occ) > now) upcoming.push(occ);
      if (upcoming.length >= (ev.repeat ? 8 : 1)) break;
    }
    if (!upcoming.length) continue;
    const add = (id, occ, repeat) => {
      const fireAt = reminderAt(occ);
      out.set(id, {
        at: fireAt, repeat, title: (ev.title.trim() || 'Event').slice(0, 140), body: reminderBody(occ, fireAt, clock24).slice(0, 600),
        args: repeat ? { id: ev.id } : { id: ev.id, date: occ.date },
      });
    };
    if (serverCanRepeat(ev, reminderAt(upcoming[0]))) add(`cal-${ev.id}`, upcoming[0], ev.repeat);
    else if (!ev.repeat) add(`cal-${ev.id}`, upcoming[0], null);
    else for (const occ of upcoming) add(`cal-${ev.id}.${occ.date}`, occ, null);
  }
  return out;
}
