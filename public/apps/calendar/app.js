// Calendar: month, week, day and agenda views over the shared `events` collection, with due tasks and birthdays.
import { isPhone } from '/core/device.js';
import {
  html, render, useState, useEffect, useRef, useMemo, usePref, Button, IconButton, Icon, Segmented, SearchBox, Switch, cls, downloadBlob,
} from '@os/ui';
import { addDays, addMonths, at, defaultTimes, diffDays, formatTime, isDate, startOfWeek, timeOf, toISO, weekdayOf } from './dates.js';
import { COLOURS, itemsIn, movedValues, normalize, pickFields, planDelete, planEdit, reminderLabel, repeatLabel, searchEvents } from './model.js';
import { parseQuick } from './quickadd.js';
import { parseICS, toICS } from './ics.js';
import { newId, useCalendarStore, useReminders } from './store.js';
import { MonthView, monthWeeks } from './month.js';
import { TimeGrid } from './timegrid.js';
import { Agenda, Results } from './agenda.js';
import { MiniMonth, NextUp } from './mini.js';
import { Editor } from './editor.js';
import { DayPopover, dayName, useSize, weekDates } from './rows.js';

const VIEWS = [
  { value: 'month', label: 'Month', short: 'M' },
  { value: 'week', label: 'Week', short: 'W' },
  { value: 'day', label: 'Day', short: 'D' },
  { value: 'agenda', label: 'Agenda', short: 'A' },
];
const SHORTCUTS = [
  ['← →', 'Previous or next month, week or day'], ['T', 'Today'], ['M W D A', 'Month, week, day, agenda'], ['N', 'New event'],
  ['Q', 'Quick add'], ['/', 'Search events'], ['Enter', 'Open the focused event'], ['Delete', 'Delete the focused event'], ['Ctrl+Z', 'Undo'], ['Esc', 'Close'],
];
const SHORT = { weekday: 'short', day: 'numeric', month: 'short' };

function localeWeekStart() {
  try {
    const locale = new Intl.Locale(navigator.language);
    return (locale.getWeekInfo?.() || locale.weekInfo)?.firstDay === 7 ? 0 : 1;
  } catch { return 1; }
}

/** Did the person change how the series repeats (beyond moving this date)? */
function patternChanged(base, values, occDate) {
  if ((values.repeat || null) !== base.repeat) return true;
  if ((values.every || 1) !== base.every || (values.until || null) !== base.until) return true;
  if (base.repeat !== 'weekly') return false;
  const days = (list, date) => (list.length ? list : [weekdayOf(date)]);
  const delta = diffDays(values.date, occDate);
  const before = days(base.weekdays, base.date).map((d) => (((d + delta) % 7) + 7) % 7).sort().join();
  return before !== [...days(values.weekdays, values.date)].sort().join();
}

function Calendar({ ctx }) {
  const root = useRef();
  const searchInput = useRef();
  const quickInput = useRef();
  const fileInput = useRef();
  const { width } = useSize(root);
  const narrow = width < 780 || isPhone(); // the sidebar becomes a drawer
  const compact = width < 640;

  const [now, setNow] = useState(Date.now());
  const today = toISO(now);
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 15_000); return () => clearInterval(timer); }, []);
  const [clock24, setClock24] = useState(ctx.settings.get('clock24', true));
  useEffect(() => ctx.settings.subscribe(() => setClock24(ctx.settings.get('clock24', true))), []);

  const [view, setView] = usePref(ctx, 'view', 'month');
  const [weekStart, setWeekStart] = usePref(ctx, 'weekStart', localeWeekStart());
  const [showTasks, setShowTasks] = usePref(ctx, 'showTasks', true);
  const [showBirthdays, setShowBirthdays] = usePref(ctx, 'showBirthdays', true);
  const [weekNumbers, setWeekNumbers] = usePref(ctx, 'weekNumbers', false);
  const [defaultRemind, setDefaultRemind] = usePref(ctx, 'remind', 10); // -1 = none

  const [cursor, setCursor] = useState(() => (isDate(ctx.args.date) ? ctx.args.date : toISO(Date.now())));
  const [selected, setSelected] = useState(cursor);
  const [agendaWeeks, setAgendaWeeks] = useState(8);
  const [query, setQuery] = useState('');
  const [quick, setQuick] = useState('');
  const [drawer, setDrawer] = useState(false);
  const [popover, setPopover] = useState(null);
  const [scrollTick, setScrollTick] = useState(0);
  const [session, setSession] = useState(null); // what the editor is editing
  const sessionRef = useRef(null);
  sessionRef.current = session;
  const opened = useRef(null); // the event that was opened last, to give it focus again
  const [pending, setPending] = useState(null); // args waiting for the events to load

  const store = useCalendarStore(ctx);
  const storeRef = useRef(store);
  storeRef.current = store;
  useReminders(ctx, store.events);
  const events = store.events || [];

  // ---------------------------------------------------------------- what is visible

  const rangeOf = (v, date) => {
    if (v === 'month') { const weeks = monthWeeks(date, weekStart); return [weeks[0][0], weeks.at(-1)[6]]; }
    if (v === 'week') { const first = startOfWeek(date, weekStart); return [first, addDays(first, 6)]; }
    if (v === 'day') return [date, date];
    return [date, addDays(date, agendaWeeks * 7 - 1)];
  };
  const [from, to] = rangeOf(view, cursor);
  const data = {
    events,
    tasks: showTasks ? store.tasks || [] : [],
    contacts: showBirthdays ? store.contacts || [] : [],
  };
  const items = useMemo(() => itemsIn(data, from, to), [store.events, store.tasks, store.contacts, showTasks, showBirthdays, from, to]);
  const overdue = view === 'agenda' && cursor === today && showTasks
    ? (store.tasks || []).filter((t) => !t.done && isDate(t.due) && t.due < today).sort((a, b) => a.due.localeCompare(b.due))
      .map((t) => ({ kind: 'task', key: `task:${t.id}`, id: t.id, date: t.due, endDate: t.due, last: t.due, allDay: true, time: t.time, title: t.title || 'Untitled task', done: false, doc: t }))
    : [];
  const results = query.trim() ? searchEvents(events, query, today) : null;

  const title = view === 'month' ? dayName(cursor, { month: compact ? 'short' : 'long', year: 'numeric' })
    : view === 'week' ? new Intl.DateTimeFormat([], { day: 'numeric', month: 'short', year: 'numeric' }).formatRange(new Date(at(from)), new Date(at(to)))
    : view === 'day' ? dayName(cursor, compact ? { weekday: 'short', day: 'numeric', month: 'short' } : { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
    : `From ${dayName(cursor, { day: 'numeric', month: 'short', year: 'numeric' })}`;
  useEffect(() => ctx.setTitle(title), [title]);
  useEffect(() => ctx.remember(cursor === today ? {} : { date: cursor }), [cursor]);
  useEffect(() => setPopover(null), [view, cursor, query]);

  // ---------------------------------------------------------------- moving around

  const goTo = (date) => { setCursor(date); setSelected(date); };
  const focusApp = () => root.current?.focus({ preventScroll: true });
  const step = (dir) => {
    const next = view === 'week' ? addDays(cursor, 7 * dir) : view === 'day' ? addDays(cursor, dir) : addMonths(cursor, dir);
    const [a, b] = rangeOf(view, next);
    // Coming back to the period that holds today, today is selected again.
    const holds = view === 'month' ? next.slice(0, 7) === today.slice(0, 7) : today >= a && today <= b;
    goTo(holds ? today : next);
    setAgendaWeeks(8);
  };
  const goToday = () => { goTo(toISO(Date.now())); setScrollTick((n) => n + 1); setAgendaWeeks(8); };
  const changeView = (v) => { setView(v); setQuery(''); setDrawer(false); };
  const showDay = (date) => { goTo(date); changeView('day'); };
  /** After making or moving something, make sure it can be seen. */
  const reveal = (date) => (date >= from && date <= to ? setSelected(date) : goTo(date));

  // ---------------------------------------------------------------- the editor

  /** Opens the editor on something, asking first if it holds unsaved changes. */
  const openSession = async (next) => {
    const current = sessionRef.current;
    if (current?.isDirty?.()) {
      const ok = await ctx.confirm('The event you are editing has unsaved changes.', { title: 'Discard changes?', ok: 'Discard', danger: true });
      if (!ok) return;
    }
    current?.dropDraft?.();
    setPopover(null);
    setDrawer(false);
    setSession(next && { ...next, key: newId() });
  };
  const closeEditor = () => {
    setSession(null);
    const key = opened.current;
    opened.current = null;
    setTimeout(() => {
      if (document.activeElement !== document.body) return; // something else already has the keys
      const chip = key && [...(root.current?.querySelectorAll('[data-key]') || [])].find((el) => el.dataset.key === key);
      if (chip) chip.focus({ preventScroll: true });
      else focusApp();
    }, 30);
  };

  const valuesAt = (ev, date) => ({ ...pickFields(ev), date, endDate: addDays(date, diffDays(ev.endDate, ev.date)) });
  const editEvent = (ev, date) => {
    opened.current = `${ev.id}@${date}`;
    return openSession({ base: ev, occDate: date, values: valuesAt(ev, date) });
  };

  const reminderFor = (allDay) => (allDay || defaultRemind < 0 ? null : defaultRemind);
  const newEvent = (when) => { opened.current = null; return openSession({
    base: null,
    values: { title: '', location: '', notes: '', color: '', repeat: null, every: 1, weekdays: [], until: null, remind: reminderFor(when.allDay), ...when },
  }); };
  const newOn = (date = selected) => newEvent({ ...defaultTimes(date, Date.now()), allDay: false });
  const newAllDay = (a, b = a) => newEvent({ date: a, endDate: b, start: '', end: '', allDay: true });

  /** For a repeating event: this one, this and the later ones, or all of them? */
  const askScope = (verb, base, occDate, { onlyPattern = false } = {}) => {
    const first = base.date >= occDate;
    return ctx.modal(({ close }) => html`<h3>${verb} a repeating event</h3>
      <p class="muted">“${base.title || 'Event'}” repeats: ${repeatLabel(base).toLowerCase()}.</p>
      <div class="cal-scope">
        ${!onlyPattern && html`<button type="button" class="btn" onClick=${() => close('one')}>Only this one (${dayName(occDate, SHORT)})</button>`}
        ${!first && html`<button type="button" class="btn" onClick=${() => close('following')}>This and all later ones</button>`}
        <button type="button" class="btn" onClick=${() => close('all')}>Every one</button>
      </div>
      <div class="actions"><button type="button" class="btn" onClick=${() => close(null)}>Cancel</button></div>`);
  };

  const saveSession = async (values, unchanged) => {
    const s = sessionRef.current;
    const name = values.title || 'Untitled event';
    if (!s.base) {
      const id = newId();
      const ok = await storeRef.current.apply([{ id, after: { ...values, id, skip: [] } }], `Added “${name}”`, { quiet: true });
      if (ok) { closeEditor(); reveal(values.date); }
      return ok;
    }
    if (unchanged) { closeEditor(); return true; }
    const base = storeRef.current.events.find((e) => e.id === s.base.id) || s.base;
    let scope = 'all';
    if (base.repeat) {
      scope = await askScope('Change', base, s.occDate, { onlyPattern: patternChanged(base, values, s.occDate) });
      if (!scope) return false;
    }
    const ok = await storeRef.current.apply(planEdit(base, s.occDate, values, scope, newId), `Saved “${name}”`, { quiet: true });
    if (ok) { closeEditor(); reveal(values.date); }
    return ok;
  };

  const remove = async (base, occDate) => {
    let scope = 'all';
    if (base.repeat) {
      scope = await askScope('Delete', base, occDate);
      if (!scope) return false;
    }
    const ok = await storeRef.current.apply(planDelete(base, occDate, scope), `Deleted “${base.title || 'Untitled event'}”`);
    setTimeout(focusApp);
    return ok;
  };
  const removeFromEditor = async () => {
    const s = sessionRef.current;
    const base = storeRef.current.events.find((e) => e.id === s.base.id) || s.base;
    if (await remove(base, s.occDate)) { s.dropDraft(); closeEditor(); }
  };

  const duplicate = async (values) => {
    const id = newId();
    const copy = { ...values, id, skip: [] };
    if (!(await storeRef.current.apply([{ id, after: copy }], `Duplicated “${values.title || 'Untitled event'}”`))) return;
    sessionRef.current?.dropDraft?.();
    const ev = normalize(copy);
    setSession({ base: ev, occDate: ev.date, values: valuesAt(ev, ev.date), key: newId() });
  };

  // ---------------------------------------------------------------- acting on items

  const openOther = (appId, id, collection, fallback) => (ctx.apps().some((a) => a.id === appId) ? ctx.openApp(appId, { id, collection }) : ctx.toast(fallback));
  const open = (item) => {
    if (item.kind === 'event') return editEvent(item.ev, item.date);
    if (item.kind === 'task') return openOther('tasks', item.id, 'tasks', `Task: ${item.title}, due ${dayName(item.date)}.`);
    return openOther('contacts', item.id, 'contacts', `${item.title}’s birthday is on ${dayName(item.date)}.`);
  };

  /** Saves a move or resize of one occurrence, asking which ones for a series. */
  const reschedule = async (item, target, message) => {
    const base = item.ev;
    const values = movedValues(base, { from: item.date, ...target });
    let scope = 'all';
    if (base.repeat) {
      scope = await askScope('Move', base, item.date);
      if (!scope) return;
    }
    if (await storeRef.current.apply(planEdit(base, item.date, values, scope, newId), message)) setSelected(target.date);
  };
  const moveDays = (item, days) => {
    const date = addDays(item.date, days);
    const message = `Moved “${item.title || 'Untitled event'}” to ${dayName(date, SHORT)}`;
    if (item.kind === 'task') return store.moveTask(item.doc, date, message);
    return reschedule(item, { date, endDate: addDays(item.endDate, days), start: item.start, end: item.end, allDay: item.allDay }, message);
  };
  const change = (item, r) => {
    const name = item.title || 'Untitled event';
    const resized = r.date === item.date && (r.start === item.start) !== (r.end === item.end && r.endDate === item.endDate);
    const span = `${formatTime(r.start, clock24)} – ${formatTime(r.end, clock24)}`;
    return reschedule(item, { ...r, allDay: false }, resized ? `“${name}” is now ${span}` : `Moved “${name}” to ${dayName(r.date, SHORT)}, ${span}`);
  };

  const recolour = (item, color) => {
    const base = store.events.find((e) => e.id === item.id);
    if (base) store.apply([{ id: base.id, after: { ...base, color } }], `Changed the colour of “${base.title || 'Untitled event'}”`);
  };

  const itemMenu = (e, item) => {
    if (item.kind === 'task') {
      return ctx.contextMenu(e, [
        { label: item.done ? 'Mark not done' : 'Mark done', icon: 'check', onClick: () => store.toggleTask(item.doc) },
        { label: 'Open in Tasks', icon: 'list-checks', onClick: () => open(item) },
      ]);
    }
    if (item.kind === 'birthday') return ctx.contextMenu(e, [{ label: 'Open contact', icon: 'user', onClick: () => open(item) }]);
    return ctx.contextMenu(e, [
      { label: 'Open', icon: 'pencil', onClick: () => open(item) },
      { label: 'Duplicate', icon: 'copy', onClick: () => duplicate(valuesAt(item.ev, item.date)) },
      { label: 'Download as .ics', icon: 'download', onClick: () => downloadBlob(`${(item.title || 'event').replace(/[\\/:*?"<>|]+/g, ' ').trim().slice(0, 60)}.ics`, toICS([item.ev]), 'text/calendar') },
      'separator',
      ...COLOURS.map((c) => ({ label: c.label, checked: item.color === c.value, color: c.value || 'var(--accent)', onClick: () => recolour(item, c.value) })),
      'separator',
      { label: 'Delete', icon: 'trash-2', danger: true, hint: 'Del', onClick: () => remove(item.ev, item.date) },
    ]);
  };
  const dayMenu = (e, date) => ctx.contextMenu(e, [
    { label: 'New event', icon: 'plus', onClick: () => newOn(date) },
    { label: 'New all-day event', icon: 'calendar', onClick: () => newAllDay(date) },
    'separator',
    { label: 'Open day', icon: 'clock', onClick: () => showDay(date) },
    { label: 'Open week', icon: 'columns-2', onClick: () => { goTo(date); changeView('week'); } },
  ]);
  const timeMenu = (e, date, minute) => {
    const start = Math.min(1410, Math.floor(minute / 30) * 30);
    ctx.contextMenu(e, [
      { label: `New event at ${formatTime(timeOf(start), clock24)}`, icon: 'plus', onClick: () => newEvent({ date, endDate: start + 60 >= 1440 ? addDays(date, 1) : date, start: timeOf(start), end: timeOf((start + 60) % 1440), allDay: false }) },
      { label: 'New all-day event', icon: 'calendar', onClick: () => newAllDay(date) },
      view !== 'day' && { label: 'Open day', icon: 'clock', onClick: () => showDay(date) },
    ]);
  };

  const on = {
    open,
    menu: itemMenu,
    remove: (item) => remove(item.ev, item.date),
    toggle: (item) => store.toggleTask(item.doc),
    showDay,
    dayMenu,
    timeMenu,
    moveDays,
    change,
    createDays: (a, b) => { setSelected(a); return a === b ? newOn(a) : newAllDay(a, b); },
    createAllDay: newAllDay,
    createTimed: (r) => newEvent({ ...r, allDay: false }),
    more: (e, date) => {
      const box = root.current.getBoundingClientRect();
      setPopover({ date, x: e.clientX - box.left, y: e.clientY - box.top, height: box.height });
    },
    openResult: (item) => { setQuery(''); goTo(item.date); editEvent(item.ev, item.date); },
  };

  // ---------------------------------------------------------------- quick add

  const parsed = quick.trim() ? parseQuick(quick, { now, date: selected, monthFirst: /^en-US$/i.test(navigator.language) }) : null;
  const parsedRemind = parsed && (parsed.remind !== undefined ? parsed.remind : reminderFor(parsed.allDay));
  const describe = (p) => [
    p.date === p.endDate ? dayName(p.date, SHORT) : `${dayName(p.date, SHORT)} – ${dayName(p.endDate, SHORT)}`,
    p.allDay ? 'all day' : `${formatTime(p.start, clock24)} – ${formatTime(p.end, clock24)}`,
    p.repeat && repeatLabel(normalize({ ...p, id: 'x' })),
    p.until && `until ${dayName(p.until, SHORT)}`,
    p.location && `at ${p.location}`,
    parsedRemind !== null && reminderLabel(parsedRemind, p.allDay).toLowerCase(),
  ].filter(Boolean).join(' · ');

  const adding = useRef('');
  const submitQuick = async (e) => {
    e.preventDefault();
    if (!parsed) return quickInput.current.focus();
    if (adding.current === quick) return; // a second Enter before the box has cleared
    adding.current = quick;
    const text = quick;
    const { title: name, date, endDate, start, end, allDay, location, repeat, every, weekdays, until } = parsed;
    const id = newId();
    const after = { id, title: name || 'New event', date, endDate, start, end, allDay, location, notes: '', color: '', repeat, every, weekdays, until, skip: [], remind: parsedRemind };
    setQuick('');
    const when = allDay ? dayName(date, SHORT) : `${dayName(date, SHORT)}, ${formatTime(start, clock24)}`;
    if (await store.apply([{ id, after }], `Added “${after.title}” on ${when}`)) reveal(date);
    else setQuick(text);
    adding.current = '';
  };

  // ---------------------------------------------------------------- import and export

  const importText = async (source, name) => {
    let found;
    try { found = parseICS(source); } catch (e) { return ctx.alert(e.message, { title: `Could not import ${name}` }); }
    const list = storeRef.current.events || [];
    const known = new Set(list.flatMap((e) => [e.uid, `${e.id}@understory`]).filter(Boolean));
    const fresh = found.events.filter((e) => !e.uid || !known.has(e.uid));
    const already = found.events.length - fresh.length;
    if (!fresh.length) {
      return ctx.alert(found.events.length ? (found.events.length === 1 ? 'The event in this file is already in your calendar.' : `All ${found.events.length} events in this file are already in your calendar.`) : 'This file holds no events.', { title: `Nothing to import from ${name}` });
    }
    const ok = await ctx.modal(({ close }) => html`<h3>Import ${name}</h3>
      <p>${fresh.length} new ${fresh.length === 1 ? 'event' : 'events'}${already ? `, ${already} already in your calendar` : ''}${found.simplified ? `. ${found.simplified} repeat in a way this calendar cannot keep: only the first date is added` : ''}.</p>
      <div class="body cal-import-list">${fresh.slice(0, 100).map((ev) => html`<div class="row"><span class="muted small">${dayName(ev.date, { day: 'numeric', month: 'short', year: 'numeric' })}${ev.allDay ? '' : `, ${formatTime(ev.start, clock24)}`}</span><span class="grow ellipsis">${ev.title || '(No title)'}</span>${ev.repeat && html`<${Icon} name="repeat" size=${12} />`}</div>`)}
        ${fresh.length > 100 && html`<p class="muted">and ${fresh.length - 100} more</p>`}</div>
      <div class="actions"><button type="button" class="btn" onClick=${() => close(false)}>Cancel</button><button type="button" class="btn btn-primary" onClick=${() => close(true)}>Import ${fresh.length === 1 ? '1 event' : `${fresh.length} events`}</button></div>`, { wide: true });
    if (!ok) return;
    const plan = fresh.map((ev) => { const id = newId(); return { id, after: { ...ev, id } }; });
    if (await storeRef.current.apply(plan, `Imported ${fresh.length === 1 ? '1 event' : `${fresh.length} events`} from ${name}`)) {
      const dates = fresh.map((e) => e.date).sort();
      reveal(dates.find((d) => d >= today) || dates.at(-1));
    }
  };
  const importPath = async (path) => {
    try { await importText(await ctx.fs.readText(path), ctx.paths.basename(path)); } catch (e) { ctx.toast(`Could not read ${ctx.paths.basename(path)}: ${e.message}`); }
  };
  const pickImport = async () => {
    const path = await ctx.pickFile({ extensions: ['.ics'], folder: '/Documents' });
    if (path) importPath(path);
  };
  const exportToFiles = async () => {
    if (!events.length) return ctx.toast('There are no events to export yet.');
    const path = await ctx.saveFile({ defaultName: 'calendar.ics', extensions: ['.ics'], folder: '/Documents' });
    if (!path) return;
    try {
      await ctx.fs.write(path, toICS(storeRef.current.events));
      ctx.toast(`Exported ${events.length === 1 ? '1 event' : `${events.length} events`} to ${path}`, { action: 'Show', onAction: () => ctx.openApp('files', { path: ctx.paths.dirname(path), select: path }) });
    } catch (e) { ctx.toast('Could not export: ' + e.message); }
  };
  const download = () => (events.length ? downloadBlob('understory-calendar.ics', toICS(events), 'text/calendar') : ctx.toast('There are no events to export yet.'));
  const onDrop = async (e) => {
    const files = [...(e.dataTransfer?.files || [])];
    if (!files.length) return;
    e.preventDefault();
    e.stopPropagation();
    const ics = files.filter((f) => /\.ics$/i.test(f.name));
    if (!ics.length) return ctx.toast('Drop an .ics calendar file to import it.');
    for (const f of ics) await importText(await f.text(), f.name);
  };

  // ---------------------------------------------------------------- menus

  const showKeys = () => ctx.modal(({ close }) => html`<h3>Calendar keys</h3>
    <table class="grid"><tbody>${SHORTCUTS.map(([k, what]) => html`<tr><td><kbd>${k}</kbd></td><td>${what}</td></tr>`)}</tbody></table>
    <div class="actions"><button type="button" class="btn btn-primary" onClick=${() => close(true)}>Close</button></div>`);
  const optionsMenu = (e) => {
    const box = e.currentTarget.getBoundingClientRect();
    ctx.contextMenu({ x: box.right - 250, y: box.bottom + 4 }, [
      { label: 'Show tasks', checked: showTasks, onClick: () => setShowTasks(!showTasks) },
      { label: 'Show birthdays', checked: showBirthdays, onClick: () => setShowBirthdays(!showBirthdays) },
      { label: 'Show week numbers', checked: weekNumbers, onClick: () => setWeekNumbers(!weekNumbers) },
      'separator',
      { label: 'Week starts on Monday', checked: weekStart === 1, onClick: () => setWeekStart(1) },
      { label: 'Week starts on Sunday', checked: weekStart === 0, onClick: () => setWeekStart(0) },
      'separator',
      ...[[-1, 'New events: no reminder'], [10, 'New events: remind 10 min before'], [30, 'New events: remind 30 min before'], [60, 'New events: remind 1 hour before']]
        .map(([m, label]) => ({ label, checked: defaultRemind === m, onClick: () => setDefaultRemind(m) })),
      'separator',
      { label: 'Import from Files…', icon: 'folder-open', onClick: pickImport },
      { label: 'Import from this computer…', icon: 'upload', onClick: () => fileInput.current.click() },
      { label: 'Export to Files…', icon: 'save', onClick: exportToFiles },
      { label: 'Download .ics', icon: 'download', onClick: download },
      'separator',
      { label: 'Keyboard shortcuts', icon: 'info', hint: '?', onClick: showKeys },
    ]);
  };

  // ---------------------------------------------------------------- arguments, draft, keys

  const handleArgs = (args = {}) => {
    if (VIEWS.some((v) => v.value === args.view)) setView(args.view);
    if (isDate(args.date) && !args.id) { goTo(args.date); setQuery(''); }
    if (args.id || args.path) setPending({ ...args, n: Date.now() });
  };
  useEffect(() => {
    handleArgs(ctx.args);
    return ctx.onArgs(handleArgs);
  }, []);

  const loaded = !!store.events;
  useEffect(() => {
    if (!pending || !loaded) return;
    setPending(null);
    ctx.remember({});
    if (pending.path) importPath(pending.path);
    if (pending.id) {
      const ev = storeRef.current.events.find((e) => e.id === pending.id);
      if (!ev) return void ctx.toast('That event no longer exists.');
      const next = searchEvents([ev], ev.title || ' ', today)[0];
      const date = isDate(pending.date) ? pending.date : ev.repeat ? next?.date || ev.date : ev.date;
      setQuery('');
      goTo(date);
      editEvent(ev, date);
    }
  }, [pending, loaded]);

  // A draft left by a closed window or a reload opens again.
  useEffect(() => {
    if (!loaded) return;
    ctx.db('calendar-drafts').list().then((docs) => {
      const draft = docs.find((d) => d.id === 'current');
      if (!draft?.values || !isDate(draft.values.date) || sessionRef.current) return;
      const base = draft.base ? storeRef.current.events.find((e) => e.id === draft.base) : null;
      setSession({ base, occDate: draft.occDate, values: draft.values, saved: base ? valuesAt(base, draft.occDate || base.date) : { ...draft.values, title: '', location: '', notes: '' }, key: newId() });
      ctx.toast('Your unsaved event is back.');
    }).catch(() => {});
  }, [loaded]);

  const keys = useRef();
  keys.current = (e) => {
    if (e.defaultPrevented || e.altKey || !ctx.window.isFocused()) return;
    if (!(ctx.window.el.contains(e.target) || e.target === document.body)) return;
    if (document.querySelector('.modal-back, .menu')) return;
    // A ticked box keeps the focus but takes no text, so the shortcuts stay live on it.
    const typing = e.target.closest?.('input:not([type="checkbox"]), textarea, select, [contenteditable="true"]');
    const editor = sessionRef.current;
    if (editor) {
      if (e.key === 'Escape') { e.preventDefault(); editor.requestClose?.(); }
      return;
    }
    if (typing) {
      // The search box clears itself on Escape; a second Escape hands the keys back to the calendar.
      if (e.key === 'Escape' && typing === searchInput.current) focusApp();
      return;
    }
    const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    if (e.ctrlKey || e.metaKey) {
      if (key === 'z' && !e.shiftKey) { e.preventDefault(); store.undoLast(); }
      return;
    }
    const actions = {
      ArrowLeft: () => step(-1), ArrowRight: () => step(1), t: goToday, m: () => changeView('month'), w: () => changeView('week'),
      d: () => changeView('day'), a: () => changeView('agenda'), n: () => newOn(), q: () => quickInput.current.focus(),
      '/': () => searchInput.current.focus(), '?': showKeys,
      Escape: () => { if (popover) setPopover(null); else if (drawer) setDrawer(false); else if (query) setQuery(''); else return false; return true; },
    };
    if (actions[key] && actions[key]() !== false) e.preventDefault();
  };
  useEffect(() => {
    const listener = (e) => keys.current(e);
    document.addEventListener('keydown', listener);
    if (ctx.window.isFocused()) focusApp(); // never pull focus into a window restored in the background
    return () => document.removeEventListener('keydown', listener);
  }, []);

  // ---------------------------------------------------------------- drawing

  const views = VIEWS.map((v) => ({ value: v.value, label: v.label, title: `${v.label} (${v.short})` }));

  const sidebar = html`<nav class="sidebar cal-side" aria-label="Calendar sidebar">
    <${MiniMonth} data=${data} cursor=${selected} from=${view === 'week' || view === 'day' ? from : cursor} to=${view === 'week' || view === 'day' ? to : cursor} today=${today} weekStart=${weekStart}
      onPick=${(d) => { goTo(d); setQuery(''); setDrawer(false); }} />
    <div class="cal-show">
      <div class="side-title">Show</div>
      <${Switch} label="Due tasks" checked=${showTasks} onChange=${setShowTasks} />
      <${Switch} label="Birthdays" checked=${showBirthdays} onChange=${setShowBirthdays} />
    </div>
    <${NextUp} events=${events} now=${now} clock24=${clock24} onOpen=${(o) => { setDrawer(false); goTo(o.date < today ? today : o.date); editEvent(o.ev, o.date); }} />
  </nav>`;

  return html`<div class=${cls('app cal', narrow && 'narrow', compact && 'compact')} ref=${root} tabindex="-1"
    onDragOver=${(e) => { if (e.dataTransfer?.types.includes('Files')) e.preventDefault(); }} onDrop=${onDrop}>
    <div class="toolbar">
      ${narrow && html`<${IconButton} icon="panel-left" title="Mini calendar and filters" active=${drawer} onClick=${() => setDrawer(!drawer)} />`}
      <${Button} small title="Today (T)" onClick=${goToday}>Today<//>
      <${IconButton} icon="chevron-left" title=${`Previous ${view === 'agenda' ? 'month' : view} (←)`} onClick=${() => step(-1)} />
      <${IconButton} icon="chevron-right" title=${`Next ${view === 'agenda' ? 'month' : view} (→)`} onClick=${() => step(1)} />
      <h2 class="cal-title" aria-live="polite">${title}</h2>
      <div class="spacer"></div>
      <${SearchBox} value=${query} onInput=${setQuery} inputRef=${searchInput} placeholder="Search events" />
      <${Segmented} options=${views} value=${view} onChange=${changeView} />
      <${IconButton} icon="more-horizontal" title="Calendar options" onClick=${optionsMenu} />
      <${Button} variant="primary" icon="plus" title="New event (N)" aria-label="New event" onClick=${() => newOn()}>${!compact && !isPhone() && 'New event'}<//>
    </div>
    <form class="cal-quick" onSubmit=${submitQuick}>
      <${Icon} name="zap" size=${15} />
      <input ref=${quickInput} class="input grow" type="text" aria-label="Quick add" placeholder=${compact ? 'Quick add: “Gym fri 18:00”' : 'Quick add: “Lunch with Sam fri 13:00”, “Trip 5-8 jan”, “Gym every mon 7am”'} value=${quick}
        onInput=${(e) => setQuick(e.target.value)} onKeyDown=${(e) => { if (e.key === 'Escape') { e.preventDefault(); focusApp(); } }} />
      <${Button} small type="submit" disabled=${!parsed} onClick=${submitQuick}>Add<//>
      ${parsed && html`<div class="cal-quick-preview" role="status"><strong>${parsed.title || 'New event'}</strong> ${describe(parsed)}</div>`}
    </form>
    <div class="app-row">
      ${(!narrow || drawer) && sidebar}
      ${narrow && drawer && html`<div class="cal-shade" onPointerDown=${() => setDrawer(false)}></div>`}
      <div class="cal-main">
        ${!loaded ? html`<div class="empty">Loading…</div>`
          : results ? html`<${Results} results=${results} query=${query} today=${today} clock24=${clock24} on=${on} />`
          : view === 'month' ? html`<${MonthView} cursor=${cursor} weekStart=${weekStart} items=${items} today=${today} selected=${selected} clock24=${clock24} weekNumbers=${weekNumbers} on=${on} />`
          : view === 'agenda' ? html`<${Agenda} from=${cursor} weeks=${agendaWeeks} items=${items} today=${today} clock24=${clock24} overdue=${overdue} on=${on} onMore=${() => setAgendaWeeks(agendaWeeks + 8)} />`
          : html`<${TimeGrid} key=${view} days=${view === 'week' ? weekDates(from) : [cursor]} items=${items} today=${today} now=${now} selected=${selected} clock24=${clock24} weekNumbers=${weekNumbers} scrollTick=${scrollTick} on=${on} />`}
      </div>
    </div>
    ${popover && html`<${DayPopover} date=${popover.date} items=${items} x=${popover.x} y=${popover.y} width=${width} height=${popover.height} clock24=${clock24} on=${on} onClose=${() => { setPopover(null); focusApp(); }} />`}
    ${session && html`<${Editor} key=${session.key} ctx=${ctx} session=${session} clock24=${clock24} onSave=${saveSession} onDelete=${removeFromEditor} onDuplicate=${duplicate} onClose=${closeEditor} />`}
    <input ref=${fileInput} type="file" accept=".ics,text/calendar" class="hidden" aria-label="Choose an .ics file" onChange=${async (e) => { const [f] = e.target.files; e.target.value = ''; if (f) await importText(await f.text(), f.name); }} />
  </div>`;
}

export default function mount(el, ctx) {
  if (!document.getElementById('css-calendar')) document.head.append(Object.assign(document.createElement('link'), { id: 'css-calendar', rel: 'stylesheet', href: '/apps/calendar/style.css' }));
  render(html`<${Calendar} ctx=${ctx} />`, el);
  return () => render(null, el);
}
