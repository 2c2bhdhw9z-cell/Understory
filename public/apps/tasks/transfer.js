// Checklists in and out: pasted lines, and Markdown files in Files. Pure functions.
import { repeatLabel } from './model.js';

const BOX = /^(?:[-*+•]|\d{1,3}[.)])?\s*\[( |x|X)?\]\s*/;
const BULLET = /^(?:[-*+•]|\d{1,3}[.)])\s+/;

/**
 * Lines of a list → [{ text, done, subtasks, notes }]. Indented checklist lines become subtasks
 * of the line above and other indented lines its notes. Headings and blank lines are skipped.
 */
export function readChecklist(source) {
  const out = [];
  let indent = null;
  for (const raw of String(source).split(/\r?\n/)) {
    if (!raw.trim() || /^\s*#{1,6}\s/.test(raw)) continue;
    const depth = raw.length - raw.replace(/^[ \t]+/, '').length;
    let line = raw.trim();
    const box = BOX.exec(line);
    const listed = box || BULLET.test(line);
    const done = !!box && /x/i.test(box[1] || '');
    line = line.replace(box ? BOX : BULLET, '').trim();
    if (!line) continue;
    const parent = out.at(-1);
    if (parent && depth >= indent + 2) {
      if (listed) parent.subtasks.push({ title: line, done });
      else parent.notes += (parent.notes ? '\n' : '') + line;
      continue;
    }
    indent = depth;
    out.push({ text: line, done, subtasks: [], notes: '' });
  }
  return out;
}

/** One task as a line the quick-add parser reads back. */
export function taskLine(t) {
  const list = t.list && (/\s/.test(t.list) ? `@"${t.list}"` : `@${t.list}`);
  const repeat = t.repeat && { Daily: 'every day', Weekly: 'every week', Monthly: 'every month', Yearly: 'every year' }[repeatLabel(t)];
  return [t.title || 'Untitled task', t.due, t.due && t.time, t.priority && ['', '!low', '!med', '!high'][t.priority], ...t.tags.map((x) => `#${x}`), list,
    t.repeat && (repeat || repeatLabel(t).toLowerCase())].filter(Boolean).join(' ');
}

export function toMarkdown(tasks, heading) {
  const lines = [`# ${heading}`, ''];
  for (const t of tasks) {
    lines.push(`- [${t.done ? 'x' : ' '}] ${taskLine(t)}`);
    for (const s of t.subtasks) lines.push(`    - [${s.done ? 'x' : ' '}] ${s.title}`);
    for (const note of t.notes.split('\n')) if (note.trim()) lines.push(`    ${note.trim()}`);
  }
  return lines.join('\n') + '\n';
}
