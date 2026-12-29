// Dates, moods, prompts, streaks and export. Dates are local 'YYYY-MM-DD' strings.
import { fmt } from '@os/ui';

export const MOODS = [
  { v: 1, name: 'Stormy', icon: 'cloud-rain', color: '#7f8fc0' },
  { v: 2, name: 'Grey', icon: 'wind', color: '#93a7a5' },
  { v: 3, name: 'Calm', icon: 'leaf', color: '#cdb75a' },
  { v: 4, name: 'Bright', icon: 'sprout', color: '#8cc474' },
  { v: 5, name: 'Radiant', icon: 'sun', color: '#eba24c' },
];
export const moodOf = (v) => MOODS[v - 1] || null;

export const PROMPTS = [
  'What small thing did you notice today that you could easily have walked past?',
  'Which part of today felt like a clearing, with room to breathe?',
  'What is quietly growing in your life right now?',
  'What would you like to let fall, the way a tree drops leaves?',
  'Who gave you shade or shelter lately?',
  'Describe the weather inside you as if it were weather over a wood.',
  'What did you do today that your future self will thank you for?',
  'What is one root that keeps you steady?',
  'Where did you feel rushed, and what would a slower pace have looked like?',
  'What sound would you keep from today?',
  'What are you carrying that you could set down on a log for a while?',
  'Which path did you take today, and which one did you leave for another time?',
  'What made you curious?',
  'Name three things that went well, however small, like pebbles in a pocket.',
  'What needs more light? What needs more rest?',
  'If today were a season, which one was it, and why?',
  'What did you learn from something that did not go to plan?',
  'What would you tell a friend who had the day you had?',
  'What are you looking forward to, even a little?',
  'Which conversation is still echoing?',
  'What felt like home today?',
  'What is one kind thing you can do for yourself tomorrow morning?',
  'Where did you see colour?',
  'What question are you living with at the moment?',
];
export const promptFor = (date, offset = 0) => {
  let h = 0;
  for (const c of date) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return PROMPTS[(h + offset) % PROMPTS.length];
};

export const parseDate = (iso) => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d, 12); };
export const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
export const addDays = (iso, n) => { const d = parseDate(iso); d.setDate(d.getDate() + n); return fmt.iso(d); };
export const addMonths = (iso, n) => {
  const d = parseDate(iso);
  const day = d.getDate();
  d.setDate(1);
  d.setMonth(d.getMonth() + n);
  d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()));
  return fmt.iso(d);
};
export const longDate = (iso) => parseDate(iso).toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
export const shortDate = (iso) => parseDate(iso).toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });

export const words = (s) => (s.trim() ? s.trim().split(/\s+/).length : 0);
export const isEmpty = (c) => !c || (!String(c.body || '').trim() && !c.mood && !(c.tags || []).length);

/** current counts back from today (or yesterday, so an unwritten today does not break it yet). */
export function streaks(dates, today) {
  const set = new Set(dates);
  let current = 0;
  for (let d = set.has(today) ? today : addDays(today, -1); set.has(d); d = addDays(d, -1)) current++;
  let longest = 0;
  let run = 0;
  let prev = null;
  for (const d of [...set].sort()) {
    run = prev && addDays(prev, 1) === d ? run + 1 : 1;
    longest = Math.max(longest, run);
    prev = d;
  }
  return { current, longest, today: set.has(today) };
}

export function toMarkdown(entries) {
  return '# Journal\n\n' + entries.map((e) => {
    const meta = [e.mood && `Mood: ${moodOf(e.mood).name} (${e.mood}/5)`, e.tags?.length && `Tags: ${e.tags.join(', ')}`].filter(Boolean).join(' · ');
    return `## ${longDate(e.date)}\n\n${meta ? `_${meta}_\n\n` : ''}${e.body.trim()}\n`;
  }).join('\n');
}
