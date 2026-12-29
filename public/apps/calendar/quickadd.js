// Quick add: "Lunch with Sam fri 13:00 @ Cafe Roma", "Gym every mon and wed 7-8am", "Trip 5-8 jan".
// Each rule takes the words it understood out of the sentence; what is left is the title. Pure.
import { addDays, addMonths, defaultTimes, isDate, minutesOf, pad, parseTime, startOfWeek, timeOf, toISO, weekdayOf } from './dates.js';

const DAYS = { sunday: 0, monday: 1, tuesday: 2, wednesday: 3, thursday: 4, friday: 5, saturday: 6, sun: 0, mon: 1, tue: 2, tues: 2, wed: 3, weds: 3, thu: 4, thur: 4, thurs: 4, fri: 5, sat: 6 };
const WD = '(?:sunday|monday|tuesday|wednesday|thursday|friday|saturday|sun|mon|tues|tue|weds|wed|thurs|thur|thu|fri|sat)';
const MONTH = '(?:january|february|march|april|may|june|july|august|september|october|november|december|sept|jan|feb|mar|apr|jun|jul|aug|sep|oct|nov|dec)';
const WORDS = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, other: 2 };
const NUM = `(?:\\d+(?:\\.\\d+)?|half an?|${Object.keys(WORDS).join('|')})`;
const TIME = '(\\d{1,2})(?:[:.h](\\d{2}))?\\s*(am|pm|a\\.m\\.|p\\.m\\.)?';
const PARTS = { morning: '09:00', afternoon: '14:00', evening: '18:00', night: '20:00' };

const monthOf = (name) => 'janfebmaraprmayjunjulaugsepoctnovdec'.indexOf(name.slice(0, 3).toLowerCase()) / 3;
const dayOf = (name) => DAYS[name.toLowerCase()];
const numberOf = (s) => (/^half/i.test(s) ? 0.5 : WORDS[s.toLowerCase()] ?? Number(s));
const taken = '\u0000';

/** A date from parts; without a year, the next time that day comes round (today counts). */
function calendarDate(today, year, month0, day) {
  const build = (y) => `${y}-${pad(month0 + 1)}-${pad(day)}`;
  if (year) {
    const y = Number(year) < 100 ? 2000 + Number(year) : Number(year);
    return isDate(build(y)) ? build(y) : null;
  }
  const thisYear = Number(today.slice(0, 4));
  for (let y = thisYear; y <= thisYear + 8; y++) if (isDate(build(y)) && build(y) >= today) return build(y);
  return null;
}

const comingWeekday = (from, dow) => addDays(from, (dow - weekdayOf(from) + 7) % 7);

/** Hours for a time written in words or digits; `hint` is am/pm borrowed from the other end of a range. */
function clock(h, m, half, hint) {
  let hour = Number(h);
  const min = Number(m || 0);
  if (min > 59) return null;
  const suffix = (half || '').toLowerCase()[0] || hint;
  if (suffix) {
    if (hour < 1 || hour > 12) return half ? null : parseTime(`${h}:${m || '00'}`);
    hour = (hour % 12) + (suffix === 'p' ? 12 : 0);
  }
  return hour <= 23 ? `${pad(hour)}:${pad(min)}` : null;
}
/** "at 3" means the afternoon and "at 9" the morning, unless the words say it is an evening thing. */
const guessBare = (h, m, sentence = '') => {
  const evening = /\b(dinner|supper|drinks|party|evening|night|pub|bar)\b/i.test(sentence) && Number(h) >= 5 && Number(h) <= 11;
  return clock((h >= 1 && h <= 6) || evening ? Number(h) + 12 : h, m);
};

export function parseQuick(input, { now = Date.now(), date = toISO(now), monthFirst = false } = {}) {
  const today = toISO(now);
  let s = ` ${String(input || '').replace(/\s+/g, ' ').trim()} `;
  const r = { title: '', date: null, endDate: null, start: null, end: null, allDay: false, repeat: null, every: 1, weekdays: [], until: null, remind: undefined, location: '' };

  /** Applies a rule once: on a match where fn returns true, the words leave the sentence. */
  const rule = (pattern, fn) => {
    const rx = new RegExp(`(?<![\\w'’@/.:-])(?:${pattern})(?![\\w'’/:-]|\\.\\d)`, 'gi');
    for (let m; (m = rx.exec(s));) {
      if (m[0].includes(taken)) continue;
      if (fn(m, m.index) !== false) {
        s = s.slice(0, m.index) + taken.repeat(m[0].length) + s.slice(m.index + m[0].length);
        return true;
      }
      rx.lastIndex = m.index + 1;
    }
    return false;
  };
  const after = (index, length) => s.slice(index + length);
  const before = (index) => s.slice(0, index);

  // ------------------------------------------------------------ reminder and all day
  rule('(?:no reminder|no alarm)', () => { r.remind = null; return true; });
  rule(`(?:remind(?: me)?|reminder|alarm)\\s+(${NUM})\\s*(minutes?|mins?|m|hours?|hrs?|h|days?|d|weeks?|w)(?:\\s+(?:before|earlier|early))?`, (m) => {
    const unit = m[2][0].toLowerCase();
    r.remind = Math.round(numberOf(m[1]) * { m: 1, h: 60, d: 1440, w: 10080 }[unit]);
    return true;
  });
  rule('all[- ]?day', () => { r.allDay = true; return true; });

  // ------------------------------------------------------------ repeats
  const setRepeat = (repeat, every = 1) => { r.repeat = repeat; r.every = every; return true; };
  rule('(?:every|each)\\s+(?:weekday|week day)s?|on weekdays|weekdays', () => { setRepeat('weekly'); r.weekdays = [1, 2, 3, 4, 5]; return true; });
  rule(`(?:every|each)\\s+(other\\s+)?(${WD}(?:\\s*(?:,|and|&|\\+)\\s*${WD})*)s?`, (m) => {
    setRepeat('weekly', m[1] ? 2 : 1);
    r.weekdays = [...new Set(m[2].toLowerCase().split(/\s*(?:,|and|&|\+)\s*/).map((d) => dayOf(d.trim())))].filter((d) => d !== undefined).sort();
    return true;
  });
  rule(`(?:every|each)\\s+(?:(${NUM}|\\d+(?:st|nd|rd|th))\\s+)?(day|week|month|year)s?`, (m) => {
    const every = m[1] ? Math.round(numberOf(m[1].replace(/(st|nd|rd|th)$/i, ''))) : 1;
    return setRepeat({ day: 'daily', week: 'weekly', month: 'monthly', year: 'yearly' }[m[2].toLowerCase()], Math.max(1, every || 1));
  });
  if (!r.repeat) {
    rule('daily|weekly|fortnightly|biweekly|monthly|yearly|annually', (m) => {
      const word = m[0].toLowerCase();
      if (word === 'fortnightly' || word === 'biweekly') return setRepeat('weekly', 2);
      return setRepeat(word === 'annually' ? 'yearly' : word);
    });
  }

  // ------------------------------------------------------------ date ranges
  const range = (from, to) => {
    if (!from || !to || to < from) return false;
    r.date = from;
    r.endDate = to;
    return true;
  };
  rule(`(?:from\\s+)?(\\d{1,2})(?:st|nd|rd|th)?\\s*(?:-|–|—|to|until|till)\\s*(\\d{1,2})(?:st|nd|rd|th)?\\s+(${MONTH})\\.?(?:\\s+(\\d{4}))?`, (m) => {
    const from = calendarDate(today, m[4], monthOf(m[3]), Number(m[1]));
    return range(from, from && calendarDate(from, m[4], monthOf(m[3]), Number(m[2])));
  });
  rule(`(?:from\\s+)?(${MONTH})\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?\\s*(?:-|–|—|to|until|till)\\s*(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s+(\\d{4}))?`, (m) => {
    const from = calendarDate(today, m[4], monthOf(m[1]), Number(m[2]));
    return range(from, from && calendarDate(from, m[4], monthOf(m[1]), Number(m[3])));
  });
  rule(`(?:from\\s+)?(\\d{1,2})(?:st|nd|rd|th)?\\s+(${MONTH})\\.?\\s*(?:-|–|—|to|until|till)\\s*(\\d{1,2})(?:st|nd|rd|th)?\\s+(${MONTH})\\.?`, (m) => {
    const from = calendarDate(today, null, monthOf(m[2]), Number(m[1]));
    return range(from, from && calendarDate(from, null, monthOf(m[4]), Number(m[3])));
  });
  rule(`(?:from\\s+)?(${WD})\\s*(?:-|–|—|to|until|till|through)\\s*(${WD})`, (m) => {
    const from = comingWeekday(today, dayOf(m[1]));
    return range(from, comingWeekday(from, dayOf(m[2])));
  });

  // ------------------------------------------------------------ the end of a repeat
  if (r.repeat) {
    rule(`(?:until|till|ending)\\s+(\\d{4}-\\d{2}-\\d{2})`, (m) => (isDate(m[1]) ? ((r.until = m[1]), true) : false));
    rule(`(?:until|till|ending)\\s+(?:(\\d{1,2})(?:st|nd|rd|th)?\\s+(${MONTH})|(${MONTH})\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?)(?:,?\\s+(\\d{4}))?`, (m) => {
      r.until = calendarDate(today, m[5], monthOf(m[2] || m[3]), Number(m[1] || m[4]));
      return !!r.until;
    });
  }

  // ------------------------------------------------------------ times
  const lasting = {};
  rule(`for\\s+(${NUM})\\s*(minutes?|mins?|m|hours?|hrs?|h|days?|weeks?)`, (m) => {
    const n = numberOf(m[1]);
    const unit = m[2][0].toLowerCase();
    if (unit === 'd') lasting.days = Math.max(1, Math.round(n));
    else if (unit === 'w') lasting.days = Math.max(1, Math.round(n * 7));
    else lasting.minutes = Math.max(5, Math.round(n * (unit === 'h' ? 60 : 1)));
    return true;
  });
  rule(`(from\\s+|at\\s+|@\\s*)?${TIME}\\s*(?:-|–|—|to|until|till)\\s*${TIME}`, (m) => {
    const [, lead, h1, m1, a1, h2, m2, a2] = m;
    if (!lead && !m1 && !m2 && !a1 && !a2) return false;
    const h2half = a2?.[0].toLowerCase();
    let start = clock(h1, m1, a1, !a1 && h2half && Number(h1) <= 12 ? h2half : undefined);
    let end = clock(h2, m2, a2, !a2 && a1 && Number(h2) <= 12 ? a1[0].toLowerCase() : undefined);
    if (!a1 && !a2 && !m1 && !m2 && Number(h1) >= 1 && Number(h1) <= 6) { start = guessBare(h1, m1); end = guessBare(h2, m2); }
    if (start && end && !a1 && h2half && start > end) start = clock(h1, m1, undefined, h2half === 'p' ? 'a' : 'p'); // 11-1pm
    if (start && end && !a2 && end <= start && Number(h2) <= 12) end = clock(h2, m2, undefined, 'p'); // 9-5
    if (!start || !end) return false;
    r.start = start;
    r.end = end;
    return true;
  });
  if (!r.start) {
    const single = (value) => { if (!value) return false; r.start = value; return true; };
    const named = () => rule('(?:at\\s+)?(noon|midday|midnight)', (m) => single(parseTime(m[1])));
    named()
      || rule(`(?:at\\s+|@\\s*)${TIME}`, (m) => single(m[3] ? clock(m[1], m[2], m[3]) : m[2] ? clock(m[1], m[2]) : guessBare(m[1], undefined, input)))
      || rule('(\\d{1,2})[:h](\\d{2})\\s*(am|pm|a\\.m\\.|p\\.m\\.)?', (m) => single(clock(m[1], m[2], m[3])))
      || rule('(\\d{1,2})(?:\\.(\\d{2}))?\\s*(am|pm|a\\.m\\.|p\\.m\\.)', (m) => single(clock(m[1], m[2], m[3])))
      || rule('(\\d{1,2})h', (m) => single(clock(m[1])));
  }

  // ------------------------------------------------------------ dates
  const setDate = (value) => { if (!value) return false; r.date = value; return true; };
  let weekdayName = false; // "fri": rolls to next week if that time has passed today
  if (!r.date) {
    rule('(\\d{4})-(\\d{1,2})-(\\d{1,2})', (m) => setDate(calendarDate(today, m[1], Number(m[2]) - 1, Number(m[3]))))
      || rule(`(?:on\\s+)?(?:the\\s+)?(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?(${MONTH})\\.?(?:,?\\s+(\\d{4}))?`, (m) => setDate(calendarDate(today, m[3], monthOf(m[2]), Number(m[1]))))
      || rule(`(?:on\\s+)?(${MONTH})\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s+(\\d{4}))?`, (m) => setDate(calendarDate(today, m[3], monthOf(m[1]), Number(m[2]))))
      || rule('(?:on\\s+)?(\\d{1,2})/(\\d{1,2})(?:/(\\d{4}|\\d{2}))?', (m) => {
        let day = Number(m[1]);
        let month = Number(m[2]);
        if ((monthFirst && day <= 12) || month > 12) [day, month] = [month, day];
        return month >= 1 && month <= 12 && day >= 1 ? setDate(calendarDate(today, m[3], month - 1, day)) : false;
      })
      || rule('(?:the\\s+)?day after tomorrow', () => setDate(addDays(today, 2)))
      || rule('(today|tonight|tomorrow|tmrw|tmr|yesterday)(?:\\s+(morning|afternoon|evening|night))?', (m) => {
        const word = m[1].toLowerCase();
        const part = m[2]?.toLowerCase() || (word === 'tonight' ? 'night' : null);
        if (part && !r.start && !r.allDay) r.start = PARTS[part];
        else if (part && r.start && part !== 'morning' && Number(r.start.slice(0, 2)) < 12) r.start = timeOf(minutesOf(r.start) + 720);
        return setDate(addDays(today, { today: 0, tonight: 0, yesterday: -1 }[word] ?? 1));
      })
      || rule('this\\s+(morning|afternoon|evening)', (m) => {
        if (!r.start && !r.allDay) r.start = PARTS[m[1].toLowerCase()];
        return setDate(today);
      })
      || rule(`in\\s+(${NUM})\\s+(minutes?|mins?|hours?|hrs?)`, (m) => {
        const minutes = Math.round(numberOf(m[1]) * (m[2].startsWith('h') || m[2].startsWith('H') ? 60 : 1));
        const later = new Date(now + minutes * 60_000);
        r.start = `${pad(later.getHours())}:${pad(later.getMinutes())}`;
        return setDate(toISO(later));
      })
      || rule(`in\\s+(${NUM})\\s+(day|week|month|year)s?(?:\\s+time)?`, (m) => {
        const n = Math.round(numberOf(m[1]));
        const unit = m[2].toLowerCase();
        return setDate(unit === 'day' ? addDays(today, n) : unit === 'week' ? addDays(today, 7 * n) : addMonths(today, unit === 'month' ? n : 12 * n));
      })
      || rule('next\\s+(week|month|year)', (m) => {
        const unit = m[1].toLowerCase();
        return setDate(unit === 'week' ? addDays(startOfWeek(today, 1), 7) : addMonths(today, unit === 'month' ? 1 : 12));
      })
      || rule('(?:(this|next)\\s+)?weekend', (m) => {
        const sat = comingWeekday(today, 6);
        return setDate(m[1]?.toLowerCase() === 'next' ? addDays(sat, 7) : sat);
      })
      || rule(`(?:(on|next|this)\\s+)?(${WD})\\.?(?:\\s+(morning|afternoon|evening|night))?`, (m, index) => {
        const word = m[2].toLowerCase();
        // "sun", "sat" and "wed" are also ordinary words: take them only where a day is clearly meant.
        if (['sun', 'sat', 'wed'].includes(word) && !m[1] && !m[3]) {
          const rest = after(index, m[0].length).replaceAll(taken, ' ').trim();
          const followsTime = before(index).endsWith(taken + ' ') || after(index, m[0].length).startsWith(' ' + taken);
          if (rest && !followsTime && !/^(at\b|@|\d)/i.test(rest)) return false;
        }
        const next = m[1]?.toLowerCase() === 'next';
        const day = next ? addDays(startOfWeek(today, 1), 7 + ((dayOf(word) + 6) % 7)) : comingWeekday(today, dayOf(word));
        if (m[3] && !r.start) r.start = PARTS[m[3].toLowerCase()];
        weekdayName = !next;
        return setDate(day);
      })
      || rule('(?:on\\s+)?the\\s+(\\d{1,2})(?:st|nd|rd|th)', (m) => {
        const day = Number(m[1]);
        for (let i = 0; i < 14; i++) {
          const d = addMonths(`${today.slice(0, 8)}01`, i, day);
          if (d >= today && Number(d.slice(8)) === day) return setDate(d);
        }
        return false;
      });
  }

  // ------------------------------------------------------------ place: whatever follows "@"
  const where = /(?<=[\s\u0000])@\s*([^\u0000]+)/.exec(s); // a removed time may have taken the space
  if (where && where[1].trim()) {
    r.location = where[1].trim().replace(/[\s,;.]+$/, '');
    s = s.slice(0, where.index) + taken.repeat(where[0].length) + s.slice(where.index + where[0].length);
  }

  r.title = s.split(/\u0000+/)
    .map((part) => part.trim().replace(/^(?:[,;:–—-]\s*)+|(?:\s*[,;:–—-])+$/g, '').trim())
    .filter(Boolean).join(' ').replace(/\s+/g, ' ')
    .replace(/^(?:(?:on|at|from|and|-)\s+)+|(?:\s+(?:on|at|from|and|-|@))+$/gi, '').trim();

  // ------------------------------------------------------------ filling in what was not said
  const nowMinutes = new Date(now).getHours() * 60 + new Date(now).getMinutes();
  const passed = (t) => minutesOf(t) <= nowMinutes;
  if (r.weekdays.length && !r.date) {
    let d = today;
    for (let i = 0; i < 8; i++, d = addDays(d, 1)) {
      if (r.weekdays.includes(weekdayOf(d)) && !(d === today && r.start && passed(r.start))) break;
    }
    r.date = d;
  } else if (weekdayName && r.date === today && r.start && passed(r.start)) r.date = addDays(today, 7);

  if (r.date === null && r.start) r.date = passed(r.start) && date <= today ? addDays(today, 1) : date;
  let times = null;
  if (r.date === null) {
    r.date = date;
    if (!r.allDay && !lasting.days && !r.repeat) times = defaultTimes(date, now); // "every 3 days" means whole days
  }
  if (times) {
    r.start = times.start;
    r.end = times.end;
    r.endDate = times.endDate;
  }
  if (!r.start) r.allDay = true;
  if (r.allDay) {
    r.start = r.end = '';
    r.endDate ||= lasting.days ? addDays(r.date, lasting.days - 1) : r.date;
  } else {
    if (lasting.days) r.endDate = addDays(r.date, lasting.days - 1);
    if (!r.end || lasting.minutes) {
      const total = minutesOf(r.start) + (lasting.minutes || 60);
      r.end = timeOf(total % 1440);
      r.endDate = addDays(r.date, Math.floor(total / 1440));
    }
    r.endDate ||= r.date;
    if (r.endDate === r.date && r.end <= r.start) r.endDate = addDays(r.date, 1);
  }
  if (r.until && r.until < r.date) r.until = null;
  return r;
}
