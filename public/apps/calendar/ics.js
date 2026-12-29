// iCalendar (.ics, RFC 5545) out and in. Times are written "floating" (local); zoned and UTC times are converted. Pure.
import { addDays, at, diffDays, isDate, minutesOf, pad, timeOf, toISO, weekdayOf } from './dates.js';
import { ALL_DAY_HOUR, firstStart, normalize, starts } from './model.js';

const BYDAY = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
const basic = (date) => date.replaceAll('-', '');
const basicTime = (date, time) => `${basic(date)}T${time.replace(':', '')}00`;
const stamp = (t) => new Date(t).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, ''); // DTSTAMP really is UTC
const escapeText = (s) => String(s).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
const unescapeText = (s) => String(s).replace(/\\([\\;,nN])/g, (_, c) => (c === 'n' || c === 'N' ? '\n' : c));

/** Lines longer than 75 bytes are folded, never inside a character. */
function fold(line) {
  const encoder = new TextEncoder();
  let out = '';
  let size = 0;
  for (const char of line) {
    const n = encoder.encode(char).length;
    if (size + n > 74) { out += '\r\n '; size = 1; }
    out += char;
    size += n;
  }
  return out;
}

const duration = (minutes) => {
  const abs = Math.abs(minutes);
  const d = Math.floor(abs / 1440);
  const h = Math.floor((abs % 1440) / 60);
  const m = abs % 60;
  return `${minutes < 0 ? '-' : ''}P${d ? `${d}D` : ''}${h || m || !d ? `T${h ? `${h}H` : ''}${m || !h ? `${m}M` : ''}` : ''}`;
};

function rrule(ev) {
  const parts = [`FREQ=${ev.repeat.toUpperCase()}`];
  if (ev.every > 1) parts.push(`INTERVAL=${ev.every}`);
  if (ev.repeat === 'weekly' && ev.weekdays.length) parts.push(`BYDAY=${ev.weekdays.map((d) => BYDAY[d]).join(',')}`);
  const day = Number(ev.date.slice(8));
  // "The 31st" and "29 February" fall on the month's last day when it is shorter.
  if (ev.repeat === 'monthly' && day > 28) parts.push(`BYMONTHDAY=${Array.from({ length: day - 27 }, (_, i) => 28 + i).join(',')}`, 'BYSETPOS=-1');
  if (ev.repeat === 'yearly' && ev.date.slice(5) === '02-29') parts.push('BYMONTH=2', 'BYMONTHDAY=28,29', 'BYSETPOS=-1');
  if (ev.until) parts.push(`UNTIL=${ev.allDay ? basic(ev.until) : basicTime(ev.until, '23:59')}`);
  return parts.join(';');
}

export function toICS(events, { now = Date.now(), name = 'Understory calendar' } = {}) {
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Understory//Calendar//EN', 'CALSCALE:GREGORIAN', `X-WR-CALNAME:${escapeText(name)}`];
  for (const raw of events) {
    const ev = normalize(raw);
    if (!ev) continue;
    const value = ev.allDay ? ';VALUE=DATE' : '';
    // A weekly series on chosen days may not begin on its own start date: export the first real date.
    const first = ev.repeat ? firstStart({ ...ev, skip: [] }) || ev.date : ev.date;
    const endDate = addDays(first, diffDays(ev.endDate, ev.date));
    lines.push('BEGIN:VEVENT', `UID:${ev.uid || `${ev.id}@understory`}`, `DTSTAMP:${stamp(now)}`);
    lines.push(`DTSTART${value}:${ev.allDay ? basic(first) : basicTime(first, ev.start)}`);
    lines.push(`DTEND${value}:${ev.allDay ? basic(addDays(endDate, 1)) : basicTime(endDate, ev.end)}`);
    lines.push(`SUMMARY:${escapeText(ev.title || 'Untitled event')}`);
    if (ev.location) lines.push(`LOCATION:${escapeText(ev.location)}`);
    if (ev.notes) lines.push(`DESCRIPTION:${escapeText(ev.notes)}`);
    if (ev.repeat) {
      lines.push(`RRULE:${rrule({ ...ev, date: first })}`);
      if (ev.skip.length) lines.push(`EXDATE${value}:${ev.skip.map((d) => (ev.allDay ? basic(d) : basicTime(d, ev.start))).join(',')}`);
    }
    if (ev.color) lines.push(`X-UNDERSTORY-COLOR:${ev.color}`);
    if (ev.remind !== null) {
      const offset = ev.allDay ? minutesOf(ALL_DAY_HOUR) - ev.remind : -ev.remind;
      lines.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${escapeText(ev.title || 'Event')}`, `TRIGGER:${duration(offset)}`, 'END:VALARM');
    }
    lines.push('END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.map(fold).join('\r\n') + '\r\n';
}

// ---------------------------------------------------------------- reading

/** "NAME;PARAM=x:value" with quoted parameters that may contain ':' or ';'. */
function parseLine(line) {
  let quoted = false;
  let colon = -1;
  const cuts = [];
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') quoted = !quoted;
    else if (!quoted && c === ';') cuts.push(i);
    else if (!quoted && c === ':') { colon = i; break; }
  }
  if (colon < 0) return null;
  const bounds = [-1, ...cuts, colon];
  const [name, ...rest] = bounds.slice(1).map((end, i) => line.slice(bounds[i] + 1, end));
  const params = {};
  for (const p of rest) {
    const eq = p.indexOf('=');
    if (eq > 0) params[p.slice(0, eq).toUpperCase()] = p.slice(eq + 1).replace(/^"|"$/g, '');
  }
  return { name: name.toUpperCase(), params, value: line.slice(colon + 1) };
}

/** The local Date of a wall-clock time in a named time zone, or null when the zone is unknown. */
function fromZone(y, mo, d, h, mi, zone) {
  let format;
  try {
    format = new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' });
  } catch { return null; }
  const offset = (t) => {
    const p = Object.fromEntries(format.formatToParts(new Date(t)).map((x) => [x.type, Number(x.value)]));
    return Date.UTC(p.year, p.month - 1, p.day, p.hour % 24, p.minute) - t;
  };
  const wall = Date.UTC(y, mo - 1, d, h, mi);
  let t = wall - offset(wall);
  t = wall - offset(t);
  return new Date(t);
}

/** { date, time } in local time; time is null for a whole day. */
function parseWhen(value, params = {}) {
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/.exec(value.trim());
  if (!m) return null;
  const date = `${m[1]}-${m[2]}-${m[3]}`;
  if (!isDate(date)) return null;
  if (m[4] === undefined || params.VALUE === 'DATE') return { date, time: null };
  const [y, mo, d, h, mi] = [m[1], m[2], m[3], m[4], m[5]].map(Number);
  let moment = null;
  if (m[7]) moment = new Date(Date.UTC(y, mo - 1, d, h, mi));
  else if (params.TZID) moment = fromZone(y, mo, d, h, mi, params.TZID);
  return moment ? { date: toISO(moment), time: `${pad(moment.getHours())}:${pad(moment.getMinutes())}` } : { date, time: `${m[4]}:${m[5]}` };
}

/** "-PT15M", "P1DT2H" → minutes (signed), or null. */
function parseDuration(value) {
  const m = /^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:\d+S)?)?$/.exec(value.trim());
  if (!m) return null;
  const total = (Number(m[2] || 0) * 7 + Number(m[3] || 0)) * 1440 + Number(m[4] || 0) * 60 + Number(m[5] || 0);
  return m[1] === '-' ? -total : total;
}

/** The repeat fields for an RRULE, or null when it says something this calendar cannot keep. */
function parseRule(value, start) {
  const rule = Object.fromEntries(value.split(';').filter(Boolean).map((p) => p.split('=')).map(([k, v]) => [k.toUpperCase(), (v || '').toUpperCase()]));
  const repeat = { DAILY: 'daily', WEEKLY: 'weekly', MONTHLY: 'monthly', YEARLY: 'yearly' }[rule.FREQ];
  if (!repeat) return null;
  const every = Math.max(1, Number(rule.INTERVAL) || 1);
  let weekdays = [];
  const day = Number(start.date.slice(8));
  const lastDayTrick = rule.BYSETPOS === '-1' && rule.BYMONTHDAY?.split(',').includes(String(day));
  for (const [key, v] of Object.entries(rule)) {
    if (['FREQ', 'INTERVAL', 'COUNT', 'UNTIL', 'WKST'].includes(key)) continue;
    if (key === 'BYDAY' && (repeat === 'weekly' || (repeat === 'daily' && every === 1))) {
      weekdays = v.split(',').map((d) => BYDAY.indexOf(d));
      if (weekdays.includes(-1)) return null;
    } else if (key === 'BYSETPOS' && lastDayTrick) continue;
    else if (key === 'BYMONTHDAY' && (lastDayTrick || (v === String(day) && repeat !== 'weekly' && repeat !== 'daily'))) continue;
    else if (key === 'BYMONTH' && repeat === 'yearly' && Number(v) === Number(start.date.slice(5, 7))) continue;
    else return null;
  }
  // "Every day on Monday to Friday" is this calendar's weekly rule.
  return { repeat: repeat === 'daily' && weekdays.length ? 'weekly' : repeat, every, weekdays: weekdays.sort(), count: Number(rule.COUNT) || null, until: rule.UNTIL || null };
}

function readEvent(props, alarms) {
  const one = (name) => props.find((p) => p.name === name);
  const all = (name) => props.filter((p) => p.name === name);
  const textOf = (name) => { const p = one(name); return p ? unescapeText(p.value) : ''; };
  const dtstart = one('DTSTART');
  const start = dtstart && parseWhen(dtstart.value, dtstart.params);
  if (!start) return null;
  const allDay = start.time === null;

  let end = one('DTEND') ? parseWhen(one('DTEND').value, one('DTEND').params) : null;
  const length = !end && one('DURATION') ? parseDuration(one('DURATION').value) : null;
  if (length !== null) {
    if (allDay) end = { date: addDays(start.date, Math.round(length / 1440)), time: null };
    else {
      const moment = new Date(at(start.date, start.time) + length * 60_000);
      end = { date: toISO(moment), time: `${pad(moment.getHours())}:${pad(moment.getMinutes())}` };
    }
  }
  const ev = {
    uid: textOf('UID'), title: textOf('SUMMARY').trim(), location: textOf('LOCATION').trim(), notes: textOf('DESCRIPTION').trim(),
    date: start.date, endDate: start.date, allDay, start: start.time || '', end: '', color: '', repeat: null, every: 1, weekdays: [], until: null, skip: [], remind: null,
  };
  const color = textOf('X-UNDERSTORY-COLOR');
  if (/^#[0-9a-f]{6}$/i.test(color)) ev.color = color;
  if (allDay) {
    if (end && end.date > start.date) ev.endDate = addDays(end.date, -1); // DTEND is the day after
  } else if (end?.time && `${end.date}${end.time}` >= `${start.date}${start.time}`) {
    ev.endDate = end.date;
    ev.end = end.time;
  } else ev.end = timeOf(Math.min(minutesOf(start.time) + 60, 1439));

  let simplified = false;
  if (one('RRULE')) {
    const rule = parseRule(one('RRULE').value, start);
    if (!rule) simplified = true;
    else {
      Object.assign(ev, { repeat: rule.repeat, every: rule.every, weekdays: rule.weekdays });
      if (rule.until) ev.until = parseWhen(rule.until)?.date || null;
      if (rule.count) {
        let n = 0;
        for (const d of starts(ev)) if (++n === rule.count) { ev.until = d; break; }
      }
      if (rule.weekdays.length === 1 && rule.weekdays[0] === weekdayOf(ev.date) && rule.repeat === 'weekly') ev.weekdays = [];
      for (const p of all('EXDATE')) {
        for (const value of p.value.split(',')) {
          const when = parseWhen(value, p.params);
          if (when) ev.skip.push(when.date);
        }
      }
    }
  }

  const alarm = alarms.find((a) => a.some((p) => p.name === 'TRIGGER'));
  if (alarm) {
    const trigger = alarm.find((p) => p.name === 'TRIGGER');
    let offset = parseDuration(trigger.value);
    if (offset === null) {
      const when = parseWhen(trigger.value, trigger.params);
      if (when?.time) offset = Math.round((at(when.date, when.time) - at(start.date, start.time || '00:00')) / 60_000);
    }
    if (offset !== null) {
      ev.remind = allDay ? Math.max(0, Math.round((minutesOf(ALL_DAY_HOUR) - offset) / 1440) * 1440) : Math.max(0, -offset);
    }
  }
  const recurrence = one('RECURRENCE-ID');
  return {
    ev,
    simplified,
    cancelled: textOf('STATUS').toUpperCase() === 'CANCELLED',
    replaces: recurrence ? parseWhen(recurrence.value, recurrence.params)?.date : null,
  };
}

/** Returns { events, simplified } — `simplified` counts repeats that could not be kept (first date only). */
export function parseICS(source) {
  const lines = String(source).replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').replace(/\n[ \t]/g, '').split('\n');
  if (!lines.some((l) => /^BEGIN:VCALENDAR\s*$/i.test(l))) throw new Error('This is not an iCalendar (.ics) file.');
  const found = [];
  const stack = [];
  let props = null;
  let alarms = [];
  let alarm = null;
  for (const line of lines) {
    const p = parseLine(line);
    if (!p) continue;
    if (p.name === 'BEGIN') {
      const kind = p.value.trim().toUpperCase();
      stack.push(kind);
      if (kind === 'VEVENT') { props = []; alarms = []; }
      if (kind === 'VALARM' && props) alarm = [];
    } else if (p.name === 'END') {
      const kind = stack.pop();
      if (kind === 'VEVENT' && props) {
        const read = readEvent(props, alarms);
        if (read) found.push(read);
        props = null;
      }
      if (kind === 'VALARM' && alarm) { alarms.push(alarm); alarm = null; }
    } else if (stack.at(-1) === 'VEVENT' && props) props.push(p);
    else if (stack.at(-1) === 'VALARM' && alarm) alarm.push(p);
  }

  // A changed single date of a series becomes its own event; the series skips that date.
  const series = new Map(found.filter((f) => !f.replaces && f.ev.repeat && f.ev.uid).map((f) => [f.ev.uid, f.ev]));
  const events = [];
  for (const f of found) {
    if (f.replaces) {
      const master = series.get(f.ev.uid);
      if (master && !master.skip.includes(f.replaces)) master.skip.push(f.replaces);
      if (f.ev.uid) f.ev.uid = `${f.ev.uid}/${f.replaces}`;
      Object.assign(f.ev, { repeat: null, weekdays: [], until: null, skip: [] });
    }
    if (!f.cancelled) events.push(f.ev);
  }
  return { events, simplified: found.filter((f) => f.simplified && !f.cancelled).length };
}
