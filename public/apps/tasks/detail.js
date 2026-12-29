// The detail pane: every field of one task. Keyed by task id, so fields never carry over.
import { html, useState, useRef, Button, IconButton, Icon, cls, fmt } from '@os/ui';
import { Roots, docRef } from '/core/roots.js';
import { Check, Field, PRIORITY_NAMES, timeText } from './parts.js';
import { isDate, parseClock, addDays, hhmm, dueMoment, nextMonday, parseISO, isOverdue, repeatLabel, PRIORITY_LABELS } from './model.js';

const NEW_LIST = '\u0000new';
const linksIn = (text) => [...new Set([...String(text).matchAll(/\bhttps?:\/\/[^\s<>"']+/gi)].map((m) => m[0].replace(/[.,;:!?)\]]+$/, '')))].slice(0, 8);
export const cleanTag = (s) => s.replace(/^#+/, '').trim().replace(/\s+/g, '-').slice(0, 30);
const REMIND = [[0, 'At due time', 0], [10, '10 minutes before', 10], [60, '1 hour before', 60], [1440, '1 day before', 1440], [-1, 'No reminder', null]];

export function Detail({ ctx, task, gone, store, tags, today, time, subtaskToTask, newList, onToggle, onDelete, onDuplicate, onRestore, onClose, onMenu }) {
  const [sub, setSub] = useState('');
  const [tag, setTag] = useState('');
  const titleRef = useRef();
  const notesRef = useRef();
  const subInput = useRef();
  const selectAll = useRef(false); // the click that focuses the time box selects it whole

  const id = task.id;
  const patch = (fields, delay) => !gone && store.patch(id, fields, delay);
  const current = () => store.get(id) || task;

  const setDue = (due) => patch(due ? { due, ...(task.repeat === 'monthly' ? { monthDay: parseISO(due).getDate() } : {}) } : { due: '', time: '', repeat: null });
  // Read the time when the box is left (or on Enter). A time without a date means its next occurrence.
  const shownTime = task.time ? timeText(task.due, task.time) : '';
  const commitTime = (text) => {
    if (gone || text.trim() === shownTime) return;
    const value = parseClock(text);
    if (value === null) return void ctx.toast(`“${text.trim()}” is not a time. Try 17:30 or 5pm.`);
    const now = current();
    if (!value) return now.time && patch({ time: '' });
    patch(now.due ? { time: value } : { time: value, due: value > hhmm() ? today : addDays(today, 1) });
  };

  const setRepeat = (value) => {
    const repeat = value === 'weekdays' ? 'daily' : value || null;
    const due = task.due || today;
    patch({ repeat, weekdays: value === 'weekdays', every: 1, ...(repeat ? { due } : {}), ...(repeat === 'monthly' ? { monthDay: parseISO(due).getDate() } : {}) });
  };

  const addTag = (raw) => {
    const name = cleanTag(raw);
    setTag('');
    if (!name) return;
    const have = current().tags;
    if (!have.some((t) => t.toLowerCase() === name.toLowerCase())) patch({ tags: [...have, tags.find((t) => t.toLowerCase() === name.toLowerCase()) || name] });
  };

  // ---------------------------------------------------------------- subtasks

  const setSubs = (change, delay) => patch({ subtasks: change(current().subtasks) }, delay);
  const addSub = () => {
    const title = sub.trim();
    if (!title) return;
    setSubs((list) => [...list, { id: `s${Date.now().toString(36)}${list.length}`, title, done: false }]);
    setSub('');
  };
  const removeSub = (s) => {
    const before = current().subtasks;
    setSubs((list) => list.filter((x) => x.id !== s.id));
    if (s.title.trim()) store.undoable(`Removed “${s.title}”`, () => store.patch(id, { subtasks: before }));
  };
  const moveSub = (i, by) => setSubs((list) => {
    const next = [...list];
    const [s] = next.splice(i, 1);
    next.splice(i + by, 0, s);
    return next;
  });
  const subMenu = (e, s, i) => ctx.contextMenu(e, [
    { label: 'Move up', icon: 'arrow-up', disabled: i === 0, onClick: () => moveSub(i, -1) },
    { label: 'Move down', icon: 'arrow-down', disabled: i === task.subtasks.length - 1, onClick: () => moveSub(i, 1) },
    { label: 'Make it a task', icon: 'external-link', onClick: () => { setSubs((list) => list.filter((x) => x.id !== s.id)); subtaskToTask(current(), s); } },
    'separator',
    { label: 'Delete subtask', icon: 'trash-2', danger: true, onClick: () => removeSub(s) },
  ]);

  const done = task.subtasks.filter((s) => s.done).length;
  const moment = dueMoment(task);
  const before = Number(task.remindBefore) || 0;
  const remindAt = task.time && before !== -1 ? moment - before * 60_000 : null;
  const list = store.findList(task.list)?.name || '';
  const status = task.done ? 'Completed' : isOverdue(task, today, time) ? 'Overdue' : 'Open';
  const unit = { daily: 'day', weekly: 'week', monthly: 'month', yearly: 'year' }[task.repeat];

  return html`<aside class=${cls('tasks-detail', gone && 'gone')} aria-label="Task details">
    <header class="tasks-dhead">
      <${Check} task=${task} onToggle=${() => !gone && onToggle(id)} />
      <span class=${cls('tasks-status', status === 'Overdue' && 'over')}>${status}</span>
      <span class="grow"></span>
      ${!gone && html`<${IconButton} icon="more-horizontal" title="More actions" onClick=${(e) => onMenu(e, id)} />`}
      <${IconButton} icon="x" title="Close details (Esc)" onClick=${onClose} />
    </header>
    ${gone && html`<div class="tasks-banner" role="alert"><span class="grow">This task was deleted somewhere else.</span>
      <${Button} small variant="primary" onClick=${() => onRestore({ title: titleRef.current.value, notes: notesRef.current.value })}>Keep it<//>
      <${Button} small onClick=${onClose}>Close<//></div>`}
    <div class="tasks-dbody">
      <${Field} as="textarea" rows="1" class="tasks-dtitle" aria-label="Title" placeholder="Untitled task" maxlength="500" inputRef=${titleRef}
        value=${task.title} readOnly=${gone} onType=${(v) => patch({ title: v.replace(/\n/g, ' ') }, 450)} onBlur=${() => store.flush()}
        onKeyDown=${(e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); ctx.window.el.focus({ preventScroll: true }); } }} />

      <div class="tasks-field">
        <span class="tasks-label"><${Icon} name="calendar" size=${14} />Date</span>
        <div class="tasks-value">
          <${Field} type="date" class="input" aria-label="Due date" value=${task.due} disabled=${gone}
            onType=${(v) => { if (isDate(v) && v >= '2000') setDue(v); }}
            onChange=${(e) => { if (!e.target.value) patch({ due: '' }); }}
            onBlur=${(v) => { if (!v && (current().due || current().time)) setDue(''); }} />
          <div class="tasks-quickdates">
            ${[['Today', today], ['Tomorrow', addDays(today, 1)], ['Next week', nextMonday(today)], ['None', '']].map(([label, value]) => html`
              <button type="button" key=${label} class=${cls(task.due === value && 'active')} disabled=${gone} title=${label === 'None' ? 'No date' : `Due ${label.toLowerCase()}`}
                onClick=${() => setDue(value)}>${label}</button>`)}
          </div>
        </div>
      </div>

      <div class="tasks-field">
        <span class="tasks-label"><${Icon} name="clock" size=${14} />Time</span>
        <div class="tasks-value tasks-inline">
          <${Field} type="text" class="input" aria-label="Due time" placeholder=${ctx.settings.get('clock24', true) ? 'e.g. 17:30' : 'e.g. 5:30 pm'} maxlength="12" autocomplete="off"
            value=${shownTime} disabled=${gone} onBlur=${commitTime}
            onFocus=${(e) => { e.target.select(); selectAll.current = true; }} onMouseUp=${(e) => { if (selectAll.current) e.preventDefault(); selectAll.current = false; }}
            onKeyDown=${(e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); ctx.window.el.focus({ preventScroll: true }); } }} />
          ${task.time && !gone && html`<${IconButton} icon="x" size=${13} title="Remove the time" onClick=${() => patch({ time: '' })} />`}
        </div>
      </div>

      ${task.time && html`<div class="tasks-field">
        <span class="tasks-label"><${Icon} name="bell" size=${14} />Remind</span>
        <div class="tasks-value">
          <select class="input" aria-label="Reminder" value=${String(before)} disabled=${gone} onChange=${(e) => patch({ remindBefore: Number(e.target.value) })}>
            ${REMIND.map(([value, label, offset]) => html`<option key=${value} value=${value} disabled=${offset > 0 && moment - offset * 60_000 <= Date.now()}>${label}</option>`)}
          </select>
          ${remindAt !== null && !task.done && html`<span class="tasks-note">${remindAt > Date.now() ? `Reminds you ${fmt.dateTime(remindAt)}` : 'That time has passed, so no reminder is set.'}</span>`}
        </div>
      </div>`}

      <div class="tasks-field">
        <span class="tasks-label"><${Icon} name="flag" size=${14} />Priority</span>
        <div class="tasks-value tasks-prio" role="radiogroup" aria-label="Priority">
          ${PRIORITY_LABELS.map((label, p) => html`<button type="button" role="radio" key=${p} aria-checked=${task.priority === p} title=${PRIORITY_NAMES[p]} disabled=${gone}
            class=${cls('p' + p, task.priority === p && 'active')} onClick=${() => patch({ priority: p })}>${label}</button>`)}
        </div>
      </div>

      <div class="tasks-field">
        <span class="tasks-label"><${Icon} name="inbox" size=${14} />List</span>
        <div class="tasks-value">
          <select class="input" aria-label="List" value=${list} disabled=${gone} onChange=${(e) => {
            const v = e.target.value;
            if (v !== NEW_LIST) return patch({ list: v });
            e.target.value = list;
            newList((name) => patch({ list: name }));
          }}>
            <option value="">Inbox</option>
            ${store.lists.map((l) => html`<option key=${l.name} value=${l.name}>${l.name}</option>`)}
            <option value=${NEW_LIST}>New list…</option>
          </select>
        </div>
      </div>

      <div class="tasks-field">
        <span class="tasks-label"><${Icon} name="hash" size=${14} />Tags</span>
        <div class="tasks-value tasks-tags">
          ${task.tags.map((t) => html`<span class="chip" key=${t}>#${t}<button type="button" aria-label=${`Remove tag ${t}`} title="Remove tag" disabled=${gone}
            onClick=${() => patch({ tags: current().tags.filter((x) => x !== t) })}>×</button></span>`)}
          <input class="tasks-taginput" aria-label="Add tag" placeholder="Add a tag" list=${'tasks-tags-' + ctx.window.id} value=${tag} disabled=${gone} maxlength="31"
            onInput=${(e) => { const v = e.target.value; if (/[,\s]$/.test(v)) addTag(v.slice(0, -1)); else setTag(v); }}
            onBlur=${() => addTag(tag)}
            onKeyDown=${(e) => {
              if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); addTag(tag); }
              else if (e.key === 'Backspace' && !tag && task.tags.length) patch({ tags: current().tags.slice(0, -1) });
            }} />
          <datalist id=${'tasks-tags-' + ctx.window.id}>${tags.filter((t) => !task.tags.includes(t)).map((t) => html`<option key=${t} value=${t} />`)}</datalist>
        </div>
      </div>

      <div class="tasks-field">
        <span class="tasks-label"><${Icon} name="repeat" size=${14} />Repeat</span>
        <div class="tasks-value">
          <select class="input" aria-label="Repeat" value=${task.weekdays ? 'weekdays' : task.repeat || ''} disabled=${gone} onChange=${(e) => setRepeat(e.target.value)}>
            <option value="">Never</option>
            <option value="daily">Daily</option>
            <option value="weekdays">Every weekday</option>
            <option value="weekly">Weekly</option>
            <option value="monthly">Monthly</option>
            <option value="yearly">Yearly</option>
          </select>
          ${task.repeat && !task.weekdays && html`<label class="tasks-every">every
            <${Field} type="number" class="input" min="1" max="999" aria-label="Repeat interval" value=${task.every} disabled=${gone}
              onType=${(v) => { const n = Math.round(Number(v)); if (n >= 1 && n <= 999) patch({ every: n }, 400); }} />
            ${task.every === 1 ? unit : unit + 's'}</label>`}
          ${task.repeat && html`<span class="tasks-note">${repeatLabel(task)}. Completing it creates the next one.</span>`}
        </div>
      </div>

      <section class="tasks-subs" aria-label="Subtasks">
        <div class="tasks-subhead"><h4>Subtasks</h4>
          ${task.subtasks.length > 0 && html`<span class="muted small">${done}/${task.subtasks.length}</span>
            <div class="tasks-progress" role="progressbar" aria-label="Subtasks done" aria-valuemin="0" aria-valuemax=${task.subtasks.length} aria-valuenow=${done}><b style=${`width:${(100 * done) / task.subtasks.length}%`}></b></div>`}
        </div>
        ${task.subtasks.map((s, i) => html`<div class=${cls('tasks-sub', s.done && 'done')} key=${s.id} onContextMenu=${(e) => !gone && subMenu(e, s, i)}>
          <button type="button" role="checkbox" aria-checked=${s.done} class=${cls('tasks-check', 'small', s.done && 'done')} disabled=${gone}
            aria-label=${`${s.done ? 'Mark not done' : 'Complete'} subtask: ${s.title}`} onClick=${() => setSubs((l) => l.map((x) => (x.id === s.id ? { ...x, done: !x.done } : x)))}><${Icon} name="check" size=${10} /></button>
          <${Field} class="tasks-subinput" aria-label="Subtask" value=${s.title} readOnly=${gone} maxlength="300"
            onType=${(v) => setSubs((l) => l.map((x) => (x.id === s.id ? { ...x, title: v } : x)), 450)} onBlur=${() => store.flush()}
            onKeyDown=${(e) => {
              if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); subInput.current.focus(); }
              else if (e.key === 'Backspace' && !e.target.value) { e.preventDefault(); removeSub(s); subInput.current.focus(); }
            }} />
          ${!gone && html`<${IconButton} icon="x" size=${12} title="Remove subtask" onClick=${() => removeSub(s)} />`}
        </div>`)}
        ${!gone && html`<div class="tasks-sub add"><${Icon} name="plus" size=${14} />
          <input ref=${subInput} class="tasks-subinput" aria-label="Add subtask" placeholder="Add a subtask" value=${sub} maxlength="300"
            onInput=${(e) => setSub(e.target.value)} onBlur=${addSub}
            onKeyDown=${(e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); addSub(); } }} />
        </div>`}
      </section>

      <${Field} as="textarea" rows="3" class="input tasks-notes" aria-label="Notes" placeholder="Notes" inputRef=${notesRef}
        value=${task.notes} readOnly=${gone} onType=${(v) => patch({ notes: v }, 600)} onBlur=${() => store.flush()} />
      ${linksIn(task.notes).length > 0 && html`<div class="tasks-links" aria-label="Links in the notes">
        ${linksIn(task.notes).map((url) => html`<a key=${url} href=${url} target="_blank" rel="noopener noreferrer" title=${url}><${Icon} name="external-link" size=${12} /><span class="ellipsis">${url.replace(/^https?:\/\/(www\.)?/i, '')}</span></a>`)}
      </div>`}

      ${!gone && html`<${Roots} ctx=${ctx} item=${docRef('tasks', id)} />`}
    </div>
    <footer class="tasks-dfoot">
      <span class="muted small grow">Added ${fmt.shortDate(task.addedAt || task.createdAt)}${task.done && task.doneAt ? ` · Done ${fmt.dateTime(task.doneAt)}` : ''}</span>
      ${!gone && html`<${IconButton} icon="copy" title="Duplicate task" onClick=${() => onDuplicate(id)} />
        <${IconButton} icon="trash-2" title="Delete task" onClick=${() => onDelete(id)} />`}
    </footer>
  </aside>`;
}
