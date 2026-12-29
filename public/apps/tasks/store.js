// Data: live tasks and lists, optimistic edits, undo, repeats and reminders.
import { useState, useEffect, useRef, useMemo, useCollection, fmt } from '@os/ui';
import { normalize, listKey, nextOccurrence, dueMoment, iso, LIST_COLORS } from './model.js';

const newId = (prefix) => `${prefix}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
const RID = 'task:';

/** What the server should be holding for a task's reminder, or null. */
function reminderFor(t) {
  if (t.done || !t.due || !t.time || t.remindBefore === -1) return null;
  const moment = dueMoment(t);
  const before = Number(t.remindBefore) || 0;
  const at = moment - before * 60_000;
  const when = before >= 1440 ? `Due tomorrow at ${fmt.time(moment)}` : `Due at ${fmt.time(moment)}`;
  // The server trims long text; trimming here keeps the comparison below honest.
  return { at, title: (t.title.trim() || 'Untitled task').slice(0, 140), body: t.list ? `${when} · ${t.list}` : when, args: { id: t.id } };
}

export function useStore(ctx) {
  const [docs, col] = useCollection(ctx, 'tasks');
  const [listDocs, listCol] = useCollection(ctx, 'tasklists');
  const [rev, setRev] = useState(0);
  const [clock24, setClock24] = useState(ctx.settings.get('clock24', true));
  useEffect(() => ctx.settings.subscribe(() => setClock24(ctx.settings.get('clock24', true))), []);

  const s = useRef({
    overlay: new Map(), // id -> fields changed here but not yet confirmed
    queued: new Map(), // id -> fields still to send
    chain: Promise.resolve(),
    timer: null,
    cache: new WeakMap(),
    undo: [],
  }).current;
  const bump = () => setRev((r) => r + 1);

  const tasks = useMemo(() => docs && docs.map((d) => {
    const mine = s.overlay.get(d.id);
    if (mine) return normalize({ ...d, ...mine });
    let n = s.cache.get(d);
    if (!n) s.cache.set(d, (n = normalize(d)));
    return n;
  }), [docs, rev]);
  const tasksRef = useRef(tasks);
  tasksRef.current = tasks;
  const docsRef = useRef(docs);
  docsRef.current = docs;

  /** The newest value of a task, including edits made a moment ago. */
  const get = (id) => {
    const d = docsRef.current?.find((x) => x.id === id);
    return d ? normalize({ ...d, ...s.overlay.get(id) }) : null;
  };

  // ---------------------------------------------------------------- saving

  /** Server calls run one after another, so a create never overtakes an edit. */
  const enqueue = (job) => (s.chain = s.chain.then(job).catch((e) => ctx.toast('Could not save: ' + e.message)));

  function flush() {
    clearTimeout(s.timer);
    if (!s.queued.size) return s.chain;
    const jobs = [...s.queued];
    s.queued = new Map();
    return enqueue(async () => {
      for (const [id, fields] of jobs) {
        try {
          await col.update(id, fields);
        } catch (e) {
          if (e.status === 404) { s.overlay.delete(id); continue; }
          s.queued.set(id, { ...fields, ...s.queued.get(id) });
          clearTimeout(s.timer);
          s.timer = setTimeout(flush, 5000);
          throw e;
        }
        const mine = s.overlay.get(id);
        if (!mine) continue;
        for (const key of Object.keys(fields)) if (mine[key] === fields[key]) delete mine[key];
        if (!Object.keys(mine).length) s.overlay.delete(id);
      }
      bump();
    });
  }

  /** Changes show at once; `delay` batches keystrokes. */
  function patch(id, fields, delay = 0) {
    s.overlay.set(id, { ...s.overlay.get(id), ...fields });
    s.queued.set(id, { ...s.queued.get(id), ...fields });
    bump();
    clearTimeout(s.timer);
    if (!delay) return flush();
    s.timer = setTimeout(flush, delay);
    return s.chain;
  }

  const reconcile = useRef(() => {});
  useEffect(() => {
    // A page that is going away cannot wait its turn: send what is left at once.
    const leave = () => {
      clearTimeout(s.timer);
      for (const [id, fields] of s.queued) col.update(id, fields).catch(() => {});
      s.queued = new Map();
      reconcile.current();
    };
    const off = ctx.onClose(() => {
      reconcile.current(); // a task ticked just before closing must not still ring
      return flush();
    });
    addEventListener('pagehide', leave);
    return () => { off(); removeEventListener('pagehide', leave); flush(); };
  }, []);

  // ---------------------------------------------------------------- undo

  /** Shows a message with an Undo button; Ctrl+Z does the same. */
  function undoable(message, run) {
    const entry = { used: false, message };
    entry.run = () => {
      if (entry.used) return;
      entry.used = true;
      run();
    };
    s.undo.push(entry);
    if (s.undo.length > 50) s.undo.shift();
    ctx.toast(message, { action: 'Undo', onAction: entry.run });
  }
  function undoLast() {
    let entry = s.undo.pop();
    while (entry?.used) entry = s.undo.pop();
    if (!entry) return void ctx.toast('Nothing to undo.');
    entry.run();
    ctx.toast(`Undone: ${entry.message}`);
  }

  // ---------------------------------------------------------------- tasks

  function create(fields) {
    const doc = {
      title: '', notes: '', done: false, doneAt: null, due: '', time: '', priority: 0, list: '', tags: [], subtasks: [], repeat: null,
      order: Date.now(), addedAt: Date.now(), ...fields, id: fields.id || newId('t'),
    };
    if (doc.list) ensureList(doc.list);
    enqueue(() => col.create(doc));
    return doc.id;
  }

  /** Writes documents back exactly as they were (used to undo a delete). */
  const recreate = (saved) => enqueue(async () => {
    for (const { createdAt, updatedAt, ...doc } of saved) await col.put(doc.id, doc);
  });

  function remove(ids, { quiet = false } = {}) {
    const saved = ids.map((id) => ({ ...docsRef.current?.find((d) => d.id === id), ...s.overlay.get(id) })).filter((d) => d.id);
    if (!saved.length) return;
    flush();
    for (const d of saved) s.overlay.delete(d.id);
    enqueue(async () => { for (const d of saved) await col.remove(d.id).catch((e) => { if (e.status !== 404) throw e; }); });
    const one = saved.length === 1 ? `Deleted “${saved[0].title || 'Untitled task'}”` : `Deleted ${saved.length} tasks`;
    if (!quiet) undoable(one, () => recreate(saved));
  }

  /** Completes (or reopens) tasks. A repeating task leaves its next occurrence behind. */
  function setDone(ids, done, { quiet = false } = {}) {
    const changed = ids.map(get).filter((t) => t && t.done !== done);
    if (!changed.length) return [];
    const spawned = [];
    const undo = [];
    for (const t of changed) {
      const before = { done: t.done, doneAt: t.doneAt, spawned: t.spawned ?? null };
      const fields = { done, doneAt: done ? Date.now() : null };
      const child = before.spawned && get(before.spawned);
      let made = null;
      let dropped = null;
      if (done && t.repeat && !child) {
        const next = { ...nextOccurrence(t, iso()), id: newId('r'), order: t.order };
        fields.spawned = made = next.id;
        spawned.push(next);
        enqueue(() => col.create(next));
      } else if (!done && child && !child.done && child.updatedAt === child.createdAt) {
        // Reopening: the untouched next occurrence would be a twin.
        fields.spawned = null;
        dropped = docsRef.current.find((d) => d.id === before.spawned);
        enqueue(() => col.remove(before.spawned).catch(() => {}));
      }
      patch(t.id, fields);
      undo.push({ id: t.id, before, made, dropped });
    }
    if (!quiet) {
      const what = changed.length === 1 ? `“${changed[0].title || 'Untitled task'}”` : `${changed.length} tasks`;
      const again = spawned.length === 1 ? `. Next one: ${fmt.shortDate(new Date(spawned[0].due + 'T00:00'))}` : '';
      undoable(done ? `Completed ${what}${again}` : `Reopened ${what}`, () => {
        for (const { id, before, made, dropped } of undo) {
          if (made) enqueue(() => col.remove(made).catch(() => {}));
          if (dropped) recreate([dropped]);
          patch(id, made || dropped ? before : { done: before.done, doneAt: before.doneAt });
        }
      });
    }
    return spawned;
  }

  /** The same change for many tasks, e.g. priority or due date, with Undo. */
  function edit(ids, change, message) {
    const before = [];
    for (const t of ids.map(get).filter(Boolean)) {
      const fields = typeof change === 'function' ? change(t) : change;
      before.push({ id: t.id, fields: Object.fromEntries(Object.keys(fields).map((k) => [k, t[k] ?? null])) });
      patch(t.id, fields);
    }
    if (message && before.length) undoable(message, () => before.forEach((b) => patch(b.id, b.fields)));
  }

  // ---------------------------------------------------------------- lists

  /** Saved lists first (in their order), then any name only tasks know about. */
  const lists = useMemo(() => {
    const out = new Map();
    for (const l of [...(listDocs || [])].sort((a, b) => (a.order ?? a.createdAt) - (b.order ?? b.createdAt))) {
      const key = listKey(l.name);
      if (key && !out.has(key)) out.set(key, { id: l.id, name: l.name.trim(), color: l.color || LIST_COLORS[out.size % LIST_COLORS.length] });
    }
    for (const t of tasks || []) {
      const key = listKey(t.list);
      if (key && !out.has(key)) out.set(key, { id: null, name: t.list, color: LIST_COLORS[out.size % LIST_COLORS.length] });
    }
    return [...out.values()];
  }, [listDocs, tasks]);
  const listsRef = useRef(lists);
  listsRef.current = lists;
  const pendingLists = useRef(new Set()).current;

  const findList = (name) => listsRef.current.find((l) => listKey(l.name) === listKey(name));

  function ensureList(name) {
    const key = listKey(name);
    if (!key || findList(name)?.id || pendingLists.has(key)) return;
    pendingLists.add(key);
    const color = findList(name)?.color || LIST_COLORS[listsRef.current.length % LIST_COLORS.length];
    enqueue(() => listCol.create({ name: name.trim(), color, order: Date.now() }).finally(() => pendingLists.delete(key)));
  }

  const tasksIn = (name) => (tasksRef.current || []).filter((t) => listKey(t.list) === listKey(name));

  /** Every saved record under this name (two windows can each have made one). */
  const records = (name) => (listDocs || []).filter((l) => listKey(l.name) === listKey(name));

  function renameList(from, to) {
    const list = findList(from);
    const [first, ...twins] = records(from).sort((a, b) => (a.id === list?.id ? -1 : b.id === list?.id ? 1 : 0));
    if (first) enqueue(() => listCol.update(first.id, { name: to }));
    else enqueue(() => listCol.create({ name: to, color: list?.color, order: Date.now() }));
    for (const l of twins) enqueue(() => listCol.remove(l.id).catch(() => {}));
    for (const t of tasksIn(from)) patch(t.id, { list: to });
  }

  function recolorList(name, color) {
    const list = findList(name);
    if (list?.id) enqueue(() => listCol.update(list.id, { color }));
    else enqueue(() => listCol.create({ name, color, order: Date.now() }));
  }

  /** Removes the list; its tasks move to the Inbox. */
  function deleteList(name) {
    const list = findList(name);
    const moved = tasksIn(name).map((t) => ({ id: t.id, list: t.list }));
    for (const t of moved) patch(t.id, { list: '' });
    const doc = (listDocs || []).find((l) => l.id === list?.id);
    const doomed = records(name);
    enqueue(async () => { for (const l of doomed) await listCol.remove(l.id).catch(() => {}); });
    undoable(`Deleted the list “${name}”`, () => {
      if (doc) enqueue(() => listCol.put(doc.id, { name: doc.name, color: doc.color, order: doc.order }));
      for (const t of moved) patch(t.id, { list: t.list });
    });
  }

  // ---------------------------------------------------------------- reminders

  const known = useRef(null);
  const [remindersReady, setReady] = useState(false);
  useEffect(() => {
    ctx.reminders.list()
      .then((all) => { known.current = new Map(all.filter((r) => r.id.startsWith(RID)).map((r) => [r.id, r])); setReady(true); })
      .catch(() => {});
  }, []);

  /** Makes the server's reminders match the tasks: one rule for every way a task can change. */
  reconcile.current = () => {
    const list = tasksRef.current;
    if (!list || !known.current) return;
    const now = Date.now();
    const seen = new Set();
    const drop = (rid) => { known.current.delete(rid); ctx.reminders.remove(rid).catch(() => {}); };
    for (const t of list) {
      const rid = RID + t.id;
      seen.add(rid);
      // What is not yet on screen (a change still being sent) counts too.
      const mine = s.overlay.get(t.id);
      const want = reminderFor(mine ? normalize({ ...t, ...mine }) : t);
      const have = known.current.get(rid);
      if (!want) { if (have) drop(rid); continue; }
      if (have && have.at === want.at && have.title === want.title && have.body === want.body) continue;
      if (want.at > now) {
        known.current.set(rid, want);
        ctx.reminders.set(rid, want).catch((e) => console.warn(e.message));
      } else if (have && have.at !== want.at) drop(rid);
    }
    for (const rid of [...known.current.keys()]) if (!seen.has(rid)) drop(rid);
  };

  useEffect(() => {
    if (!tasks || !remindersReady) return;
    const timer = setTimeout(() => reconcile.current(), 300);
    return () => clearTimeout(timer);
  }, [tasks, remindersReady, clock24]);

  return {
    tasks, lists, ready: !!docs && !!listDocs, get, patch, flush, create, remove, setDone, edit, undoable, undoLast,
    ensureList, renameList, recolorList, deleteList, findList, tasksIn,
  };
}
