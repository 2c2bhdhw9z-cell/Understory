// Alarms: a time, a label and the days it repeats. They ring through server reminders even when Clock is closed.
import { html, useState, useEffect, useRef, Button, IconButton, EmptyState, Switch, fmt, cls } from '@os/ui';
import { useTick } from './store.js';
import { DAY_NAMES, WEEK, daysText, untilText } from './time.js';

const blank = () => {
  const d = new Date(Date.now() + 3600000);
  return { time: `${String(d.getHours()).padStart(2, '0')}:00`, label: '', days: [] };
};
const at = (time) => new Date(2000, 0, 1, ...time.split(':').map(Number));

function Until({ alarm }) {
  const now = useTick(5000);
  if (!alarm.enabled) return html`<span>Off</span>`;
  if (!alarm.nextAt || alarm.nextAt <= now) return html`<span>Ringing</span>`;
  return html`<span>${alarm.snoozed ? 'Snoozed, rings ' : ''}${untilText(alarm.nextAt - now)}</span>`;
}

export function Alarms({ ctx, actions, alarms, highlight }) {
  const [form, setForm] = useState(blank);
  const [editing, setEditing] = useState(null);
  const [error, setError] = useState('');
  const timeRef = useRef();

  useEffect(() => {
    // The alarm being edited was deleted: leave edit mode, keeping anything newly typed.
    const gone = editing && alarms && !alarms.some((a) => a.id === editing);
    if (gone) { setEditing(null); setForm(blank()); }
  }, [alarms, editing]);
  useEffect(() => {
    if (highlight) document.querySelector(`[data-alarm="${CSS.escape(highlight)}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [highlight, alarms === null]);

  const submit = (e) => {
    e.preventDefault();
    const time = timeRef.current.value;
    if (!time) return setError('Choose a time first.');
    const keep = editing && alarms.find((a) => a.id === editing);
    actions.saveAlarm({ time, label: form.label.trim() || 'Alarm', days: form.days, enabled: true }, keep?.id);
    setForm(blank());
    setEditing(null);
    setError('');
  };
  const edit = (a) => { setEditing(a.id); setForm({ time: a.time, label: a.label === 'Alarm' ? '' : a.label, days: a.days }); setError(''); };
  const toggleDay = (d) => setForm((f) => ({ ...f, days: f.days.includes(d) ? f.days.filter((x) => x !== d) : [...f.days, d] }));
  const sorted = [...(alarms || [])].sort((a, b) => a.time.localeCompare(b.time) || a.createdAt - b.createdAt);

  return html`<div class="clock-scroll">
    <form class="clock-form card" onSubmit=${submit} aria-label=${editing ? 'Edit alarm' : 'New alarm'}>
      <div class="row wrap">
        <input ref=${timeRef} class="input clock-time-input" type="time" aria-label="Alarm time" value=${form.time} onInput=${(e) => setForm((f) => ({ ...f, time: e.target.value }))} />
        <input class="input grow" type="text" aria-label="Alarm label" placeholder="Label, e.g. Water the plants" maxlength="80" value=${form.label} onInput=${(e) => setForm((f) => ({ ...f, label: e.target.value }))} />
      </div>
      <div class="row wrap">
        <div class="clock-days" role="group" aria-label="Repeat on">${WEEK.map((d) => html`
          <button type="button" class=${cls('clock-day', form.days.includes(d) && 'on')} aria-pressed=${form.days.includes(d)} title=${DAY_NAMES[d]} onClick=${() => toggleDay(d)}>${DAY_NAMES[d]}</button>`)}</div>
        <span class="muted small grow">${daysText(form.days)}</span>
        ${editing && html`<${Button} onClick=${() => { setEditing(null); setForm(blank()); }}>Cancel<//>`}
        <${Button} type="submit" variant="primary" icon=${editing ? 'check' : 'plus'}>${editing ? 'Save alarm' : 'Add alarm'}<//>
      </div>
      ${error && html`<div class="clock-error small">${error}</div>`}
    </form>
    ${alarms && !alarms.length && html`<${EmptyState} icon="alarm-clock" title="No alarms" hint="Set a time above. An alarm rings here and sends a notification, even when Clock is closed." />`}
    <ul class="clock-list">${sorted.map((a) => html`
      <li key=${a.id} data-alarm=${a.id} class=${cls('clock-alarm', !a.enabled && 'off', highlight === a.id && 'mark')}
        onContextMenu=${(e) => ctx.contextMenu(e, [{ label: 'Edit', icon: 'pencil', onClick: () => edit(a) }, { label: 'Delete', icon: 'trash-2', danger: true, onClick: () => actions.removeAlarm(a) }])}
        onKeyDown=${(e) => { if (e.key === 'Delete') { e.preventDefault(); actions.removeAlarm(a); } }}>
        <button type="button" class="clock-alarm-main" title="Edit this alarm" onClick=${() => edit(a)}>
          <span class="clock-alarm-time">${fmt.time(at(a.time))}</span>
          <span class="clock-alarm-text"><strong class="ellipsis">${a.label || 'Alarm'}</strong>
            <span class="small muted">${daysText(a.days)} · <${Until} alarm=${a} /></span></span>
        </button>
        <${Switch} checked=${a.enabled} onChange=${(v) => actions.toggleAlarm(a, v)} label=${html`<span class="clock-sr">${a.label || 'Alarm'} ${a.time} on</span>`} />
        <${IconButton} icon="trash-2" title=${`Delete the ${a.time} alarm`} onClick=${() => actions.removeAlarm(a)} />
      </li>`)}</ul>
  </div>`;
}
