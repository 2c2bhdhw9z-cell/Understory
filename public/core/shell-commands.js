/** Forage's commands: things typed into the search box that the OS does right away. */
import { apps } from './apps.js';
import { bus } from './bus.js';
import { collection } from './data.js';
import { toast } from './dialogs.js';
import { settings } from './state.js';

const report = (e) => toast(e.message, { title: 'That did not work' });

async function newNote(title) {
  const note = await collection('notes').create({ title: title || 'Untitled note', body: '', pinned: false, trashed: false, trashedAt: null, history: [] });
  await apps.open('notes', { id: note.id, collection: 'notes' });
}

/** Creates a task in the shared `tasks` collection (see docs/DATA.md). */
async function newTask(title) {
  const task = await collection('tasks').create({
    title, notes: '', done: false, doneAt: null, due: '', time: '', priority: 0, list: '', tags: [], subtasks: [], repeat: null, order: Date.now(),
  });
  const installed = (await apps.load()).some((a) => a.id === 'tasks');
  toast(title, { title: 'Task added', action: installed ? 'Open' : undefined, onAction: () => apps.open('tasks', { id: task.id, collection: 'tasks' }) });
}

async function openSettings() {
  const installed = (await apps.load()).some((a) => a.id === 'settings');
  if (installed) await apps.open('settings');
  else bus.emit('shell:quick');
}

const lightNow = () => document.documentElement.dataset.theme === 'light';

const FIXED = [
  { id: 'theme', title: 'Switch theme', words: ['switch theme', 'toggle theme', 'dark mode', 'light mode', 'dusk', 'mist'], glyph: 'sunset',
    hint: () => `Change to ${lightNow() ? 'Dusk (dark)' : 'Mist (light)'}`, run: () => settings.set('theme', lightNow() ? 'dark' : 'light') },
  { id: 'lock', title: 'Lock screen', words: ['lock', 'lock screen'], glyph: 'lock', hint: () => 'Alt+L', run: () => bus.emit('shell:lock') },
  { id: 'signout', title: 'Sign out', words: ['sign out', 'log out', 'logout', 'signout'], glyph: 'log-out', hint: () => 'Leave Understory', run: () => bus.emit('shell:logout') },
  { id: 'settings', title: 'Settings', words: ['settings', 'preferences'], glyph: 'settings', hint: () => 'Appearance, account and more', run: openSettings },
  { id: 'canopy', title: 'Canopy view', words: ['canopy', 'canopy view', 'overview', 'show all windows'], glyph: 'layers', hint: () => 'Alt+E', run: () => bus.emit('shell:canopy') },
  { id: 'keys', title: 'Keyboard shortcuts', words: ['keyboard shortcuts', 'shortcuts', 'help'], glyph: 'info', hint: () => 'Ctrl+/', run: () => bus.emit('shell:shortcuts') },
  { id: 'tour', title: 'Welcome tour', words: ['welcome tour', 'tour'], glyph: 'compass', hint: () => 'A short walk through Understory', run: () => bus.emit('shell:tour') },
];

const item = (id, title, glyph, snippet, run, extra) => ({ key: 'cmd:' + id, label: 'Command', title, glyph, snippet, run: () => Promise.resolve(run()).catch(report), ...extra });

/**
 * Commands matching what was typed, as { exact, partial }. `fill(text)` puts text back into the box
 * for commands that still need words from the person.
 */
export function commandsFor(input, fill) {
  const q = input.trim().toLowerCase().replace(/\s+/g, ' ');
  const exact = [];
  const partial = [];
  if (!q) return { exact, partial };

  const create = /^(?:new|add|create) (note|task)\b:? ?(.*)$/i.exec(input.trim().replace(/\s+/g, ' '));
  if (create) {
    const [, kind, rest] = create;
    const title = rest.trim();
    if (kind.toLowerCase() === 'note') {
      exact.push(item('note', title ? `New note “${title}”` : 'New note', 'notebook-pen', 'Creates the note and opens it', () => newNote(title)));
    } else if (title) {
      exact.push(item('task', `New task “${title}”`, 'list-checks', 'Adds it to your tasks', () => newTask(title)));
    } else {
      exact.push(item('task', 'New task…', 'list-checks', 'Type what needs doing, then press Enter', () => {}, { fill: () => fill('new task ') }));
    }
  } else {
    if ('new note'.startsWith(q)) partial.push(item('note', 'New note', 'notebook-pen', 'Creates a note and opens it', () => newNote('')));
    if ('new task'.startsWith(q)) partial.push(item('task', 'New task…', 'list-checks', 'Then type what needs doing', () => {}, { fill: () => fill('new task ') }));
  }

  for (const c of FIXED) {
    const words = q.split(' ');
    const matches = c.words.some((w) => {
      const parts = w.split(' ');
      return q.length >= 2 && words.every((word, i) => parts.slice(i).some((p) => p.startsWith(word)));
    });
    if (!matches) continue;
    (c.words.includes(q) ? exact : partial).push(item(c.id, c.title, c.glyph, c.hint(), c.run));
  }
  return { exact, partial };
}
