// Dates and streak maths for Habits. Dates are local 'YYYY-MM-DD' strings; weeks start on Monday.
export const COLORS = [['Moss', '#5f9e4a'], ['Lake', '#3b8fb8'], ['Amber', '#c98a1c'], ['Berry', '#bd4f77'], ['Violet', '#8a67c2'], ['Clay', '#c4683d'], ['Teal', '#2a9884'], ['Straw', '#a2912a']];

const pad = (n) => String(n).padStart(2, '0');
export const iso = (d = new Date()) => { const x = new Date(d); return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`; };
export const toDate = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
export const addDays = (s, n) => { const d = toDate(s); d.setDate(d.getDate() + n); return iso(d); };
export const diffDays = (a, b) => Math.round((toDate(b) - toDate(a)) / 86400000);
export const weekStart = (s) => addDays(s, -((toDate(s).getDay() + 6) % 7));

/** Days in a row up to today. An unticked today does not break the run until the day is over. */
export function dayStreak(days, today) {
  let day = days[today] ? today : addDays(today, -1);
  let n = 0;
  for (; days[day]; day = addDays(day, -1)) n++;
  return n;
}
const longestRun = (sorted, step) => {
  let best = 0;
  let run = 0;
  for (let i = 0; i < sorted.length; i++) {
    run = i && diffDays(sorted[i - 1], sorted[i]) === step ? run + 1 : 1;
    best = Math.max(best, run);
  }
  return best;
};
export const bestDayStreak = (days) => longestRun(Object.keys(days).sort(), 1);
export const weekCount = (days, start) => Array.from({ length: 7 }, (_, i) => addDays(start, i)).filter((d) => days[d]).length;
/** Weeks in a row that reached the weekly target; the running week counts once it has. */
export function weekStreak(days, target, today) {
  let start = weekStart(today);
  let n = weekCount(days, start) >= target ? 1 : 0;
  for (start = addDays(start, -7); weekCount(days, start) >= target; start = addDays(start, -7)) n++;
  return n;
}
export const bestWeekStreak = (days, target) => longestRun([...new Set(Object.keys(days).map(weekStart))].filter((w) => weekCount(days, w) >= target).sort(), 7);

/** Share of the target met over the last `span` days (or since the habit began, if that is shorter). */
export function completion(habit, days, today, span = 30) {
  const first = [iso(habit.createdAt || Date.now()), ...Object.keys(days)].sort()[0];
  const start = [first, addDays(today, 1 - span)].sort()[1];
  const length = Math.max(1, diffDays(start, today) + 1);
  const done = Object.keys(days).filter((d) => d >= start && d <= today).length;
  return Math.min(100, Math.round((done / ((length * (habit.target || 7)) / 7)) * 100));
}

export const streakOf = (habit, days, today) => ((habit.target || 7) >= 7
  ? { now: dayStreak(days, today), best: bestDayStreak(days), unit: 'day' }
  : { now: weekStreak(days, habit.target, today), best: bestWeekStreak(days, habit.target), unit: 'week' });
export const units = (n, unit) => `${n} ${unit}${n === 1 ? '' : 's'}`;

/** The next time a daily reminder at `time` should ring; a day already ticked waits for tomorrow. */
export function nextReminder(time, doneToday, now = new Date()) {
  const m = /^(\d\d):(\d\d)$/.exec(time || '');
  if (!m) return null;
  const at = new Date(now.getFullYear(), now.getMonth(), now.getDate(), Number(m[1]), Number(m[2]));
  if (doneToday || at <= now) at.setDate(at.getDate() + 1);
  return at.getTime();
}
