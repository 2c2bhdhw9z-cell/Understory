// Calendar arithmetic on local 'YYYY-MM-DD' strings. UTC is used internally so no day is lost to summer time.
const DAY = 86400000;

export function parse(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || '');
  if (!m) return null;
  const t = Date.UTC(+m[1], +m[2] - 1, +m[3]);
  const d = new Date(t);
  d.setUTCFullYear(+m[1]); // Date.UTC reads years 0–99 as 1900+
  return d.getUTCDate() === +m[3] ? d : null;
}
const toIso = (d) => d.toISOString().slice(0, 10);

/** Adds months, clamping to the end of a shorter month: 31 Jan + 1 month = 28 or 29 Feb. */
function addMonths(d, months) {
  const out = new Date(d);
  out.setUTCDate(1);
  out.setUTCMonth(out.getUTCMonth() + months);
  const length = new Date(Date.UTC(out.getUTCFullYear(), out.getUTCMonth() + 1, 0)).getUTCDate();
  out.setUTCDate(Math.min(d.getUTCDate(), length));
  return out;
}

export function addTo(iso, { years = 0, months = 0, weeks = 0, days = 0 }, sign = 1) {
  const start = parse(iso);
  if (!start) return null;
  const out = addMonths(start, sign * (years * 12 + months));
  out.setUTCDate(out.getUTCDate() + sign * (weeks * 7 + days));
  const year = out.getUTCFullYear();
  return Number.isNaN(year) || year < 1 || year > 9999 ? null : toIso(out);
}

/** The gap between two dates, whichever comes first. `inclusive` counts the last day too. */
export function between(a, b, inclusive = false) {
  let from = parse(a);
  let to = parse(b);
  if (!from || !to) return null;
  const backwards = from > to;
  if (backwards) [from, to] = [to, from];
  if (inclusive) to = new Date(to.getTime() + DAY);
  const days = Math.round((to - from) / DAY);
  let months = (to.getUTCFullYear() - from.getUTCFullYear()) * 12 + (to.getUTCMonth() - from.getUTCMonth());
  if (addMonths(from, months) > to) months--;
  const rest = Math.round((to - addMonths(from, months)) / DAY);
  // Monday to Friday among the days counted.
  const full = Math.floor(days / 7);
  let weekdays = full * 5;
  for (let i = full * 7; i < days; i++) {
    const dow = new Date(from.getTime() + i * DAY).getUTCDay();
    if (dow !== 0 && dow !== 6) weekdays++;
  }
  return { days, weeks: full, weekDays: days % 7, years: Math.floor(months / 12), months: months % 12, monthDays: rest, weekdays, backwards };
}

export const longDate = (iso) => parse(iso)?.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }) || '';
