// Local dates and times exactly as the shared data stores them: 'YYYY-MM-DD' and 'HH:MM'.
// No imports, so the test can use it in Node. Never use toISOString() for a day: it is UTC.

export const pad = (n) => String(n).padStart(2, '0');
export const toISO = (d) => { const x = new Date(d); return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`; };
export const parseISO = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
export const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && toISO(parseISO(s)) === s;
export const isTime = (s) => typeof s === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s);

const dayNumber = (s) => { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d) / 86_400_000; };
/** Whole days from b to a (positive when a is later). */
export const diffDays = (a, b) => dayNumber(a) - dayNumber(b);
export const addDays = (s, n) => { const d = parseISO(s); d.setDate(d.getDate() + n); return toISO(d); };
export const weekdayOf = (s) => parseISO(s).getDay(); // 0 = Sunday
export const startOfWeek = (s, first = 1) => addDays(s, -((weekdayOf(s) - first + 7) % 7));
export const daysInMonth = (year, month0) => new Date(year, month0 + 1, 0).getDate();

/** n months later on day `day` (default: the same day), clamped to the month's last day. */
export function addMonths(s, n, day) {
  const [y, m, d] = s.split('-').map(Number);
  const total = y * 12 + (m - 1) + n;
  const year = Math.floor(total / 12);
  const month = total - year * 12;
  return `${String(year).padStart(4, '0')}-${pad(month + 1)}-${pad(Math.min(day || d, daysInMonth(year, month)))}`;
}
export const monthsBetween = (a, b) => (Number(b.slice(0, 4)) - Number(a.slice(0, 4))) * 12 + (Number(b.slice(5, 7)) - Number(a.slice(5, 7)));
export const startOfMonth = (s) => `${s.slice(0, 8)}01`;

/** ISO 8601 week number (weeks start on Monday, week 1 holds 4 January). */
export function weekNumber(s) {
  const thursday = addDays(s, 3 - ((weekdayOf(s) + 6) % 7));
  return 1 + Math.floor(diffDays(thursday, `${thursday.slice(0, 4)}-01-01`) / 7);
}

export const minutesOf = (t) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
export const timeOf = (min) => `${pad(Math.floor(min / 60))}:${pad(min % 60)}`;
/** The moment (ms) of a local date and time. */
export function at(date, time = '00:00') {
  const [y, m, d] = date.split('-').map(Number);
  const [h, min] = time.split(':').map(Number);
  return new Date(y, m - 1, d, h, min).getTime();
}

/** Loose time input: "9", "9:30", "0930", "9.30", "9pm", "9:30 a.m.", "13h", "noon". Returns 'HH:MM' or null. */
export function parseTime(text) {
  const s = String(text ?? '').trim().toLowerCase().replace(/\s+/g, '').replace(/([ap])\.m\.?/, '$1m').replace(/\./g, ':');
  if (s === 'noon' || s === 'midday') return '12:00';
  if (s === 'midnight') return '00:00';
  const m = /^(\d{1,2})(?:[:h](\d{2}))?(am|pm|a|p|h)?$/.exec(s) || /^(\d{1,2})(\d{2})(am|pm|a|p|h)?$/.exec(s);
  if (!m) return null;
  let h = Number(m[1]);
  const min = Number(m[2] || 0);
  const half = m[3] && m[3][0];
  if (min > 59) return null;
  if (half === 'a' || half === 'p') {
    if (h < 1 || h > 12) return null;
    h = (h % 12) + (half === 'p' ? 12 : 0);
  }
  return h <= 23 ? `${pad(h)}:${pad(min)}` : null;
}

/** '13:00' → '13:00' or '1:00 pm'; with short, '1pm'. */
export function formatTime(t, clock24 = true, { short = false } = {}) {
  if (!isTime(t)) return '';
  if (clock24) return t;
  const [h, m] = t.split(':').map(Number);
  const hour = h % 12 || 12;
  const half = h < 12 ? 'am' : 'pm';
  if (short) return `${hour}${m ? ':' + pad(m) : ''}${half}`;
  return `${hour}:${pad(m)} ${half}`;
}

/**
 * Where a new event on `date` starts by default: today the next full hour (never in the past),
 * other days 09:00. Returns { date, start, endDate, end } for a one-hour event.
 */
export function defaultTimes(date, now = Date.now()) {
  const n = new Date(now);
  let start = 9 * 60;
  if (date === toISO(n)) {
    const nowMin = n.getHours() * 60 + n.getMinutes();
    start = (n.getHours() + 1) * 60;
    if (start >= 24 * 60) start = Math.min(Math.ceil((nowMin + 1) / 5) * 5, 24 * 60 - 1); // late evening
  }
  const end = start + 60;
  if (end < 24 * 60) return { date, start: timeOf(start), endDate: date, end: timeOf(end) };
  return { date, start: timeOf(start), endDate: date, end: '23:59' };
}
