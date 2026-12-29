// Reads the time of a reminder: "10m", "in 2 hours", "1h 30m", "17:30", "5pm", "tomorrow 9:00". Pure.

const UNITS = [
  [/^(s|sec|secs|second|seconds)$/, 1000],
  [/^(m|min|mins|minute|minutes)$/, 60_000],
  [/^(h|hr|hrs|hour|hours)$/, 3_600_000],
  [/^(d|day|days)$/, 86_400_000],
  [/^(w|week|weeks)$/, 7 * 86_400_000],
];
const YEAR = 366 * 86_400_000;

function clock(text, bareHour) {
  const m = /^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/.exec(text.trim());
  if (!m || (m[2] === undefined && !m[3] && !bareHour)) return null;
  let h = Number(m[1]);
  const min = Number(m[2] || 0);
  if (m[3]) {
    if (h < 1 || h > 12) return null;
    h = (h % 12) + (m[3] === 'pm' ? 12 : 0);
  }
  return h > 23 || min > 59 ? null : [h, min];
}

/** A time in milliseconds, or null when the words are not a time. */
export function parseWhen(input, now = Date.now()) {
  const s = input.trim().toLowerCase().replace(/\s+/g, ' ');
  const bare = /^(?:in )?(\d{1,4})$/.exec(s);
  if (bare) return Number(bare[1]) ? now + Number(bare[1]) * 60_000 : null;

  const span = /^(?:in )?((?:\d+(?:\.\d+)? ?[a-z]+ ?(?:and )?)+)$/.exec(s);
  if (span) {
    let total = 0;
    let known = true;
    for (const [, n, unit] of span[1].replace(/\band\b/g, ' ').matchAll(/(\d+(?:\.\d+)?) ?([a-z]+)/g)) {
      const size = UNITS.find(([re]) => re.test(unit))?.[1];
      if (size) total += Number(n) * size;
      else known = false;
    }
    if (known) return total > 0 && total < YEAR ? now + Math.round(total) : null;
  }

  const tomorrow = /^tomorrow(?: (?:at )?(.+))?$/.exec(s);
  const at = /^at (.+)$/.exec(s);
  const time = tomorrow ? (tomorrow[1] ? clock(tomorrow[1], true) : [9, 0]) : clock(at ? at[1] : s, !!at);
  if (!time) return null;
  const d = new Date(now);
  d.setHours(time[0], time[1], 0, 0);
  if (tomorrow || d.getTime() <= now) d.setDate(d.getDate() + 1);
  return d.getTime();
}
