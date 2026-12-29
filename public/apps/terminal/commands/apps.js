// Commands that reach into the rest of Understory: apps, tasks, notes, reminders and notifications.
import { fmt } from '@os/ui';
import { resolve } from '../shell/paths.js';
import { CmdError, stat, must, needParent, flags, lines } from './util.js';
import { parseWhen } from './when.js';

const findApp = (ctx, name) => {
  const q = name.toLowerCase();
  return ctx.apps().find((a) => a.id === q || a.name.toLowerCase() === q);
};

// ---------------------------------------------------------------- open and apps

async function open(io) {
  const { opts, rest } = flags(io.args, { value: 'a' });
  if (opts.a !== undefined) {
    const app = findApp(io.ctx, opts.a);
    if (!app) throw new CmdError(`no app called '${opts.a}' ('apps' lists them)`);
    if (!rest.length) return void (await io.ctx.openApp(app.id));
    for (const typed of rest) {
      const info = await must(io, typed);
      await io.ctx.openApp(app.id, { path: info.path });
    }
    return;
  }
  if (!rest.length) throw new CmdError('usage: open file, folder or app name', 2);
  let status = 0;
  for (const typed of rest) {
    const info = await stat(io.ctx, resolve(io.scope.cwd, typed));
    if (info) {
      if (info.type === 'dir') await io.ctx.openApp('files', { path: info.path });
      else await io.ctx.openPath(info.path);
    } else if (findApp(io.ctx, typed)) await io.ctx.openApp(findApp(io.ctx, typed).id);
    else {
      io.err(`open: ${typed}: no such file, folder or app`);
      status = 1;
    }
  }
  return status;
}

/** nano/vim habits: make the file if needed and open it in an editor. */
async function edit(io) {
  if (!io.args.length) throw new CmdError(`usage: ${io.name} file`, 2);
  for (const typed of io.args) {
    const path = resolve(io.scope.cwd, typed);
    let info = await stat(io.ctx, path);
    if (info?.type === 'dir') throw new CmdError(`${typed}: Is a directory`);
    if (!info) {
      await needParent(io.ctx, path, typed);
      info = await io.ctx.fs.write(path, '', { overwrite: false });
    }
    const app = io.ctx.openersFor(info.path).find((a) => a.id !== 'terminal') || findApp(io.ctx, 'code') || findApp(io.ctx, 'notes');
    if (!app) throw new CmdError('no editor app is installed');
    await io.ctx.openApp(app.id, { path: info.path });
  }
}

function apps(io) {
  const list = io.ctx.apps().filter((a) => !a.hidden).sort((a, b) => a.id.localeCompare(b.id));
  const width = Math.max(...list.map((a) => a.id.length));
  for (const a of list) {
    io.out.link(a.id, { app: a.id }, 'terminal-command');
    io.out.write(`${' '.repeat(width - a.id.length + 2)}${a.description || a.name}\n`);
  }
}

// ---------------------------------------------------------------- shared bits for numbered lists

/** "3" is a number from the last listing; anything else is part of a title. */
function pick(items, ref, listed, kind, order) {
  if (/^\d+$/.test(ref)) {
    const ids = listed || order(items).map((i) => i.id);
    const item = items.find((i) => i.id === ids[Number(ref) - 1]);
    if (!item) throw new CmdError(`there is no ${kind} number ${ref} (see '${kind} list')`);
    return item;
  }
  const q = ref.toLowerCase();
  const title = (i) => (i.title || '').toLowerCase();
  let hits = items.filter((i) => title(i) === q);
  if (!hits.length) hits = items.filter((i) => title(i).includes(q));
  if (hits.length > 1 && kind === 'task' && hits.some((i) => !i.done)) hits = hits.filter((i) => !i.done);
  if (!hits.length) throw new CmdError(`no ${kind} matches '${ref}'`);
  if (hits.length > 1) throw new CmdError(`'${ref}' matches ${hits.length} ${kind}s: ${hits.slice(0, 4).map((i) => i.title).join(', ')} (use the number from '${kind} list')`);
  return hits[0];
}

/** Several numbers ("task done 1 3") or one title made of the words. */
const refs = (words) => (words.every((w) => /^\d+$/.test(w)) ? words : [words.join(' ')]);

// ---------------------------------------------------------------- tasks (the shared `tasks` collection)

const openOrder = (list) => [...list].sort((a, b) => (a.done === b.done ? 0 : a.done ? 1 : -1)
  || (a.done ? (b.doneAt || 0) - (a.doneAt || 0) : 0)
  || `${a.due || '9999'} ${a.time || '99'}`.localeCompare(`${b.due || '9999'} ${b.time || '99'}`)
  || (b.priority || 0) - (a.priority || 0) || (a.order || a.createdAt) - (b.order || b.createdAt));

function dueText(task) {
  const today = fmt.iso();
  const tomorrow = fmt.iso(Date.now() + 86_400_000);
  const day = task.due === today ? 'today' : task.due === tomorrow ? 'tomorrow' : fmt.shortDate(new Date(`${task.due}T12:00`));
  return task.time ? `${day} ${task.time}` : day;
}

function writeTask(io, task) {
  io.out.write(`[${task.done ? 'x' : ' '}] `);
  io.out.link(task.title || '(untitled)', { app: 'tasks', args: { id: task.id, collection: 'tasks' } }, 'terminal-item');
  if (task.due) {
    io.out.write('  ');
    const late = !task.done && task.due < fmt.iso();
    io.out.span(`due ${dueText(task)}`, late ? 'terminal-late' : 'terminal-muted');
  }
  if (task.priority) io.out.span(`  ${'!'.repeat(task.priority)}`, 'terminal-late');
  if (task.repeat) io.out.span(`  (${task.repeat})`, 'terminal-muted');
  for (const tag of task.tags || []) io.out.span(`  #${tag}`, 'terminal-file');
  if (task.list) io.out.span(`  @${task.list}`, 'terminal-muted');
  io.out.write('\n');
}

async function remind(io, task) {
  if (!task.due || !task.time) return;
  const at = new Date(`${task.due}T${task.time}`).getTime();
  if (!(at > Date.now())) return;
  // Same id and wording as the Tasks app, which then leaves it as it is.
  await io.ctx.reminders.set(`task:${task.id}`, {
    app: 'tasks', at, title: task.title.slice(0, 140), body: task.list ? `Due at ${fmt.time(at)} · ${task.list}` : `Due at ${fmt.time(at)}`, args: { id: task.id },
  }).catch(() => {});
}

async function addTask(io, words) {
  const text = (words.join(' ') || io.stdin || '').replace(/\s+/g, ' ').trim();
  if (!text) throw new CmdError('usage: task add Water the ferns tomorrow 9am #garden', 2);
  // The Tasks app's own reading of dates, "!high", "#tags" and "@lists".
  let parsed = {};
  try {
    parsed = (await import('/apps/tasks/nlp.js')).parseQuickAdd(text) || {};
  } catch { /* without it the words are simply the title */ }
  const task = await io.ctx.db('tasks').create({
    title: parsed.title || text, notes: '', done: false, doneAt: null, due: parsed.due || '', time: parsed.time || '',
    priority: parsed.priority || 0, list: parsed.list || '', tags: parsed.tags || [], subtasks: [], repeat: parsed.repeat || null,
    ...(parsed.every > 1 && { every: parsed.every }), ...(parsed.weekdays && { weekdays: true }), ...(parsed.monthDay && { monthDay: parsed.monthDay }),
    order: Date.now(),
  });
  await remind(io, task);
  io.out.write('Added ');
  writeTask(io, task);
}

async function setDone(io, task, done, all) {
  const db = io.ctx.db('tasks');
  const patch = { done, doneAt: done ? Date.now() : null };
  const child = task.spawned && all.find((t) => t.id === task.spawned);
  let next = null;
  if (done && task.repeat && !child) {
    try {
      const { nextOccurrence, normalize, iso } = await import('/apps/tasks/model.js');
      next = await db.create({ ...nextOccurrence(normalize(task), iso()), id: `r${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`, order: task.order });
      patch.spawned = next.id;
    } catch (e) {
      io.err(`task: could not schedule the next repeat: ${e.message}`);
    }
  } else if (!done && child && !child.done && child.updatedAt === child.createdAt) {
    await db.remove(child.id); // the untouched next repeat would be a twin
    await io.ctx.reminders.remove(`task:${child.id}`).catch(() => {});
    patch.spawned = null;
  }
  const saved = await db.update(task.id, patch);
  if (done) await io.ctx.reminders.remove(`task:${task.id}`).catch(() => {});
  else await remind(io, saved);
  io.out.write(done ? 'Done  ' : 'Reopened  ');
  writeTask(io, saved);
  if (next) {
    await remind(io, next);
    io.out.write(`Next one: ${dueText(next)}\n`);
  }
}

async function task(io) {
  const [verb = 'list', ...words] = io.args;
  if (verb === 'add' || verb === 'new') return addTask(io, words);
  const all = await io.ctx.db('tasks').list();
  if (verb === 'list' || verb === 'ls') {
    const showDone = words.includes('--done') || words.includes('-d');
    const showAll = words.includes('--all') || words.includes('-a');
    const list = openOrder(all.filter((t) => showAll || !!t.done === showDone));
    io.term.listed.task = list.map((t) => t.id);
    if (!list.length) return void io.out.write(showDone ? 'No finished tasks yet.\n' : "Nothing to do. Add one with: task add Water the ferns tomorrow\n");
    list.forEach((t, i) => {
      io.out.write(`${String(i + 1).padStart(3)}. `);
      writeTask(io, t);
    });
    return;
  }
  if (verb === 'done' || verb === 'undone') {
    if (!words.length) throw new CmdError(`usage: task ${verb} number (from 'task list') or words from the title`, 2);
    const done = verb === 'done';
    for (const ref of refs(words)) {
      const hit = pick(all, ref, io.term.listed.task, 'task', openOrder);
      if (!!hit.done === done) {
        io.out.write(`“${hit.title}” is already ${done ? 'done' : 'open'}.\n`);
        continue;
      }
      await setDone(io, hit, done, all);
    }
    return;
  }
  throw new CmdError(`unknown command '${verb}' (add, list, done, undone)`, 2);
}

// ---------------------------------------------------------------- notes (the shared `notes` collection)

const noteTime = (n) => n.editedAt || n.updatedAt || n.createdAt;
const noteOrder = (list) => [...list].sort((a, b) => noteTime(b) - noteTime(a));

async function note(io) {
  const [verb = 'list', ...words] = io.args;
  const db = io.ctx.db('notes');
  const openLink = (doc, text) => io.out.link(text, { app: 'notes', args: { id: doc.id, collection: 'notes' } }, 'terminal-item');
  if (verb === 'new' || verb === 'add') {
    const at = words.indexOf('-m');
    const title = (at < 0 ? words : words.slice(0, at)).join(' ').trim() || 'Untitled note';
    const body = at < 0 ? (io.stdin || '').replace(/\n$/, '') : words.slice(at + 1).join(' ');
    const doc = await db.create({ title, body, pinned: false, trashed: false, trashedAt: null, history: [] });
    io.out.write('Created note ');
    openLink(doc, title);
    io.out.write('\n');
    return;
  }
  const notes = (await db.list()).filter((n) => !n.trashed);
  if (verb === 'list' || verb === 'ls') {
    const list = noteOrder(notes);
    io.term.listed.note = list.map((n) => n.id);
    if (!list.length) return void io.out.write('No notes yet. Make one with: note new Shopping -m "bread, apples"\n');
    list.forEach((n, i) => {
      io.out.write(`${String(i + 1).padStart(3)}. `);
      openLink(n, n.title || '(untitled)');
      io.out.span(`  ${fmt.ago(noteTime(n))}`, 'terminal-muted');
      io.out.write('\n');
    });
    return;
  }
  if (!['show', 'cat', 'open', 'append'].includes(verb)) throw new CmdError(`unknown command '${verb}' (new, list, show, append, open)`, 2);
  if (!words.length) throw new CmdError(`usage: note ${verb} number (from 'note list') or words from the title`, 2);
  if (verb === 'append') {
    const doc = pick(notes, words[0], io.term.listed.note, 'note', noteOrder);
    const text = words.slice(1).join(' ') || lines(io.stdin || '').join('\n');
    if (!text) throw new CmdError('usage: note append number text...', 2);
    const body = doc.body ? `${doc.body.replace(/\n$/, '')}\n${text}` : text;
    await db.update(doc.id, { body, editedAt: Date.now() });
    io.out.write('Added to ');
    openLink(doc, doc.title || '(untitled)');
    io.out.write('\n');
    return;
  }
  const doc = pick(notes, words.join(' '), io.term.listed.note, 'note', noteOrder);
  if (verb === 'open') await io.ctx.openApp('notes', { id: doc.id, collection: 'notes' });
  else io.out.write(doc.body ? `${doc.body.replace(/\n$/, '')}\n` : '');
}

// ---------------------------------------------------------------- reminders and notifications

const whenText = (at) => {
  const day = fmt.iso(at) === fmt.iso() ? '' : `${fmt.shortDate(at)} `;
  const minutes = Math.round((at - Date.now()) / 60_000);
  const away = at - Date.now() < 60_000 ? `in ${Math.max(0, Math.round((at - Date.now()) / 1000))} s` : minutes < 90 ? `in ${minutes} min` : minutes < 2880 ? `in ${Math.round(minutes / 60)} h` : `in ${Math.round(minutes / 1440)} days`;
  return `${day}${fmt.time(at)} (${away})`;
};

/** Set here, so they can be cancelled here; the others follow their task or event. */
const ours = (r) => !r.app || r.app === 'terminal';

async function remindCmd(io) {
  const [verb] = io.args;
  if (!verb || verb === 'list') {
    const list = (await io.ctx.reminders.list()).sort((a, b) => a.at - b.at);
    const mine = list.filter(ours);
    io.term.listed.reminder = mine.map((r) => r.id);
    if (!list.length) return void io.out.write('No reminders waiting. Try: remind 10m stretch your legs\n');
    for (const r of list) {
      const number = mine.indexOf(r) + 1;
      io.out.write(`${number ? `${String(number).padStart(3)}.` : '  - '} ${whenText(r.at)}  ${r.title}`);
      if (r.repeat) io.out.span(`  (${r.repeat})`, 'terminal-muted');
      if (!number) io.out.span(`  (from ${r.app}; change it there)`, 'terminal-muted');
      io.out.write('\n');
    }
    return;
  }
  if (verb === 'cancel' || verb === 'rm') {
    const mine = (await io.ctx.reminders.list()).filter(ours).sort((a, b) => a.at - b.at);
    const ids = io.term.listed.reminder || mine.map((r) => r.id);
    const hit = mine.find((r) => r.id === ids[Number(io.args[1]) - 1]);
    if (!hit) throw new CmdError("usage: remind cancel number (from 'remind list')");
    await io.ctx.reminders.remove(hit.id);
    io.out.write(`Cancelled: ${hit.title}\n`);
    return;
  }
  // The time may be one word ("10m") or a few ("in 10 minutes"): take the longest that reads as a time.
  for (let n = Math.min(4, io.args.length); n > 0; n--) {
    const at = parseWhen(io.args.slice(0, n).join(' '));
    if (at === null) continue;
    const message = io.args.slice(n).join(' ').trim() || (io.stdin || '').trim();
    if (!message) throw new CmdError('what should I remind you about? remind 10m stretch your legs', 2);
    await io.ctx.reminders.set(`term:${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`, { at, title: message.slice(0, 140), body: 'Reminder set in Terminal' });
    io.out.write(`I will remind you at ${whenText(at)}: ${message}\n`);
    return;
  }
  throw new CmdError(`I can't read the time '${verb}' (try 10m, 2h, 17:30 or "tomorrow 9am")`, 2);
}

async function notify(io) {
  const { opts, rest } = flags(io.args, { value: 't' });
  const message = rest.join(' ').trim() || (io.stdin || '').trim();
  const title = opts.t || message;
  if (!title) throw new CmdError('usage: notify [-t title] message', 2);
  await io.ctx.notify(title, opts.t ? message : 'Sent from Terminal');
  io.out.write('Notification sent.\n');
}

export const appCommands = { open, edit, nano: edit, vim: edit, vi: edit, apps, task, note, remind: remindCmd, notify };
