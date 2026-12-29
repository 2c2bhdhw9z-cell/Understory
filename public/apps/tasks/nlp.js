// Natural-language quick add: "Pay rent tomorrow 9:00 !high #home @Bills every week".
import { addDays, addMonths, iso, hhmm, pad, parseISO, nextMonday, isDate } from './model.js';

const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const SHORT_DAYS = { mon: 1, tue: 2, tues: 2, wed: 3, thu: 4, thur: 4, thurs: 4, fri: 5, sat: 6, sun: 0 };
const WORDS = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12 };
const IMPLIED = { morning: '09:00', afternoon: '15:00', evening: '18:00', night: '20:00', tonight: '20:00' };

const DAY = `(?:${WEEKDAYS.join('|')})`;
const ANY_DAY = `(?:${WEEKDAYS.join('|')}|thurs|thur|tues|mon|tue|wed|thu|fri)`;
const MONTH = '(?:january|february|march|april|may|june|july|august|september|october|november|december|sept|jan|feb|mar|apr|jun|jul|aug|sep|oct|nov|dec)';
const NUM = `(?:\\d{1,3}|${Object.keys(WORDS).join('|')})`;
const LEAD = '(?:(?:on|by|due)\\s+)?';
const START = '(?<![^\\s(])';
const END = "(?![^\\s,.;:!?)])";

const rx = (body) => new RegExp(START + body + END, 'giu');
const monthOf = (name) => 'janfebmaraprmayjunjulaugsepoctnovdec'.indexOf(name.slice(0, 3).toLowerCase()) / 3;
const dayOf = (name) => { const n = name.toLowerCase(); return WEEKDAYS.includes(n) ? WEEKDAYS.indexOf(n) : SHORT_DAYS[n]; };
const numberOf = (s) => WORDS[s.toLowerCase()] ?? Number(s);
const clock = (h, m) => (h <= 23 && m <= 59 ? `${pad(h)}:${pad(m)}` : null);

/** The coming `dow` (today counts); "next friday" means the Friday of next week. */
function weekday(today, dow, next) {
  if (next) return addDays(nextMonday(today), (dow + 6) % 7);
  return addDays(today, (dow - parseISO(today).getDay() + 7) % 7);
}

/** A calendar date; without a year it is the next time that day comes round. */
function calendarDate(today, year, month, day) {
  const build = (y) => `${y}-${pad(month + 1)}-${pad(day)}`;
  if (year !== undefined) { const y = year < 100 ? 2000 + year : year; return isDate(build(y)) ? build(y) : null; }
  const thisYear = Number(today.slice(0, 4));
  for (let y = thisYear; y <= thisYear + 8; y++) if (isDate(build(y)) && build(y) >= today) return build(y);
  return null;
}

/** Next day-of-month `day` (today counts). */
function onDayOfMonth(today, day) {
  if (day < 1 || day > 31) return null;
  const first = today.slice(0, 8) + '01';
  for (let i = 0; i < 14; i++) {
    const d = addMonths(first, i, day);
    if (d >= today && Number(d.slice(8)) === day) return d;
  }
  return null;
}

// Each rule: [pattern, (match, context) => value or null to leave the text alone, trailingOnly]
const DATE_RULES = [
  [`${LEAD}(\\d{4})-(\\d{1,2})-(\\d{1,2})`, (m, c) => calendarDate(c.today, +m[1], +m[2] - 1, +m[3])],
  [`${LEAD}(?:the\\s+)?(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?(${MONTH})\\.?(?:,?\\s+(\\d{4}))?`, (m, c) => calendarDate(c.today, m[3] && +m[3], monthOf(m[2]), +m[1])],
  [`${LEAD}(${MONTH})\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s+(\\d{4}))?`, (m, c) => calendarDate(c.today, m[3] && +m[3], monthOf(m[1]), +m[2])],
  [`(?:on|by|due)\\s+(\\d{1,2})[/.](\\d{1,2})(?:[/.](\\d{4}|\\d{2}))?`, (m, c) => numericDate(m, c)],
  [`in\\s+(${NUM})\\s+(day|week|month|year)s?(?:\\s+time)?`, (m, c) => {
    const n = numberOf(m[1]);
    const unit = m[2].toLowerCase();
    return unit === 'day' ? addDays(c.today, n) : unit === 'week' ? addDays(c.today, 7 * n) : addMonths(c.today, unit === 'month' ? n : 12 * n);
  }],
  [`in\\s+(${NUM}|half an)\\s+(minutes?|mins?|hours?|hrs?)`, (m, c) => {
    const n = m[1].toLowerCase() === 'half an' ? 0.5 : numberOf(m[1]);
    const at = c.now + n * (/^h/i.test(m[2]) ? 3_600_000 : 60_000);
    return { due: iso(at), time: hhmm(at + 59_999) };
  }],
  [`${LEAD}(today|tonight|tomorrow|tmrw|tmr|yesterday)(?:\\s+(morning|afternoon|evening|night))?`, (m, c) => {
    const word = m[1].toLowerCase();
    const part = (m[2] || (word === 'tonight' ? 'tonight' : '')).toLowerCase();
    const days = word === 'today' || word === 'tonight' ? 0 : word === 'yesterday' ? -1 : 1;
    return { due: addDays(c.today, days), implied: IMPLIED[part] };
  }],
  [`this\\s+(morning|afternoon|evening)`, (m, c) => ({ due: c.today, implied: IMPLIED[m[1].toLowerCase()] })],
  [`${LEAD}(next\\s+|this\\s+)?(${ANY_DAY})(?:\\s+(morning|afternoon|evening|night))?`, (m, c) => (
    { due: weekday(c.today, dayOf(m[2]), /^next/i.test(m[1] || '')), implied: m[3] && IMPLIED[m[3].toLowerCase()] })],
  // "sat" and "sun" are ordinary words, so they need "on", "next" or "this" in front.
  [`(on\\s+|next\\s+|this\\s+)(sat|sun)`, (m, c) => weekday(c.today, dayOf(m[2]), /^next/i.test(m[1]))],
  [`${LEAD}next\\s+(week|month|year)`, (m, c) => {
    const unit = m[1].toLowerCase();
    if (unit === 'week') return nextMonday(c.today);
    if (unit === 'month') return addMonths(c.today.slice(0, 8) + '01', 1);
    return `${Number(c.today.slice(0, 4)) + 1}-01-01`;
  }],
  [`${LEAD}(this\\s+|next\\s+)?weekend`, (m, c) => {
    const dow = parseISO(c.today).getDay();
    if (/^next/i.test(m[1] || '')) return weekday(c.today, 6, true);
    return dow === 0 || dow === 6 ? c.today : weekday(c.today, 6);
  }],
  [`${LEAD}end\\s+of\\s+(?:the\\s+|this\\s+)?(week|month|year)`, (m, c) => {
    const unit = m[1].toLowerCase();
    if (unit === 'week') return weekday(c.today, 5);
    if (unit === 'month') return addDays(addMonths(c.today.slice(0, 8) + '01', 1), -1);
    return `${c.today.slice(0, 4)}-12-31`;
  }],
  [`on\\s+the\\s+(\\d{1,2})(?:st|nd|rd|th)`, (m, c) => onDayOfMonth(c.today, +m[1])],
  [`(\\d{1,2})/(\\d{1,2})(?:/(\\d{4}|\\d{2}))?`, (m, c) => numericDate(m, c), true],
];

function numericDate(m, c) {
  const a = +m[1];
  const b = +m[2];
  const dayFirst = a > 12 ? true : b > 12 ? false : c.dayFirst;
  const [day, month] = dayFirst ? [a, b] : [b, a];
  return month >= 1 && month <= 12 ? calendarDate(c.today, m[3] === undefined ? undefined : +m[3], month - 1, day) : null;
}

const TIME_RULES = [
  [`(?:at\\s+)?(\\d{1,2}):(\\d{2})(?:\\s?(am|pm)\\b)?`, (m) => twelve(+m[1], +m[2], m[3])],
  [`(?:at\\s+)?(\\d{1,2})(?:\\.(\\d{2}))?\\s?(am|pm)`, (m) => twelve(+m[1], +(m[2] || 0), m[3])],
  [`(?:at\\s+)?(noon|midday|midnight)`, (m) => (m[1].toLowerCase() === 'midnight' ? '00:00' : '12:00')],
  // A bare "at 5" counts only at the end, so "look at 5 options" stays text. Small hours mean afternoon.
  [`at\\s+(\\d{1,2})`, (m) => { const h = +m[1]; return { hour: h, time: clock(h >= 1 && h <= 7 ? h + 12 : h, 0) }; }, true],
];

function twelve(h, m, half) {
  if (!half) return clock(h, m);
  if (h < 1 || h > 12) return null;
  return clock((h % 12) + (half.toLowerCase() === 'pm' ? 12 : 0), m);
}

const REPEAT_RULES = [
  [`every\\s+(?:week|work)\\s?days?|every\\s+weekday|on\\s+weekdays`, () => ({ repeat: 'daily', weekdays: true })],
  [`every\\s+(other\\s+|\\d{1,3}\\s+|two\\s+|three\\s+)?(day|week|month|year)s?(?:\\s+on\\s+the\\s+(\\d{1,2})(?:st|nd|rd|th))?`, (m) => {
    const word = (m[1] || '').trim().toLowerCase();
    const every = word === 'other' ? 2 : word ? numberOf(word) : 1;
    const repeat = { day: 'daily', week: 'weekly', month: 'monthly', year: 'yearly' }[m[2].toLowerCase()];
    return every >= 1 ? { repeat, every, monthDay: m[3] && repeat === 'monthly' ? +m[3] : undefined } : null;
  }],
  [`every\\s+(other\\s+)?(${DAY}|mon|tue|tues|wed|thu|thur|thurs|fri|sat|sun)`, (m) => ({ repeat: 'weekly', every: m[1] ? 2 : 1, weekday: dayOf(m[2]) })],
  [`every\\s+weekend`, () => ({ repeat: 'weekly', weekday: 6 })],
  [`every\\s+(morning|afternoon|evening|night)`, (m) => ({ repeat: 'daily', implied: IMPLIED[m[1].toLowerCase()] })],
  [`every\\s+(\\d{1,2})(?:st|nd|rd|th)`, (m) => (+m[1] >= 1 && +m[1] <= 31 ? { repeat: 'monthly', monthDay: +m[1] } : null)],
  [`(daily|weekly|monthly|yearly|annually)`, (m) => ({ repeat: m[1].toLowerCase() === 'annually' ? 'yearly' : m[1].toLowerCase() }), true],
];

const PRIORITY_RULES = [
  [`!(high|hi|h|medium|med|m|low|lo|l|[123])`, (m) => ({ h: 3, hi: 3, high: 3, 3: 3, m: 2, med: 2, medium: 2, 2: 2, l: 1, lo: 1, low: 1, 1: 1 })[m[1].toLowerCase()]],
  [`(!!!|!!)`, (m) => (m[1].length === 3 ? 3 : 2)],
  [`p([123])`, (m) => 4 - +m[1], true],
];

const TAG_RULES = [[`#([\\p{L}_][\\p{L}\\p{N}_-]*)`, (m) => m[1]]];

/** `lists` are the existing names, so "@Home projects" can find a two-word list and keep its spelling. */
function listRules(lists) {
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const known = [...lists].sort((a, b) => b.length - a.length).map((name) => [`@${esc(name)}`, () => name]);
  const found = (name) => lists.find((l) => l.toLowerCase() === name.toLowerCase()) || name;
  return [...known, [`@"([^"]{1,60})"`, (m) => found(m[1].trim())], [`@([\\p{L}\\p{N}_][\\p{L}\\p{N}_&'-]*)`, (m) => found(m[1])]];
}

/**
 * Returns { title, due, time, priority, tags, list, repeat, every, weekdays, monthDay, chips }.
 * chips: [{ kind, value, raw: [matched text] }]. Text listed in `ignore` is left in the title.
 */
export function parseQuickAdd(text, { now = Date.now(), lists = [], ignore = [], dayFirst = false } = {}) {
  const context = { now, today: iso(now), dayFirst };
  const skip = new Set(ignore.map((s) => s.toLowerCase()));
  const taken = [];
  const free = (a, b) => taken.every((t) => b <= t.start || a >= t.end);
  /** Only punctuation, spaces and other recognised pieces follow. */
  const trailing = (end) => {
    let rest = text.slice(end);
    for (const t of [...taken].sort((a, b) => b.start - a.start)) if (t.start >= end) rest = rest.slice(0, t.start - end) + rest.slice(t.end - end);
    return !/[\p{L}\p{N}]/u.test(rest);
  };

  const candidates = (rules, onlyTrailing) => {
    const out = [];
    for (const [pattern, read, needsTrailing] of rules) {
      if (!!needsTrailing !== onlyTrailing) continue;
      for (const m of text.matchAll(rx(`(?:${pattern})`))) {
        const start = m.index;
        const end = start + m[0].length;
        if (skip.has(m[0].toLowerCase()) || !free(start, end) || out.some((o) => start < o.end && end > o.start)) continue;
        // Capture groups are numbered from the rule's own pattern.
        const value = read(m, context);
        if (value !== null && value !== undefined) out.push({ start, end, raw: m[0], value });
      }
    }
    return out.sort((a, b) => a.start - b.start);
  };

  const picked = { due: [], time: [], repeat: [], priority: [], tag: [], list: [] };
  const RULES = { repeat: REPEAT_RULES, due: DATE_RULES, time: TIME_RULES, priority: PRIORITY_RULES, tag: TAG_RULES, list: listRules(lists) };
  const take = (kind, match) => { picked[kind].push(match); taken.push(match); };

  // Pieces that are unmistakable first. When something is said twice, the last one counts.
  for (const kind of ['list', 'tag', 'priority', 'repeat', 'due', 'time']) {
    const found = candidates(RULES[kind], false);
    for (const match of kind === 'tag' ? found : found.slice(-1)) take(kind, match);
  }
  // Then words that are only meant as commands when nothing but commands follows them.
  // A bare "at 8" also counts right next to a date: "tonight at 8".
  const besideDate = (c) => picked.due.some((d) => (d.end <= c.start ? !text.slice(d.end, c.start).trim() : d.start >= c.end && !text.slice(c.end, d.start).trim()));
  for (let again = true; again;) {
    again = false;
    for (const kind of ['priority', 'repeat', 'time', 'due']) {
      if (picked[kind].length) continue;
      const match = candidates(RULES[kind], true).filter((c) => trailing(c.end) || (kind === 'time' && besideDate(c))).at(-1);
      if (match) { take(kind, match); again = true; }
    }
  }

  const last = (kind) => picked[kind].at(-1);
  const date = last('due')?.value;
  const clockValue = last('time')?.value;
  const rep = last('repeat')?.value || {};
  let due = typeof date === 'string' ? date : date?.due || '';
  const implied = date?.implied || rep.implied;
  let time = typeof clockValue === 'string' ? clockValue : clockValue?.time || date?.time || implied || '';
  // "tonight at 8" means 20:00.
  if (clockValue?.hour >= 8 && clockValue.hour <= 11 && implied > '12') time = `${pad(clockValue.hour + 12)}:00`;
  const nowTime = hhmm(now);
  const passed = (t) => !!t && t <= nowTime;

  if (!due && rep.repeat) {
    if (rep.weekday !== undefined) {
      due = weekday(context.today, rep.weekday, false);
      if (due === context.today && passed(time)) due = addDays(due, 7);
    } else if (rep.monthDay) {
      due = onDayOfMonth(context.today, rep.monthDay) || context.today;
    } else {
      due = passed(time) ? addDays(context.today, 1) : context.today;
      if (rep.weekdays) while ([0, 6].includes(parseISO(due).getDay())) due = addDays(due, 1);
    }
  }
  if (!due && time) due = passed(time) ? addDays(context.today, 1) : context.today;

  const removed = [...taken].sort((a, b) => b.start - a.start);
  let title = text;
  for (const t of removed) title = title.slice(0, t.start) + ' ' + title.slice(t.end);
  title = title.replace(/\s+/g, ' ').replace(/\s+([,.;:!?])/g, '$1').replace(/\(\s*\)/g, '').replace(/^[\s,;:-]+|[\s,;:-]+$/g, '').trim();

  const tags = [...new Set(picked.tag.map((t) => t.value))];
  const monthDay = rep.monthDay ?? (rep.repeat === 'monthly' && due ? Number(due.slice(8)) : undefined);
  const chips = [];
  const chip = (kind, value, matches) => matches.length && chips.push({ kind, value, raw: matches.map((m) => m.raw) });
  if (due) chips.push({ kind: 'due', value: due, raw: [last('due')?.raw].filter(Boolean) });
  if (time) chips.push({ kind: 'time', value: time, raw: [last('time')?.raw || (date?.implied || date?.time ? last('due').raw : undefined)].filter(Boolean) });
  chip('priority', last('priority')?.value, picked.priority);
  for (const t of picked.tag) chips.push({ kind: 'tag', value: t.value, raw: [t.raw] });
  chip('list', last('list')?.value, picked.list);
  chip('repeat', { repeat: rep.repeat, every: rep.every || 1, weekdays: !!rep.weekdays }, picked.repeat);

  return {
    title, due, time, chips,
    priority: last('priority')?.value || 0,
    tags,
    list: last('list')?.value || '',
    repeat: rep.repeat || null,
    every: rep.every || 1,
    weekdays: !!rep.weekdays,
    monthDay,
  };
}
