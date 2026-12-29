// Tasks: quick add in plain words, smart views, lists and tags, a list and a board, and a full detail pane.
import {
  html, render, useState, useEffect, useRef, useMemo, useLayoutEffect, usePref, Button, IconButton, Icon, EmptyState, SearchBox, Segmented, cls,
} from '@os/ui';
import { useStore } from './store.js';
import {
  groupTasks, daySummary, inView, doneInView, isOverdue, matchesQuery, normalize, placeAt, iso, hhmm, addDays, nextMonday, listKey,
  SORTS, LIST_COLORS, isDate, longDay,
} from './model.js';
import { readChecklist, toMarkdown } from './transfer.js';
import { WeekChart, askDate } from './extras.js';
import { Sidebar, Summary } from './sidebar.js';
import { ListView } from './list.js';
import { Board, boardColumns } from './board.js';
import { Detail, cleanTag } from './detail.js';
import { QuickAdd } from './quickadd.js';
import { parseQuickAdd } from './nlp.js';
import { useWidth, PRIORITY_NAMES } from './parts.js';
import { showHelp } from './help.js';

const VIEW_NAMES = { today: 'Today', upcoming: 'Upcoming', overdue: 'Overdue', all: 'All', done: 'Done', inbox: 'Inbox' };
const COLOR_NAMES = ['Moss', 'Lake', 'Amber', 'Berry', 'Violet', 'Clay', 'Teal', 'Straw'];
const EMPTY = {
  today: ['sun', 'Nothing due today', 'Add a task above and it is due today.'],
  upcoming: ['calendar', 'Nothing coming up', 'Try “Call Sam friday 10:00” above.'],
  overdue: ['check-circle', 'Nothing overdue', 'You are all caught up.'],
  all: ['list-checks', 'No open tasks', 'Type one above and press Enter.'],
  done: ['check-circle', 'Nothing completed yet', 'Tasks you tick off are kept here.'],
  inbox: ['inbox', 'The Inbox is empty', 'Tasks without a list land here.'],
  list: ['inbox', 'Nothing open in this list', 'Add a task above and it joins this list.'],
};

function useClock() {
  const read = () => `${iso()} ${hhmm()}`;
  const [now, setNow] = useState(read);
  useEffect(() => { const t = setInterval(() => setNow(read()), 5000); return () => clearInterval(t); }, []);
  const [today, time] = now.split(' ');
  return { today, time };
}

function Tasks({ ctx }) {
  const store = useStore(ctx);
  const { tasks, lists } = store;
  const { today, time } = useClock();
  const [view, setView] = usePref(ctx, 'view', 'today');
  const [layout, setLayout] = usePref(ctx, 'layout', 'list');
  const [boardBy, setBoardBy] = usePref(ctx, 'boardBy', 'priority');
  const [sort, setSort] = usePref(ctx, 'sort', 'manual');
  const [shut, setShut] = usePref(ctx, 'completedShut', { today: false, list: true });
  const [tag, setTag] = useState(null);
  const [query, setQuery] = useState('');
  const [openId, setOpenId] = useState(null);
  const [cursor, setCursor] = useState(null);
  const [selected, setSelected] = useState(() => new Set());
  const [selecting, setSelecting] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const [dragging, setDragging] = useState(null);
  const [flash, setFlash] = useState(null);
  const [argTick, setArgTick] = useState(0);
  const [focusTick, setFocusTick] = useState(0); // asks for the title field, even of the task already open
  const root = useRef();
  const quickInput = useRef();
  const searchInput = useRef();
  const dragIds = useRef(null);
  const anchor = useRef(null);
  const wantTitle = useRef(false);
  const lastOpen = useRef(null);
  const pendingOpen = useRef(null);
  const focused = useRef({ id: null, index: 0 }); // the row that last had the keyboard
  const hadFocus = useRef(false);
  const lastClick = useRef({ id: null, at: 0 });
  const live = useRef({});
  const width = useWidth(root);
  const narrow = width < 680; // the sidebar becomes a drawer
  const medium = width < 980; // the detail pane floats over the tasks
  const mainRef = useRef();
  const compact = useWidth(mainRef) < 720; // toolbar buttons lose their words

  // ---------------------------------------------------------------- what is on screen

  const viewName = view.startsWith('list:') ? store.findList(view.slice(5))?.name || view.slice(5) : VIEW_NAMES[view] || 'All';
  const isList = view.startsWith('list:') || view === 'inbox';
  const colorOf = (name) => store.findList(name)?.color || 'var(--muted)';

  const groups = useMemo(() => (tasks ? groupTasks(tasks, { view, today, time, sort, lists: lists.map((l) => l.name), query, tag }) : []),
    [tasks, view, today, time, sort, lists, query, tag]);
  const columns = useMemo(() => (tasks && layout === 'board' ? boardColumns(tasks, { view, by: boardBy, lists, today, time, sort, query, tag, showDone: true }) : null),
    [tasks, layout, view, boardBy, lists, today, time, sort, query, tag]);
  const shutKey = view === 'today' ? 'today' : 'list';
  const collapsed = shut[shutKey] && !query ? ['completed'] : [];
  const visibleIds = useMemo(() => (columns ? columns : groups.filter((g) => !(g.collapsible && collapsed.includes(g.key)))).flatMap((g) => g.tasks.map((t) => t.id)),
    [groups, columns, collapsed.length]);
  const current = cursor && visibleIds.includes(cursor) ? cursor : visibleIds[0] || null;

  const counts = useMemo(() => {
    const out = { today: 0, upcoming: 0, overdue: 0, all: 0, done: 0, inbox: 0 };
    for (const t of tasks || []) {
      for (const v of Object.keys(out)) if (inView(t, v, today, time)) out[v]++;
    }
    return out;
  }, [tasks, today, time]);
  const listCounts = useMemo(() => {
    const out = new Map();
    for (const t of tasks || []) if (!t.done && t.list) out.set(listKey(t.list), (out.get(listKey(t.list)) || 0) + 1);
    return out;
  }, [tasks]);
  const tags = useMemo(() => {
    const out = new Map();
    for (const t of tasks || []) for (const x of t.tags) out.set(x, (out.get(x) || 0) + (t.done ? 0 : 1));
    return [...out].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }, [tasks]);
  const tagNames = useMemo(() => tags.map(([name]) => name), [tags]);
  const summary = useMemo(() => daySummary(tasks || [], today, time), [tasks, today, time]);

  const openTask = openId ? tasks?.find((t) => t.id === openId) : null;
  if (openTask) lastOpen.current = openTask;
  const gone = !!openId && !!tasks && !openTask && lastOpen.current?.id === openId;
  const shownTask = openTask || (gone ? lastOpen.current : null);

  // ---------------------------------------------------------------- focus and selection

  const rowEl = (id) => root.current?.querySelector(`[data-task="${CSS.escape(id)}"]`);
  // Focus moves at once, so the very next keystroke is not lost; a row that is still to be drawn gets it a frame later.
  const focusRow = (id) => {
    const el = id && rowEl(id);
    if (el) return el.focus();
    ctx.window.el.focus({ preventScroll: true });
    if (id) requestAnimationFrame(() => { if (document.activeElement === ctx.window.el) rowEl(id)?.focus(); });
  };
  const clearSelection = () => { setSelected(new Set()); setSelecting(false); };

  const toggleSelect = (id) => {
    anchor.current = id;
    setSelected((old) => {
      const next = new Set(old);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  };
  const selectRange = (to) => {
    const a = visibleIds.indexOf(anchor.current ?? current);
    const b = visibleIds.indexOf(to);
    if (a < 0 || b < 0) return toggleSelect(to);
    setSelected(new Set(visibleIds.slice(Math.min(a, b), Math.max(a, b) + 1)));
  };

  const open = (id, focus) => {
    setOpenId(id);
    setCursor(id);
    ctx.remember({ id });
    if (focus === 'title') { wantTitle.current = true; setFocusTick((n) => n + 1); }
  };
  const closeDetail = () => {
    store.flush();
    setOpenId(null);
    ctx.remember({});
    focusRow(openId);
  };

  /** Where the cursor goes when `ids` leave the list. */
  const neighbour = (ids) => {
    const from = visibleIds.indexOf(ids.includes(current) ? current : ids[0]);
    return visibleIds.slice(from + 1).find((x) => !ids.includes(x)) || visibleIds.slice(0, Math.max(0, from)).reverse().find((x) => !ids.includes(x)) || null;
  };

  // ---------------------------------------------------------------- actions

  const setDone = (ids, done) => {
    // With the task open in the pane, keys keep acting on it; otherwise the cursor moves on.
    if (done && ids.includes(current) && !ids.includes(openId)) {
      const next = neighbour(ids);
      if (next) { setCursor(next); if (document.activeElement?.closest('[data-task]')) focusRow(next); }
    }
    store.setDone(ids, done);
    if (ids.length > 1) clearSelection();
  };
  const toggle = (id) => { const t = store.get(id); if (t) setDone([id], !t.done); };

  const remove = (ids) => {
    const next = neighbour(ids);
    if (ids.includes(openId)) { setOpenId(null); ctx.remember({}); }
    store.remove(ids);
    clearSelection();
    setCursor(next);
    focusRow(next);
  };

  const plural = (ids) => (ids.length === 1 ? `“${store.get(ids[0])?.title || 'Untitled task'}”` : `${ids.length} tasks`);
  const setDue = (ids, due) => store.edit(ids, due ? { due } : { due: '', time: '', repeat: null },
    due ? `Moved ${plural(ids)} to ${due === today ? 'today' : due === addDays(today, 1) ? 'tomorrow' : due}` : `Removed the date from ${plural(ids)}`);
  const setPriority = (ids, priority) => store.edit(ids, { priority }, ids.length > 1 ? `${PRIORITY_NAMES[priority]} for ${plural(ids)}` : null);
  const moveTo = (ids, list) => {
    if (list) store.ensureList(list);
    store.edit(ids, { list }, `Moved ${plural(ids)} to ${list || 'Inbox'}`);
  };
  const addTagTo = (ids, name) => store.edit(ids, (t) => ({ tags: t.tags.includes(name) ? t.tags : [...t.tags, name] }), `Tagged ${plural(ids)} #${name}`);

  const askTag = async (ids) => {
    const value = await ctx.prompt('Tag name', { title: ids.length === 1 ? 'Add a tag' : `Tag ${ids.length} tasks`, ok: 'Add tag' });
    const name = value && cleanTag(value);
    if (name) addTagTo(ids, tagNames.find((t) => t.toLowerCase() === name.toLowerCase()) || name);
  };

  const duplicate = (id) => {
    const t = store.get(id);
    if (!t) return;
    const { id: _, createdAt, updatedAt, spawned, ...rest } = t;
    const copy = store.create({ ...rest, title: `${t.title || 'Untitled task'} (copy)`, done: false, doneAt: null, order: t.order + 0.001, addedAt: Date.now(), subtasks: t.subtasks.map((s) => ({ ...s })) });
    open(copy);
    setFlash(copy);
  };

  const subtaskToTask = (parent, sub) => {
    const made = store.create({ title: sub.title || 'Untitled task', done: sub.done, doneAt: sub.done ? Date.now() : null, list: parent.list, tags: [...parent.tags], due: parent.due, priority: parent.priority });
    ctx.toast(`“${sub.title || 'Subtask'}” is now its own task`, { action: 'Open', onAction: () => open(made) });
  };

  const newList = async (then) => {
    const value = (await ctx.prompt('List name', { title: 'New list', ok: 'Create' }))?.trim().slice(0, 40);
    if (!value) return;
    if (listKey(value) === 'inbox') return then ? then('') : setView('inbox');
    const name = store.findList(value)?.name || value;
    store.ensureList(name);
    if (then) then(name);
    else { setView('list:' + name); setDrawer(false); }
  };

  const renameList = async (list) => {
    const name = (await ctx.prompt('List name', { title: `Rename “${list.name}”`, value: list.name, ok: 'Rename' }))?.trim().slice(0, 40);
    if (!name || name === list.name) return;
    if (listKey(name) === 'inbox' || (listKey(name) !== listKey(list.name) && store.findList(name))) return void ctx.toast(`There is already a list called “${name}”.`);
    store.renameList(list.name, name);
    if (listKey(view.slice(5)) === listKey(list.name) && view.startsWith('list:')) setView('list:' + name);
  };

  const deleteList = async (list) => {
    const n = store.tasksIn(list.name).length;
    if (n && !(await ctx.confirm(`Its ${n === 1 ? 'task moves' : `${n} tasks move`} to the Inbox. Nothing else is deleted.`, { title: `Delete the list “${list.name}”?`, ok: 'Delete list', danger: true }))) return;
    store.deleteList(list.name);
    if (view.startsWith('list:') && listKey(view.slice(5)) === listKey(list.name)) setView('inbox');
  };

  const listMenu = (e, list) => ctx.contextMenu(e, [
    { label: 'Rename list…', icon: 'pencil', onClick: () => renameList(list) },
    'separator',
    ...LIST_COLORS.map((color, i) => ({ label: COLOR_NAMES[i], color, checked: list.color === color, onClick: () => store.recolorList(list.name, color) })),
    'separator',
    { label: 'Delete list', icon: 'trash-2', danger: true, onClick: () => deleteList(list) },
  ]);

  const tagged = (name) => (tasks || []).filter((t) => t.tags.includes(name)).map((t) => t.id);
  const renameTag = async (old) => {
    const value = await ctx.prompt('Tag name', { title: `Rename #${old}`, value: old, ok: 'Rename' });
    const name = value && cleanTag(value);
    if (!name || name === old) return;
    store.edit(tagged(old), (t) => ({ tags: [...new Set(t.tags.map((x) => (x === old ? name : x)))] }), `Renamed #${old} to #${name}`);
    if (tag === old) setTag(name);
  };
  const tagMenu = (e, name) => ctx.contextMenu(e, [
    { label: `Show only #${name}`, icon: 'filter', onClick: () => setTag(name) },
    { label: 'Rename tag…', icon: 'pencil', onClick: () => renameTag(name) },
    'separator',
    { label: 'Remove from all tasks', icon: 'trash-2', danger: true, onClick: () => { store.edit(tagged(name), (t) => ({ tags: t.tags.filter((x) => x !== name) }), `Removed #${name}`); if (tag === name) setTag(null); } },
  ]);

  const listItems = (ids) => [
    { label: 'Inbox', icon: 'inbox', onClick: () => moveTo(ids, '') },
    ...lists.map((l) => ({ label: l.name, color: l.color, onClick: () => moveTo(ids, l.name) })),
    'separator',
    { label: 'New list…', icon: 'plus', onClick: () => newList((name) => moveTo(ids, name)) },
  ];
  const dueItems = (ids) => [
    { label: 'Due today', icon: 'sun', hint: 'T', onClick: () => setDue(ids, today) },
    { label: 'Due tomorrow', icon: 'sunset', hint: 'M', onClick: () => setDue(ids, addDays(today, 1)) },
    { label: 'Due next week', icon: 'calendar', onClick: () => setDue(ids, nextMonday(today)) },
    { label: 'Pick a date…', icon: 'calendar', onClick: () => pickDate(ids) },
    { label: 'Remove date', icon: 'x', disabled: !ids.some((id) => store.get(id)?.due), onClick: () => setDue(ids, '') },
  ];
  const priorityItems = (ids) => [3, 2, 1, 0].map((p) => ({ label: PRIORITY_NAMES[p], checked: ids.every((id) => store.get(id)?.priority === p), hint: String(p), onClick: () => setPriority(ids, p) }));

  const taskItems = (ids, at) => {
    const found = ids.map(store.get).filter(Boolean);
    const one = found.length === 1 && found[0];
    const allDone = found.every((t) => t.done);
    return [
      one && { label: 'Open details', icon: 'panel-right', hint: 'Enter', onClick: () => open(one.id, 'title') },
      { label: allDone ? 'Mark not done' : 'Complete', icon: allDone ? 'undo-2' : 'check-circle', hint: 'Space', onClick: () => setDone(ids, !allDone) },
      'separator', ...dueItems(ids),
      'separator', ...priorityItems(ids),
      'separator',
      { label: 'Move to list…', icon: 'inbox', onClick: () => ctx.contextMenu(at, listItems(ids)) },
      { label: 'Add tag…', icon: 'tag', onClick: () => askTag(ids) },
      one && { label: 'Duplicate', icon: 'copy', onClick: () => duplicate(one.id) },
      'separator',
      { label: found.length > 1 ? `Delete ${found.length} tasks` : 'Delete', icon: 'trash-2', hint: 'Del', danger: true, onClick: () => remove(ids) },
    ];
  };

  const menu = (e, id) => {
    e.preventDefault();
    e.stopPropagation();
    const ids = selected.has(id) && selected.size > 1 ? [...selected] : [id];
    if (!selected.has(id)) setSelected(new Set());
    setCursor(id);
    const r = e.currentTarget.getBoundingClientRect();
    const at = { x: e.clientX || r.left + 20, y: e.clientY || r.bottom };
    ctx.contextMenu(at, taskItems(ids, at));
  };

  // ---------------------------------------------------------------- adding

  const defaults = {
    due: view === 'today' ? today : view === 'upcoming' ? addDays(today, 1) : '',
    list: view.startsWith('list:') ? viewName : '',
    tag,
  };

  const add = (fields) => {
    const id = store.create(fields);
    setCursor(id);
    setFlash(id);
    const t = normalize({ ...fields, id, done: false });
    const shown = query.trim() ? matchesQuery(t, query) : inView(t, view, today, time) && (!tag || t.tags.includes(tag));
    if (shown) return;
    const to = t.due ? (t.due <= today ? 'today' : 'upcoming') : t.list ? 'list:' + t.list : 'inbox';
    ctx.toast(`Added “${t.title}” to ${VIEW_NAMES[to] || t.list}`, {
      action: 'Show',
      onAction: () => { setView(to); setTag(null); setQuery(''); open(id); setFlash(id); },
    });
  };

  const addToColumn = (column, text) => {
    const p = parseQuickAdd(text, { lists: lists.map((l) => l.name) });
    const due = p.due || defaults.due;
    add({
      title: p.title || text.trim(), due, time: due ? p.time : '', repeat: p.repeat, every: p.every, weekdays: p.weekdays,
      priority: p.priority || column.patch.priority || 0,
      list: p.list || column.patch.list || defaults.list,
      tags: defaults.tag && !p.tags.includes(defaults.tag) ? [...p.tags, defaults.tag] : p.tags,
    });
  };

  /** Many lines at once (a paste or a file): each is read like a quick add. */
  const addMany = async (lines, { fromFile } = {}) => {
    if (lines.length > 30 && !(await ctx.confirm(`${lines.length} tasks will be added.`, { title: 'Add them all?', ok: `Add ${lines.length} tasks` }))) return;
    const names = lists.map((l) => l.name);
    const now = Date.now();
    const made = lines.map((line, i) => {
      const p = parseQuickAdd(line.text, { lists: names });
      const due = p.due || (fromFile ? '' : defaults.due);
      return store.create({
        title: p.title || line.text, due, time: due ? p.time : '', priority: p.priority, repeat: p.repeat, every: p.every, weekdays: p.weekdays,
        list: p.list || (fromFile ? '' : defaults.list), tags: !fromFile && defaults.tag && !p.tags.includes(defaults.tag) ? [...p.tags, defaults.tag] : p.tags,
        notes: line.notes, done: line.done, doneAt: line.done ? now : null, order: now + i, addedAt: now + i,
        subtasks: line.subtasks.map((s, k) => ({ id: `s${now.toString(36)}${i}-${k}`, title: s.title, done: s.done })),
      });
    });
    setCursor(made[0]);
    store.undoable(`Added ${made.length} ${made.length === 1 ? 'task' : 'tasks'}`, () => store.remove(made, { quiet: true }));
  };

  const importFile = async () => {
    const path = await ctx.pickFile({ extensions: ['.md', '.txt'] });
    if (!path) return;
    try {
      const lines = readChecklist(await ctx.fs.readText(path));
      if (!lines.length) return void ctx.toast(`${ctx.paths.basename(path)} has no lines to add.`);
      await addMany(lines, { fromFile: true });
    } catch (e) {
      ctx.toast('Could not read the file: ' + e.message);
    }
  };

  /** What is on screen now, as a checklist. */
  const shownTasks = () => visibleIds.map(store.get).filter(Boolean);
  const exportFile = async () => {
    const chosen = selected.size ? [...selected].map(store.get).filter(Boolean) : shownTasks();
    if (!chosen.length) return void ctx.toast('There is nothing here to save.');
    const name = (query ? 'Search' : viewName).replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'Tasks';
    const path = await ctx.saveFile({ defaultName: `${name} tasks.md`, extensions: ['.md'], folder: '/Documents' });
    if (!path) return;
    try {
      await ctx.fs.write(path, toMarkdown(chosen, `${name} · ${longDay(today)}`));
      ctx.toast(`Saved ${chosen.length} ${chosen.length === 1 ? 'task' : 'tasks'} to ${path}`, { action: 'Open', onAction: () => ctx.openPath(path) });
    } catch (e) {
      ctx.toast('Could not save: ' + e.message);
    }
  };
  const copyText = async () => {
    const chosen = selected.size ? [...selected].map(store.get).filter(Boolean) : shownTasks();
    try {
      await navigator.clipboard.writeText(toMarkdown(chosen, viewName));
      ctx.toast(`Copied ${chosen.length} ${chosen.length === 1 ? 'task' : 'tasks'} as a checklist`);
    } catch {
      ctx.toast('The browser would not allow copying.');
    }
  };
  const moreMenu = (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    ctx.contextMenu({ x: r.right - 230, y: r.bottom + 4 }, [
      { label: 'Add tasks from a file…', icon: 'upload', onClick: importFile },
      { label: 'Save these tasks to Files…', icon: 'save', onClick: exportFile },
      { label: 'Copy as a checklist', icon: 'clipboard', onClick: copyText },
      'separator',
      { label: 'Quick add and keys', icon: 'help-circle', hint: '?', onClick: () => showHelp(ctx) },
    ]);
  };

  const overdueIds = () => (tasks || []).filter((t) => isOverdue(t, today, time) && t.due < today).map((t) => t.id);
  const catchUp = () => setDue(overdueIds(), today);
  const pickDate = async (ids) => {
    const value = await askDate(ctx, store.get(ids[0])?.due || today);
    if (isDate(value)) setDue(ids, value);
  };

  // ---------------------------------------------------------------- drag and drop

  const dragStart = (e, id) => {
    const ids = selected.has(id) ? visibleIds.filter((x) => selected.has(x)) : [id];
    dragIds.current = ids;
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', ids.map((x) => store.get(x)?.title || '').join('\n'));
    // Changing the page during dragstart would cancel the drag.
    setTimeout(() => { if (dragIds.current) setDragging(ids); });
  };
  const dragEnd = () => { dragIds.current = null; setDragging(null); };
  const takeDrag = () => { const ids = dragIds.current; dragEnd(); return ids; };

  /** Puts the dragged tasks at `index` of a section or column. */
  const dropInto = (target, index) => {
    const ids = takeDrag();
    if (!ids) return;
    if (target.done) return setDone(ids, true);
    const moving = ids.map(store.get).filter(Boolean);
    const reopen = moving.filter((t) => t.done).map((t) => t.id);
    if (reopen.length) store.setDone(reopen, false, { quiet: true });
    const inside = new Set(target.tasks.map((t) => t.id));
    const arriving = moving.filter((t) => !inside.has(t.id));
    if (arriving.length && !target.patch) return;
    if (!arriving.length && sort !== 'manual') {
      return void ctx.toast('Sort by “My order” to arrange tasks by hand.', { action: 'Use my order', onAction: () => setSort('manual') });
    }
    const rest = target.tasks.filter((t) => !ids.includes(t.id));
    const at = target.tasks.slice(0, index).filter((t) => !ids.includes(t.id)).length;
    const orders = new Map((sort === 'manual' ? placeAt(rest, moving, at) : []).map((o) => [o.id, o.order]));
    const changes = new Map();
    for (const id of new Set([...orders.keys(), ...arriving.map((t) => t.id)])) {
      changes.set(id, { ...(orders.has(id) ? { order: orders.get(id) } : {}), ...(arriving.some((t) => t.id === id) ? target.patch : {}) });
    }
    if (arriving.length && target.patch.list) store.ensureList(target.patch.list);
    const where = target.label || viewName;
    store.edit([...changes.keys()], (t) => changes.get(t.id), arriving.length ? `Moved ${plural(arriving.map((t) => t.id))} to ${where}` : null);
    setCursor(ids[0]);
  };

  // ---------------------------------------------------------------- keyboard

  const move = (delta, extend) => {
    if (!visibleIds.length) return;
    // The first arrow press from nowhere lands on the current row rather than stepping past it.
    const i = visibleIds.indexOf(current);
    const step = document.activeElement?.closest('[data-task]') || openId ? delta : 0;
    const next = visibleIds[Math.max(0, Math.min(visibleIds.length - 1, i < 0 ? 0 : i + step))];
    if (extend) {
      if (!selected.size) anchor.current = current;
      selectRange(next);
    }
    setCursor(next);
    focusRow(next);
    if (openId && !extend) open(next);
  };
  const moveColumn = (delta) => {
    const col = columns.findIndex((c) => c.tasks.some((t) => t.id === current));
    for (let i = col + delta; i >= 0 && i < columns.length; i += delta) {
      if (!columns[i].tasks.length) continue;
      const row = columns[col].tasks.findIndex((t) => t.id === current);
      const next = columns[i].tasks[Math.min(row, columns[i].tasks.length - 1)].id;
      setCursor(next);
      focusRow(next);
      if (openId) open(next);
      return;
    }
  };

  const onKey = (e) => {
    if (e.defaultPrevented || document.querySelector('.modal-back, .menu')) return;
    const target = e.target;
    const typing = target.closest?.('input:not([type="checkbox"]), textarea, select, [contenteditable="true"]');
    const mod = e.ctrlKey || e.metaKey;
    const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    const done = () => { e.preventDefault(); e.stopPropagation(); };

    if (key === 'Escape') {
      if (typing) focusRow(openId || current); // the words stay where they are
      else if (selected.size || selecting) clearSelection();
      else if (drawer) setDrawer(false);
      else if (openId) closeDetail();
      else if (query) setQuery('');
      else if (tag) setTag(null);
      else return;
      return done();
    }
    if (mod && !e.altKey && key === 'f') { done(); return searchInput.current?.focus(); }
    if (typing || e.altKey) return;
    // Space and Enter on a focused button press that button.
    if ((key === ' ' || key === 'Enter') && target.closest?.('button, a, summary')) return;

    // Keys change only a task you can see is chosen: the selection, the focused row, or the open one.
    const onRow = target.closest?.('[data-task]')?.dataset.task;
    const chosen = onRow || openId;
    const ids = selected.size ? [...selected] : chosen ? [chosen] : [];
    if (mod) {
      if (key === 'a') { done(); setSelected(new Set(visibleIds)); }
      else if (key === 'z' && !e.shiftKey) { done(); store.undoLast(); }
      return;
    }
    const actions = {
      n: () => {
        setSelected(new Set());
        if (view === 'done') setView('today'); // Done has no add line
        setTimeout(() => quickInput.current?.focus());
      },
      '/': () => searchInput.current?.focus(),
      '?': () => showHelp(ctx),
      ArrowDown: () => move(1, e.shiftKey),
      ArrowUp: () => move(-1, e.shiftKey),
      Home: () => move(-visibleIds.length, e.shiftKey),
      End: () => move(visibleIds.length, e.shiftKey),
      ArrowRight: () => (columns ? moveColumn(1) : chosen && open(chosen)),
      ArrowLeft: () => (columns ? moveColumn(-1) : openId && closeDetail()),
      ' ': () => ids.length && setDone(ids, !ids.every((id) => store.get(id)?.done)),
      Delete: () => ids.length && remove(ids),
      Backspace: () => ids.length && remove(ids),
      Enter: () => chosen && open(chosen, 'title'),
      e: () => chosen && open(chosen, 'title'),
      x: () => chosen && toggleSelect(chosen),
      t: () => ids.length && setDue(ids, today),
      m: () => ids.length && setDue(ids, addDays(today, 1)),
      0: () => ids.length && setPriority(ids, 0),
      1: () => ids.length && setPriority(ids, 1),
      2: () => ids.length && setPriority(ids, 2),
      3: () => ids.length && setPriority(ids, 3),
    };
    if (!Object.hasOwn(actions, key)) return;
    done();
    actions[key]();
  };
  live.current.onKey = onKey;

  useEffect(() => {
    const el = ctx.window.el;
    const handler = (e) => live.current.onKey(e);
    el.addEventListener('keydown', handler);
    return () => el.removeEventListener('keydown', handler);
  }, []);

  // ---------------------------------------------------------------- arriving from elsewhere

  const reveal = (t) => {
    const inSight = !query && (!tag || t.tags.includes(tag)) && (inView(t, view, today, time) || doneInView(t, view, today));
    if (!inSight) {
      setView(t.done ? 'done' : t.due && t.due <= today ? 'today' : 'all');
      setTag(null);
      setQuery('');
    } else if (t.done && view !== 'done') setShut({ ...shut, [shutKey]: false });
    setDrawer(false);
    open(t.id);
    setFlash(t.id);
  };

  const openArgs = (a) => {
    if (!a?.id || (a.collection && a.collection !== 'tasks')) return;
    pendingOpen.current = a.id;
    setArgTick((n) => n + 1);
  };
  useEffect(() => { openArgs(ctx.args); return ctx.onArgs(openArgs); }, []);
  useEffect(() => {
    const id = pendingOpen.current;
    if (!id || !tasks) return;
    const found = tasks.find((t) => t.id === id);
    if (found) { pendingOpen.current = null; reveal(found); return; }
    ctx.db('tasks').get(id).catch(() => {
      if (pendingOpen.current !== id) return;
      pendingOpen.current = null;
      ctx.toast('That task no longer exists.');
      ctx.remember({});
    });
  }, [tasks, argTick]);

  // ---------------------------------------------------------------- effects

  useEffect(() => ctx.setTitle(viewName), [viewName]);
  useEffect(() => { setSelected(new Set()); anchor.current = null; }, [view, layout, tag, query]);
  useEffect(() => { if (tag && tasks && !tagNames.includes(tag)) setTag(null); }, [tagNames]);
  useEffect(() => {
    if (!flash) return;
    const scroll = setTimeout(() => rowEl(flash)?.scrollIntoView({ block: 'nearest' }), 60);
    const t = setTimeout(() => setFlash(null), 1700);
    return () => { clearTimeout(scroll); clearTimeout(t); };
  }, [flash]);
  useEffect(() => setFlash(null), [layout]);

  // A list deleted in another window leaves its view.
  const seenList = useRef(null);
  useEffect(() => {
    if (!view.startsWith('list:')) return void (seenList.current = null);
    const key = listKey(view.slice(5));
    if (store.findList(view.slice(5))) seenList.current = key;
    else if (seenList.current === key) setView('all');
  }, [view, lists]);

  useLayoutEffect(() => {
    if (!wantTitle.current) return;
    const el = root.current.querySelector('.tasks-dtitle');
    if (!el) return;
    wantTitle.current = false;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  }, [openId, shownTask?.id, focusTick]);

  // A row that moved or vanished must not take the keyboard with it.
  useLayoutEffect(() => {
    if (!hadFocus.current || document.activeElement !== document.body || !ctx.window.isFocused()) return;
    const { id, index } = focused.current;
    let el = id && rowEl(id);
    // The row left this view: take the one that moved into its place, unless the pane still shows it.
    if (id && !el && id !== openId) {
      const next = visibleIds[Math.min(index, visibleIds.length - 1)];
      el = next && rowEl(next);
      if (el) setCursor(next);
    }
    if (el) el.focus({ preventScroll: true });
    else ctx.window.el.focus({ preventScroll: true });
  });

  // ---------------------------------------------------------------- render

  const ui = {
    today, time, selected, selecting, openId, flash, cursor: current, colorOf,
    click: (e, id) => {
      // Opening the pane moves the rows, so the second click of a double-click may land on another one.
      if (e.detail > 1 && Date.now() - lastClick.current.at < 700) return;
      lastClick.current = { id, at: Date.now() };
      setCursor(id);
      if (e.ctrlKey || e.metaKey) {
        // Ctrl-click after a plain click selects both, as in a file manager.
        if (!selected.size && openId !== id && visibleIds.includes(openId)) { anchor.current = id; return setSelected(new Set([openId, id])); }
        return toggleSelect(id);
      }
      if (e.shiftKey) return selectRange(id);
      if (selecting) return toggleSelect(id);
      setSelected(new Set());
      anchor.current = id;
      open(id);
    },
    open, menu, toggle, toggleSelect, dragStart, dragEnd,
  };

  const showView = (v) => { setView(v); setDrawer(false); setQuery(''); };
  const sidebar = html`<${Sidebar} view=${view} counts=${counts} lists=${lists} listCounts=${listCounts} tags=${tags} tag=${tag} summary=${summary}
    drag=${!!dragging} onView=${showView} onTag=${(t) => { setTag(t); setDrawer(false); }} onNewList=${() => newList()} onListMenu=${listMenu} onTagMenu=${tagMenu}
    onDropList=${(name) => { const ids = takeDrag(); if (ids) moveTo(ids, name); }} onDropView=${() => { const ids = takeDrag(); if (ids) setDue(ids, today); }} />`;

  const cleared = view === 'today' && summary.done > 0 && !tag && !query;
  const [emptyIcon, emptyTitle, emptyHint] = cleared ? ['sprout', 'All done for today', `${summary.done} finished. Nicely done.`]
    : EMPTY[isList && view !== 'inbox' ? 'list' : view] || EMPTY.all;
  const late = view === 'overdue' && !query ? overdueIds() : [];
  const nothing = tasks && !columns && !groups.some((g) => g.key !== 'completed');
  const doneCount = counts.done;
  const n = selected.size;
  const sortName = SORTS.find((s) => s.value === sort)?.label || SORTS[0].label;
  const sortMenu = (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    ctx.contextMenu({ x: r.left, y: r.bottom + 4 }, SORTS.map((s) => ({ label: s.label, checked: sort === s.value, onClick: () => setSort(s.value) })));
  };

  return html`<div ref=${root} class=${cls('app', 'tasks', narrow && 'tasks-narrow', medium && 'tasks-medium', columns && 'tasks-boardmode')}
    onFocusIn=${(e) => {
      hadFocus.current = true;
      const id = e.target.closest('[data-task]')?.dataset.task || null;
      focused.current = { id, index: id ? visibleIds.indexOf(id) : 0 };
    }}>
    <div class="app-row">
      ${(!narrow || drawer) && sidebar}
      ${narrow && drawer && html`<div class="tasks-shade" onClick=${() => setDrawer(false)}></div>`}
      <div class="tasks-main" ref=${mainRef}>
        <div class=${cls('toolbar', 'tasks-top', (narrow || tag || columns) && 'wraps')}>
          ${narrow && html`<${IconButton} icon="panel-left" title="Views and lists" active=${drawer} onClick=${() => setDrawer((d) => !d)} />`}
          <h2 class="title ellipsis">${query ? 'Search' : viewName}</h2>
          ${tag && html`<button type="button" class="chip tasks-filterchip" title="Stop filtering by this tag" onClick=${() => setTag(null)}>#${tag} ×</button>`}
          <span class="spacer"></span>
          <${SearchBox} value=${query} onInput=${setQuery} placeholder="Search tasks" inputRef=${searchInput} />
          ${columns && html`<${Segmented} options=${[{ value: 'priority', label: 'By priority', title: 'Columns by priority' }, { value: 'list', label: 'By list', title: 'Columns by list' }]} value=${boardBy} onChange=${setBoardBy} />`}
          ${compact ? html`<${IconButton} icon="arrow-up-down" title=${`Sort: ${sortName}`} onClick=${sortMenu} />`
            : html`<${Button} icon="arrow-up-down" variant="ghost" class="tasks-sort" title=${`Sort: ${sortName}`} aria-label=${`Sort: ${sortName}`} onClick=${sortMenu}>${sortName}<//>`}
          <${Segmented} options=${[{ value: 'list', icon: 'list', label: compact ? '' : 'List', title: 'List view' }, { value: 'board', icon: 'columns-2', label: compact ? '' : 'Board', title: 'Board view' }]}
            value=${layout} onChange=${setLayout} />
          <${IconButton} icon="list-checks" title="Select several tasks" active=${selecting} onClick=${() => { setSelecting((s) => !s); setSelected(new Set()); }} />
          <${IconButton} icon="more-horizontal" title="More: files and help" onClick=${moreMenu} />
        </div>

        ${view !== 'done' && html`<${QuickAdd} lists=${lists} tags=${tagNames} defaults=${defaults} today=${today} inputRef=${quickInput} narrow=${narrow} compact=${compact} onAdd=${add} onMany=${addMany} onHelp=${() => showHelp(ctx)} />`}
        ${view === 'done' && doneCount > 0 && !query && html`<div class="tasks-donebar"><span class="muted grow">${doneCount} completed</span>
          <${Button} small icon="trash-2" onClick=${() => remove((tasks || []).filter((t) => t.done).map((t) => t.id))}>Clear completed<//></div>
          <${WeekChart} tasks=${tasks} today=${today} />`}
        ${late.length > 0 && html`<div class="tasks-donebar"><span class="muted grow">${late.length} from earlier days</span>
          <${Button} small icon="sun" onClick=${catchUp}>Move all to today<//></div>`}

        ${(selecting || n > 0) && html`<div class="tasks-bulk" role="toolbar" aria-label="Selected tasks">
          <strong>${n} selected</strong>
          <${Button} small icon="check-circle" disabled=${!n} onClick=${() => setDone([...selected], ![...selected].every((id) => store.get(id)?.done))}>${n && [...selected].every((id) => store.get(id)?.done) ? 'Reopen' : 'Complete'}<//>
          <${Button} small icon="calendar" disabled=${!n} onClick=${(e) => ctx.contextMenu(e, dueItems([...selected]))}>Date<//>
          <${Button} small icon="flag" disabled=${!n} onClick=${(e) => ctx.contextMenu(e, priorityItems([...selected]))}>Priority<//>
          <${Button} small icon="inbox" disabled=${!n} onClick=${(e) => ctx.contextMenu(e, listItems([...selected]))}>Move<//>
          <${Button} small icon="tag" disabled=${!n} onClick=${() => askTag([...selected])}>Tag<//>
          <${Button} small variant="danger" icon="trash-2" disabled=${!n} onClick=${() => remove([...selected])}>Delete<//>
          <span class="spacer"></span>
          <${Button} small variant="ghost" onClick=${() => setSelected(new Set(visibleIds))}>Select all<//>
          <${IconButton} icon="x" size=${14} title="Clear selection" onClick=${clearSelection} />
        </div>`}

        <div class="tasks-content" onDblClick=${(e) => {
          const { id, at } = lastClick.current;
          if (id && !selecting && Date.now() - at < 700 && !e.target.closest('button, input')) open(id, 'title');
        }}>
          ${!tasks ? html`<div class="muted pad">Loading…</div>`
            : columns ? html`<${Board} columns=${columns} ui=${ui} by=${boardBy} dragging=${!!dragging} onDrop=${dropInto} onAdd=${addToColumn} />`
              : html`
                ${nothing && html`<div class=${cls('tasks-empty', groups.length && 'short')}><${EmptyState} icon=${query ? 'search' : tag ? 'tag' : emptyIcon}
                  title=${query ? 'No tasks match' : tag ? `Nothing here with #${tag}` : emptyTitle} hint=${query ? 'Search looks at titles, notes, tags, lists and subtasks.' : tag ? 'Pick another view, or remove the tag filter.' : emptyHint} /></div>`}
                ${groups.length > 0 && html`<${ListView} groups=${groups} ui=${ui} view=${view} searching=${!!query} collapsed=${collapsed}
                  onCollapse=${() => setShut({ ...shut, [shutKey]: !shut[shutKey] })} dragging=${!!dragging} onDrop=${dropInto}
                  actions=${view === 'today' && !query ? { overdue: { label: 'Move to today', run: catchUp } } : {}} />`}`}
        </div>

        <div class="statusbar tasks-status-bar">
          ${narrow ? html`<${Summary} summary=${summary} size=${26} onOverdue=${() => showView('overdue')} />`
            : html`<span>${counts.all} open</span><span>${summary.done} done today</span><span class="spacer"></span>
              <span class="ellipsis">N new · ↑↓ move · Space done · Enter open · Del delete · ? all keys</span>`}
        </div>
      </div>
      ${shownTask && html`<${Detail} key=${shownTask.id} ctx=${ctx} task=${shownTask} gone=${gone} store=${store} tags=${tagNames} today=${today} time=${time}
        subtaskToTask=${subtaskToTask} newList=${newList} onToggle=${toggle} onDelete=${(id) => remove([id])} onDuplicate=${duplicate}
        onRestore=${(typed) => { const { createdAt, updatedAt, ...doc } = shownTask; store.create({ ...doc, ...typed, order: doc.order }); }}
        onClose=${closeDetail} onMenu=${menu} />`}
    </div>
  </div>`;
}

/** Fields measure themselves when first drawn, so the styles must be in place before that. */
function styles() {
  let link = document.getElementById('css-tasks');
  if (!link) document.head.append((link = Object.assign(document.createElement('link'), { id: 'css-tasks', rel: 'stylesheet', href: '/apps/tasks/style.css' })));
  if (link.sheet) return null;
  return new Promise((resolve) => {
    for (const type of ['load', 'error']) link.addEventListener(type, resolve, { once: true });
    setTimeout(resolve, 2000);
  });
}

export default async function mount(el, ctx) {
  await styles();
  render(html`<${Tasks} ctx=${ctx} />`, el);
  return () => render(null, el);
}
