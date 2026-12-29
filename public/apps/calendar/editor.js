// The event editor, a panel on the right. Unsaved text is kept as a draft on the server, so closing the window
// or reloading never loses it, and closing the panel with changes asks first.
import { isTouch } from '/core/device.js';
import { html, useState, useEffect, useRef, useAutosave, Button, IconButton, Icon, Switch, cls } from '@os/ui';
import { Roots, docRef } from '/core/roots.js';
import { addDays, defaultTimes, diffDays, formatTime, isDate, parseTime, weekdayOf } from './dates.js';
import { ALL_DAY_REMINDERS, COLOURS, FIELDS, REMINDERS, pickFields, reminderLabel } from './model.js';
import { dayName } from './rows.js';

const WEEK = [1, 2, 3, 4, 5, 6, 0];
const usable = (d) => isDate(d) && d >= '1000';
const absolute = (date, time) => diffDays(date, '2000-01-01') * 1440 + Number(time.slice(0, 2)) * 60 + Number(time.slice(3));

function toForm(v, clock24) {
  const start = v.start || '09:00';
  const end = v.end || '10:00';
  return {
    title: v.title || '', date: v.date, endDate: v.endDate || v.date, allDay: !!v.allDay,
    startText: formatTime(start, clock24), endText: formatTime(end, clock24),
    location: v.location || '', notes: v.notes || '', color: v.color || '',
    repeat: v.repeat || '', every: String(v.every || 1), weekdays: v.weekdays?.length ? v.weekdays : [weekdayOf(v.date)],
    ends: v.until ? 'on' : 'never', until: v.until || addDays(v.date, 90), remind: v.remind ?? null,
  };
}

function toValues(f) {
  return {
    title: f.title.trim(), date: f.date, endDate: f.endDate, allDay: f.allDay,
    start: f.allDay ? '' : parseTime(f.startText) || '', end: f.allDay ? '' : parseTime(f.endText) || '',
    location: f.location.trim(), notes: f.notes, color: f.color,
    repeat: f.repeat || null, every: f.repeat ? Math.min(999, Math.max(1, Math.round(Number(f.every) || 1))) : 1,
    weekdays: f.repeat === 'weekly' ? [...f.weekdays].sort() : [], until: f.repeat && f.ends === 'on' ? f.until : null,
    remind: f.remind,
  };
}

/** A weekly event on only its own weekday stores no list. */
const tidy = (v) => (v.weekdays.length === 1 && v.weekdays[0] === weekdayOf(v.date) ? { ...v, weekdays: [] } : v);
const same = (a, b) => FIELDS.every((k) => JSON.stringify(a[k] ?? null) === JSON.stringify(b[k] ?? null));

function problem(f) {
  if (!usable(f.date)) return 'Choose a start date.';
  if (!usable(f.endDate)) return 'Choose an end date.';
  if (f.endDate < f.date) return 'The end date is before the start date.';
  if (!f.allDay) {
    if (!parseTime(f.startText)) return 'Start time: write it like 14:30 or 2:30 pm.';
    if (!parseTime(f.endText)) return 'End time: write it like 15:30 or 3:30 pm.';
    if (f.endDate === f.date && parseTime(f.endText) < parseTime(f.startText)) return 'The end is before the start.';
  }
  if (f.repeat && f.ends === 'on' && (!usable(f.until) || f.until < f.date)) return 'The repeat has to end on or after the start date.';
  return null;
}

/**
 * session: { base (the saved event, or null for a new one), occDate, values, saved (values to compare with) }
 */
export function Editor({ ctx, session, clock24, onSave, onDelete, onDuplicate, onClose }) {
  const { base, occDate } = session;
  const [form, setFormState] = useState(() => toForm(session.values, clock24));
  const formRef = useRef(form);
  const setForm = (patch) => {
    formRef.current = { ...formRef.current, ...(typeof patch === 'function' ? patch(formRef.current) : patch) };
    setFormState(formRef.current);
  };
  const saved = session.saved || session.values;
  const clean = useRef(toValues(toForm(saved, clock24)));
  const dirty = () => !same(toValues(formRef.current), clean.current);
  const last = useRef({ date: session.values.date, start: parseTime(toForm(session.values, clock24).startText) }).current;
  const title = useRef();
  const closing = useRef(false);
  const openedAt = useRef(Date.now());
  const busy = useRef(false);
  /** A second Enter or click while a save is on its way must not make a twin. */
  const once = async (job) => {
    if (busy.current) return;
    busy.current = true;
    try { await job(); } finally { busy.current = false; }
  };

  // ---------------------------------------------------------------- draft

  const drafts = ctx.db('calendar-drafts');
  const hasDraft = useRef(!!session.saved);
  const saver = useAutosave(ctx, async (draft) => {
    if (draft) await drafts.put('current', draft);
    else await drafts.remove('current').catch((e) => { if (e.status !== 404) throw e; });
  }, 400);
  const dropDraft = () => {
    closing.current = true;
    if (!hasDraft.current) return;
    hasDraft.current = false;
    saver.queue(null);
    saver.flush();
  };
  useEffect(() => {
    if (closing.current) return;
    if (dirty()) {
      hasDraft.current = true;
      saver.queue({ base: base?.id || null, occDate: occDate || null, values: toValues(form) });
    } else if (hasDraft.current) {
      hasDraft.current = false;
      saver.queue(null);
    }
  }, [form]);

  useEffect(() => {
    if (base && isTouch()) return; // looking at an event must not raise the keyboard
    title.current.focus({ preventScroll: true });
    title.current.setSelectionRange(title.current.value.length, title.current.value.length);
  }, []);

  // Saved somewhere else while open and untouched here: show the newer version.
  const stamp = useRef(base?.updatedAt);
  useEffect(() => {
    if (!base || base.updatedAt === stamp.current) return;
    stamp.current = base.updatedAt;
    if (dirty()) return;
    const span = diffDays(base.endDate, base.date);
    const values = { ...pickFields(base), date: occDate, endDate: addDays(occDate, span) };
    clean.current = toValues(toForm(values, clock24));
    setForm(toForm(values, clock24));
  }, [base?.updatedAt]);

  // ---------------------------------------------------------------- coupled fields

  /** A new start date keeps the length: the end (and weekly days) move along. */
  const setDate = (date) => {
    if (!usable(date)) return setForm({ date });
    const delta = diffDays(date, last.date);
    last.date = date;
    setForm((f) => ({
      date,
      endDate: usable(f.endDate) ? addDays(f.endDate, delta) : date,
      weekdays: f.weekdays.map((d) => (((d + delta) % 7) + 7) % 7),
    }));
  };

  /** A new start time moves the end with it. */
  const commitStart = () => {
    const f = formRef.current;
    const start = parseTime(f.startText);
    if (!start) return;
    const end = parseTime(f.endText);
    const patch = { startText: formatTime(start, clock24) };
    if (end && last.start && usable(f.date) && usable(f.endDate) && start !== last.start) {
      const length = Math.max(0, absolute(f.endDate, end) - absolute(f.date, last.start));
      const total = absolute(f.date, start) + length;
      const day = Math.floor(total / 1440);
      patch.endDate = addDays('2000-01-01', day);
      patch.endText = formatTime(`${String(Math.floor((total - day * 1440) / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`, clock24);
    }
    last.start = start;
    setForm(patch);
  };
  const commitEnd = () => {
    const end = parseTime(formRef.current.endText);
    if (end) setForm({ endText: formatTime(end, clock24) });
  };

  const setAllDay = (allDay) => {
    setForm((f) => {
      const patch = { allDay };
      if (f.remind !== null) patch.remind = allDay ? (f.remind >= 1440 ? Math.round(f.remind / 1440) * 1440 : 0) : f.remind === 0 ? 10 : f.remind;
      if (!allDay && !session.values.start) {
        const t = defaultTimes(usable(f.date) ? f.date : session.values.date);
        Object.assign(patch, { startText: formatTime(t.start, clock24), endText: formatTime(t.end, clock24) });
        last.start = t.start;
      }
      return patch;
    });
  };

  // ---------------------------------------------------------------- leaving

  const error = problem(form);
  const save = () => once(async () => {
    commitStart();
    commitEnd();
    if (problem(formRef.current)) return;
    const values = tidy(toValues(formRef.current));
    const unchanged = base && same(toValues(formRef.current), clean.current);
    if (await onSave(values, unchanged)) dropDraft();
  });
  const requestClose = async () => {
    if (dirty()) {
      const ok = await ctx.confirm(base ? 'Your changes to this event are not saved.' : 'This new event is not saved.', { title: 'Discard changes?', ok: 'Discard', danger: true });
      if (!ok) return title.current?.focus({ preventScroll: true });
    }
    dropDraft();
    onClose();
  };
  session.requestClose = requestClose;
  session.isDirty = dirty;
  session.dropDraft = dropDraft;

  const onKey = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); requestClose(); }
    else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); save(); }
    else if (e.key.toLowerCase() === 's' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); save(); }
    else if (e.key === 'Enter' && e.target.matches('input:not([type=checkbox])') && !e.isComposing) { e.preventDefault(); save(); }
  };

  const input = (key) => (e) => setForm({ [key]: e.target.value });
  const unit = { daily: 'day', weekly: 'week', monthly: 'month', yearly: 'year' }[form.repeat];
  const reminders = form.allDay ? ALL_DAY_REMINDERS : REMINDERS;
  const options = reminders.includes(form.remind) ? reminders : [...reminders, form.remind];

  // A click outside closes; the second half of a double click that opened the panel does not.
  return html`<div class="cal-editor-back" onPointerDown=${(e) => { if (e.target === e.currentTarget && Date.now() - openedAt.current > 500) requestClose(); }}>
    <aside class="cal-editor" role="dialog" aria-label=${base ? 'Edit event' : 'New event'} onKeyDown=${onKey}>
      <header class="cal-editor-head">
        <h3 class="grow ellipsis">${base ? 'Edit event' : 'New event'}</h3>
        ${base && html`<${IconButton} icon="copy" title="Duplicate" onClick=${() => once(() => onDuplicate(tidy(toValues(formRef.current))))} />
          <${IconButton} icon="trash-2" title="Delete" onClick=${() => once(onDelete)} />`}
        <${Button} small title="Close (Esc)" onClick=${requestClose}>Cancel<//>
        <${Button} small variant="primary" disabled=${!!error} title="Save (Enter)" onClick=${save}>Save<//>
      </header>
      <div class="cal-editor-body">
        <input ref=${title} class="input cal-title-input" type="text" aria-label="Title" placeholder="Add a title" value=${form.title} onInput=${input('title')} maxlength="300" />
        <${Switch} label="All day" checked=${form.allDay} onChange=${setAllDay} />
        <div class=${cls('cal-when', form.allDay && 'all-day')}>
          <span>Starts</span>
          <input class="input" type="date" aria-label="Start date" value=${form.date} onInput=${(e) => setDate(e.target.value)} />
          ${!form.allDay && html`<input class="input cal-time-input" type="text" aria-label="Start time" value=${form.startText} onInput=${input('startText')} onChange=${commitStart} />`}
          <span>Ends</span>
          <input class="input" type="date" aria-label="End date" value=${form.endDate} onInput=${input('endDate')} />
          ${!form.allDay && html`<input class="input cal-time-input" type="text" aria-label="End time" value=${form.endText} onInput=${input('endText')} onChange=${commitEnd} />`}
        </div>
        ${error ? html`<p class="cal-error" role="alert">${error}</p>` : usable(form.date) && html`<p class="muted small cal-day-hint">${dayName(form.date)}${form.endDate !== form.date ? ` to ${dayName(form.endDate)}` : ''}</p>`}

        <div class="cal-field"><${Icon} name="repeat" size=${15} />
          <select class="input grow" aria-label="Repeat" value=${form.repeat} onChange=${input('repeat')}>
            <option value="">Does not repeat</option><option value="daily">Daily</option><option value="weekly">Weekly</option><option value="monthly">Monthly</option><option value="yearly">Yearly</option>
          </select></div>
        ${form.repeat && html`<div class="cal-sub">
          <label class="row">Every <input class="input cal-every" type="number" min="1" max="999" aria-label="Repeat every" value=${form.every} onInput=${input('every')} /> ${Number(form.every) > 1 ? unit + 's' : unit}</label>
          ${form.repeat === 'weekly' && html`<div class="cal-weekpick" role="group" aria-label="Repeat on">${WEEK.map((d) => {
            const day = addDays('2023-01-01', d); // a Sunday
            const on = form.weekdays.includes(d);
            return html`<button type="button" key=${d} class=${cls(on && 'active')} aria-pressed=${on} aria-label=${`Repeat on ${dayName(day, { weekday: 'long' })}`} title=${dayName(day, { weekday: 'long' })}
              onClick=${() => setForm((f) => { const next = on ? f.weekdays.filter((x) => x !== d) : [...f.weekdays, d]; return next.length ? { weekdays: next } : {}; })}>${dayName(day, { weekday: 'narrow' })}</button>`;
          })}</div>`}
          <div class="row">
            <select class="input" aria-label="Repeat ends" value=${form.ends} onChange=${input('ends')}><option value="never">Forever</option><option value="on">Until</option></select>
            ${form.ends === 'on' && html`<input class="input grow" type="date" aria-label="Repeat until" value=${form.until} onInput=${input('until')} />`}
          </div>
        </div>`}

        <div class="cal-field"><${Icon} name="bell" size=${15} />
          <select class="input grow" aria-label="Reminder" value=${form.remind === null ? '' : String(form.remind)} onChange=${(e) => setForm({ remind: e.target.value === '' ? null : Number(e.target.value) })}>
            ${options.map((m) => html`<option key=${String(m)} value=${m === null ? '' : String(m)}>${reminderLabel(m, form.allDay)}</option>`)}
          </select></div>

        <div class="cal-field cal-swatches" role="radiogroup" aria-label="Colour"><${Icon} name="paint-bucket" size=${15} />
          ${COLOURS.map((c) => html`<button type="button" key=${c.value} data-colour=${c.value} role="radio" aria-checked=${form.color === c.value} class=${cls(form.color === c.value && 'active')}
            style=${`--ev:${c.value || 'var(--accent)'}`} aria-label=${`Colour: ${c.label}`} title=${c.label} onClick=${() => setForm({ color: c.value })}>${form.color === c.value && html`<${Icon} name="check" size=${12} />`}</button>`)}
        </div>

        <div class="cal-field"><${Icon} name="map-pin" size=${15} />
          <input class="input grow" type="text" aria-label="Location" placeholder="Add a place" value=${form.location} onInput=${input('location')} maxlength="300" /></div>
        <textarea class="input cal-notes" aria-label="Notes" placeholder="Add notes" rows="4" value=${form.notes} onInput=${input('notes')}></textarea>
        ${base && html`<${Roots} ctx=${ctx} item=${docRef('events', base.id)} />`}
      </div>
    </aside>
  </div>`;
}
