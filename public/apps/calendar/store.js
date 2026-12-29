// Live data (events, tasks, contacts), every change with Undo, repeating tasks, and the reminders on the server.
import { useEffect, useRef, useMemo, useCollection } from '@os/ui';
import { normalize, plannedReminders } from './model.js';
import { diffDays, toISO } from './dates.js';

export const newId = () => `e${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
const clean = ({ id, createdAt, updatedAt, ...doc }) => doc;

export function useCalendarStore(ctx) {
  const [eventDocs, eventCol] = useCollection(ctx, 'events');
  const [taskDocs, taskCol] = useCollection(ctx, 'tasks');
  const [contacts] = useCollection(ctx, 'contacts');
  const events = useMemo(() => eventDocs && eventDocs.map(normalize).filter(Boolean), [eventDocs]);

  const s = useRef({ latest: new Map(), chain: Promise.resolve(), undo: [], silenced: new Map() }).current;
  useMemo(() => { if (eventDocs) s.latest = new Map(eventDocs.map((d) => [d.id, d])); }, [eventDocs]);

  /** Server writes happen one after another, in the order they were asked for. */
  const queue = (job) => {
    const done = s.chain.then(job);
    s.chain = done.catch((e) => ctx.toast('Could not save: ' + e.message));
    return done.then(() => true, () => false);
  };

  async function write(plan) {
    for (const { id, after } of plan) {
      if (after) s.latest.set(id, await eventCol.put(id, clean(after)));
      else {
        await eventCol.remove(id).catch((e) => { if (e.status !== 404) throw e; });
        s.latest.delete(id);
      }
    }
  }

  /** Remembers how to take a change back (Ctrl+Z); unless quiet, also offers Undo in a toast. */
  function offerUndo(message, run, quiet) {
    const entry = { used: false };
    entry.run = () => {
      if (entry.used) return;
      entry.used = true;
      run();
    };
    s.undo.push(entry);
    if (s.undo.length > 40) s.undo.shift();
    if (!quiet) ctx.toast(message, { action: 'Undo', onAction: entry.run });
  }

  function undoLast() {
    let entry = s.undo.pop();
    while (entry?.used) entry = s.undo.pop();
    if (!entry) return void ctx.toast('Nothing to undo.');
    entry.run();
    ctx.toast('Undone.');
  }

  /** Applies a plan from model.js ([{ id, after }]) as one step that can be undone. */
  function apply(plan, message, { quiet = false } = {}) {
    return queue(async () => {
      const before = plan.map(({ id }) => ({ id, after: s.latest.get(id) || null }));
      await write(plan);
      offerUndo(message, () => queue(() => write(before)), quiet);
    });
  }

  /**
   * The Tasks app keeps a reminder per task on the server. A change made here must not leave it ringing
   * for a finished task or on the old day, even while Tasks is closed.
   */
  async function taskReminder(taskId, change) {
    const rid = `task:${taskId}`;
    try {
      const r = (await ctx.reminders.list()).find((x) => x.id === rid);
      if (change.done === true && r) {
        s.silenced.set(taskId, r);
        await ctx.reminders.remove(rid);
      } else if (change.done === false && !r) {
        const old = s.silenced.get(taskId);
        if (old && old.at > Date.now()) await ctx.reminders.set(rid, old);
      } else if (change.days && r) {
        const at = new Date(r.at);
        at.setDate(at.getDate() + change.days);
        if (at.getTime() > Date.now()) await ctx.reminders.set(rid, { ...r, at: at.getTime() });
        else await ctx.reminders.remove(rid);
      }
    } catch (e) { console.warn('Task reminder:', e.message); }
  }

  /** Ticks or unticks a task. A repeating task leaves its next occurrence, as the Tasks app does. */
  async function toggleTask(task) {
    const done = !task.done;
    const fields = { done, doneAt: done ? Date.now() : null };
    let made = null;
    let dropped = null;
    const existing = task.spawned ? (taskDocs || []).find((t) => t.id === task.spawned) : null;
    try {
      if (done && task.repeat && !existing) {
        const tasks = await import('/apps/tasks/model.js').catch(() => null);
        if (tasks?.nextOccurrence && tasks?.normalize) {
          const next = { ...tasks.nextOccurrence(tasks.normalize(task), toISO(Date.now())), id: `r${newId()}`, order: task.order };
          await taskCol.create(next);
          fields.spawned = made = next.id;
        }
      } else if (!done && existing && !existing.done && existing.updatedAt === existing.createdAt) {
        await taskCol.remove(existing.id); // the untouched next one would now be a twin
        dropped = existing;
        fields.spawned = null;
      }
      await taskCol.update(task.id, fields);
    } catch (e) {
      return void ctx.toast('Could not save: ' + e.message);
    }
    await taskReminder(task.id, { done });
    offerUndo(done ? `Completed “${task.title || 'Untitled task'}”` : `Reopened “${task.title || 'Untitled task'}”`, async () => {
      try {
        if (made) await taskCol.remove(made).catch(() => {});
        if (dropped) await taskCol.put(dropped.id, clean(dropped));
        await taskCol.update(task.id, { done: task.done, doneAt: task.doneAt ?? null, spawned: task.spawned ?? null });
        await taskReminder(task.id, { done: !!task.done });
      } catch (e) { ctx.toast('Could not undo: ' + e.message); }
    });
  }

  /** A task dragged to another day gets that due date. */
  async function moveTask(task, due, message) {
    const move = async (from, to) => {
      await taskCol.update(task.id, { due: to });
      await taskReminder(task.id, { days: diffDays(to, from) });
    };
    try { await move(task.due, due); } catch (e) { return void ctx.toast('Could not save: ' + e.message); }
    offerUndo(message, () => move(due, task.due).catch((e) => ctx.toast('Could not undo: ' + e.message)));
  }

  return { events, tasks: taskDocs, contacts, apply, undoLast, toggleTask, moveTask };
}

/**
 * Keeps the server's reminders matching the events: whenever they change, when one rings, and now and then.
 * The server rings them even with the calendar closed.
 */
export function useReminders(ctx, events) {
  const s = useRef({ chain: Promise.resolve(), timer: null, events: null }).current;
  s.events = events;

  async function sync() {
    const list = s.events;
    if (!list) return;
    const now = Date.now();
    const want = plannedReminders(list, now, ctx.settings.get('clock24', true));
    const have = (await ctx.reminders.list()).filter((r) => r.app === 'calendar' && r.id.startsWith('cal-'));
    const byId = new Map(list.map((e) => [e.id, e]));
    for (const r of have) {
      if (want.has(r.id)) continue;
      const event = byId.get(r.id.slice(4).replace(/\.\d{4}-\d{2}-\d{2}$/, ''));
      // One that is due this very second still has to ring, unless its event is gone or wants no reminder.
      if (event && event.remind !== null && r.at <= now + 1500) continue;
      await ctx.reminders.remove(r.id);
    }
    for (const [id, w] of want) {
      const old = have.find((r) => r.id === id);
      if (!old || old.at !== w.at || (old.repeat || null) !== w.repeat || old.title !== w.title || old.body !== w.body) await ctx.reminders.set(id, w);
    }
  }
  const run = () => { s.chain = s.chain.then(sync).catch((e) => console.warn('Reminders:', e.message)); };
  const soon = (ms = 150) => { clearTimeout(s.timer); s.timer = setTimeout(run, ms); };

  useEffect(() => { if (events) soon(); }, [events]);
  useEffect(() => {
    const offs = [
      ctx.on('notify', (ev) => { if (ev.notification?.app === 'calendar') soon(1200); }),
      ctx.settings.subscribe(() => soon()),
    ];
    const timer = setInterval(run, 5 * 60_000);
    return () => {
      offs.forEach((off) => off());
      clearInterval(timer);
      if (s.timer) { clearTimeout(s.timer); run(); }
    };
  }, []);
}
