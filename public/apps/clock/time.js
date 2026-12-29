// Pure time sums for the Clock app: alarms, durations and time zones. No DOM, so tests run them directly.

export const pad = (n) => String(n).padStart(2, '0');
export const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const WEEK = [1, 2, 3, 4, 5, 6, 0]; // Monday first

/** 65000 → "01:05"; an hour or more → "1:01:05". A countdown rounds up, so it shows 00:00 only when done. */
export function span(ms, { up = false, hundredths = false } = {}) {
  const value = Math.max(0, ms);
  const total = up ? Math.ceil(value / 1000) : Math.floor(value / 1000);
  const h = Math.floor(total / 3600);
  const out = `${h ? h + ':' : ''}${pad(Math.floor(total / 60) % 60)}:${pad(total % 60)}`;
  return hundredths ? `${out}.${pad(Math.floor(value / 10) % 100)}` : out;
}

/** The first moment after `after` when a wall-clock time falls on one of the chosen weekdays (none = any day). */
export function nextOccurrence(time, days = [], after = Date.now()) {
  const [h, m] = String(time).split(':').map(Number);
  for (let i = 0; i <= 8; i++) {
    const d = new Date(after);
    d.setDate(d.getDate() + i);
    d.setHours(h, m, 0, 0);
    if (d.getTime() > after && (!days.length || days.includes(d.getDay()))) return d.getTime();
  }
  return null;
}

/** A repeating alarm nobody answered rings again on its next day: the latest time it was due. */
export function latestOccurrence(alarm, now = Date.now()) {
  let at = alarm.nextAt;
  for (let next; alarm.days.length && (next = nextOccurrence(alarm.time, alarm.days, at)) && next <= now;) at = next;
  return at;
}

export function untilText(ms) {
  const minutes = Math.max(1, Math.ceil(ms / 60000));
  const d = Math.floor(minutes / 1440);
  const h = Math.floor((minutes % 1440) / 60);
  const m = minutes % 60;
  return 'in ' + [d && `${d} d`, h && `${h} h`, m && !d && `${m} min`].filter(Boolean).join(' ');
}

export function daysText(days = []) {
  if (!days.length) return 'Once';
  if (days.length === 7) return 'Every day';
  const key = [...days].sort().join('');
  if (key === '12345') return 'Weekdays';
  if (key === '06') return 'Weekends';
  return WEEK.filter((d) => days.includes(d)).map((d) => DAY_NAMES[d]).join(', ');
}

const formats = new Map();
function partsFormat(zone) {
  if (!formats.has(zone)) {
    formats.set(zone, new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }));
  }
  return formats.get(zone);
}

/** Wall-clock fields of an instant in a zone, and that zone's offset from UTC in minutes. */
export function zoneTime(zone, at = Date.now()) {
  const p = Object.fromEntries(partsFormat(zone).formatToParts(at).map((x) => [x.type, Number(x.value)]));
  const hour = p.hour % 24;
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, hour, p.minute, p.second);
  const offset = Math.round((asUtc - Math.floor(at / 1000) * 1000) / 60000);
  return { year: p.year, month: p.month, day: p.day, hour, minute: p.minute, second: p.second, offset };
}

export function offsetText(minutes) {
  if (!minutes) return 'Same time as you';
  const a = Math.abs(minutes);
  return `${[Math.floor(a / 60) && `${Math.floor(a / 60)} h`, a % 60 && `${a % 60} min`].filter(Boolean).join(' ')} ${minutes > 0 ? 'ahead' : 'behind'}`;
}

/** 'Today', 'Tomorrow' or 'Yesterday' for a zone's calendar day compared with ours. */
export function dayWord(there, here) {
  const diff = Math.round((Date.UTC(there.year, there.month - 1, there.day) - Date.UTC(here.year, here.month - 1, here.day)) / 86400000);
  return diff > 1 ? `In ${diff} days` : diff > 0 ? 'Tomorrow' : diff < 0 ? 'Yesterday' : 'Today';
}

export const CITIES = [
  ['Abu Dhabi', 'Asia/Dubai'], ['Accra', 'Africa/Accra'], ['Addis Ababa', 'Africa/Addis_Ababa'], ['Adelaide', 'Australia/Adelaide'],
  ['Amsterdam', 'Europe/Amsterdam'], ['Anchorage', 'America/Anchorage'], ['Athens', 'Europe/Athens'], ['Auckland', 'Pacific/Auckland'],
  ['Bangkok', 'Asia/Bangkok'], ['Barcelona', 'Europe/Madrid'], ['Beijing', 'Asia/Shanghai'], ['Beirut', 'Asia/Beirut'], ['Bengaluru', 'Asia/Kolkata'],
  ['Berlin', 'Europe/Berlin'], ['Bogotá', 'America/Bogota'], ['Boston', 'America/New_York'], ['Brisbane', 'Australia/Brisbane'],
  ['Brussels', 'Europe/Brussels'], ['Bucharest', 'Europe/Bucharest'], ['Budapest', 'Europe/Budapest'], ['Buenos Aires', 'America/Argentina/Buenos_Aires'],
  ['Cairo', 'Africa/Cairo'], ['Cape Town', 'Africa/Johannesburg'], ['Caracas', 'America/Caracas'], ['Casablanca', 'Africa/Casablanca'],
  ['Chicago', 'America/Chicago'], ['Copenhagen', 'Europe/Copenhagen'], ['Delhi', 'Asia/Kolkata'], ['Denver', 'America/Denver'], ['Dhaka', 'Asia/Dhaka'],
  ['Doha', 'Asia/Qatar'], ['Dubai', 'Asia/Dubai'], ['Dublin', 'Europe/Dublin'], ['Edinburgh', 'Europe/London'], ['Frankfurt', 'Europe/Berlin'],
  ['Geneva', 'Europe/Zurich'], ['Hanoi', 'Asia/Ho_Chi_Minh'], ['Havana', 'America/Havana'], ['Helsinki', 'Europe/Helsinki'],
  ['Hong Kong', 'Asia/Hong_Kong'], ['Honolulu', 'Pacific/Honolulu'], ['Istanbul', 'Europe/Istanbul'], ['Jakarta', 'Asia/Jakarta'],
  ['Jerusalem', 'Asia/Jerusalem'], ['Johannesburg', 'Africa/Johannesburg'], ['Karachi', 'Asia/Karachi'], ['Kathmandu', 'Asia/Kathmandu'],
  ['Kyiv', 'Europe/Kyiv'], ['Kuala Lumpur', 'Asia/Kuala_Lumpur'], ['Lagos', 'Africa/Lagos'], ['Lima', 'America/Lima'], ['Lisbon', 'Europe/Lisbon'],
  ['London', 'Europe/London'], ['Los Angeles', 'America/Los_Angeles'], ['Madrid', 'Europe/Madrid'], ['Manila', 'Asia/Manila'],
  ['Melbourne', 'Australia/Melbourne'], ['Mexico City', 'America/Mexico_City'], ['Miami', 'America/New_York'], ['Montreal', 'America/Toronto'],
  ['Moscow', 'Europe/Moscow'], ['Mumbai', 'Asia/Kolkata'], ['Nairobi', 'Africa/Nairobi'], ['New York', 'America/New_York'], ['Oslo', 'Europe/Oslo'],
  ['Paris', 'Europe/Paris'], ['Perth', 'Australia/Perth'], ['Prague', 'Europe/Prague'], ['Reykjavík', 'Atlantic/Reykjavik'], ['Riga', 'Europe/Riga'],
  ['Rio de Janeiro', 'America/Sao_Paulo'], ['Riyadh', 'Asia/Riyadh'], ['Rome', 'Europe/Rome'], ['San Francisco', 'America/Los_Angeles'],
  ['Santiago', 'America/Santiago'], ['São Paulo', 'America/Sao_Paulo'], ['Seattle', 'America/Los_Angeles'], ['Seoul', 'Asia/Seoul'],
  ['Shanghai', 'Asia/Shanghai'], ['Singapore', 'Asia/Singapore'], ['Sofia', 'Europe/Sofia'], ['Stockholm', 'Europe/Stockholm'],
  ['Sydney', 'Australia/Sydney'], ['Taipei', 'Asia/Taipei'], ['Tallinn', 'Europe/Tallinn'], ['Tehran', 'Asia/Tehran'], ['Tokyo', 'Asia/Tokyo'],
  ['Toronto', 'America/Toronto'], ['Vancouver', 'America/Vancouver'], ['Vienna', 'Europe/Vienna'], ['Vilnius', 'Europe/Vilnius'],
  ['Warsaw', 'Europe/Warsaw'], ['Washington DC', 'America/New_York'], ['Wellington', 'Pacific/Auckland'], ['Zurich', 'Europe/Zurich'], ['UTC', 'UTC'],
];

const plain = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** Cities matching what was typed; any other zone the browser knows can be found by its name too. */
export function findCities(query, limit = 8) {
  const q = plain(query.trim());
  if (!q) return [];
  const known = new Set(CITIES.map(([name]) => plain(name)));
  const more = (Intl.supportedValuesOf?.('timeZone') || [])
    .map((zone) => [zone.split('/').pop().replace(/_/g, ' '), zone])
    .filter(([name]) => !known.has(plain(name)));
  const all = [...CITIES, ...more];
  const starts = all.filter(([name]) => plain(name).startsWith(q));
  const rest = all.filter(([name, zone]) => !plain(name).startsWith(q) && plain(`${name} ${zone}`).includes(q));
  return [...starts, ...rest].slice(0, limit).map(([name, zone]) => ({ name, zone }));
}

// ---- focus (pomodoro) ----

export const FOCUS_DEFAULTS = { focus: 25, short: 5, long: 15, every: 4, auto: false };
export const PHASES = { focus: 'Focus', short: 'Short break', long: 'Long break' };

/** What follows a finished (or skipped) phase. `count` is the number of focus rounds done in this cycle. */
export function nextPhase(phase, count, every) {
  if (phase !== 'focus') return { phase: 'focus', count: phase === 'long' ? 0 : count };
  const done = count + 1;
  return { phase: done >= every ? 'long' : 'short', count: done };
}
