// The completed-this-week chart and the "pick a date" dialog.
import { html, useState, useEffect, useRef, Button, fmt } from '@os/ui';
import { iso, addDays, nextMonday, parseISO, isDate } from './model.js';

export function WeekChart({ tasks, today }) {
  const days = Array.from({ length: 7 }, (_, i) => addDays(today, i - 6));
  const counts = days.map((day) => tasks.filter((t) => t.done && t.doneAt && iso(t.doneAt) === day).length);
  const total = counts.reduce((a, b) => a + b, 0);
  const most = Math.max(1, ...counts);
  return html`<div class="tasks-week" aria-label="Completed in the last 7 days">
    <div class="tasks-week-total"><strong>${total}</strong><span>done in the last 7 days</span></div>
    ${days.map((day, i) => {
      const name = parseISO(day).toLocaleDateString([], { weekday: 'short' });
      return html`<div class=${day === today ? 'tasks-week-day today' : 'tasks-week-day'} key=${day} title=${`${counts[i]} done on ${fmt.shortDate(parseISO(day))}`}>
        <span>${counts[i] || ''}</span><i><b style=${`height:${(100 * counts[i]) / most}%`}></b></i><span>${name}</span></div>`;
    })}
  </div>`;
}

/** Resolves with 'YYYY-MM-DD', or null when cancelled. */
export function askDate(ctx, value) {
  return ctx.modal(({ close }) => {
    const [day, setDay] = useState(value);
    const input = useRef();
    useEffect(() => input.current.focus(), []);
    const today = iso();
    return html`<form class="col tasks-datedialog" onSubmit=${(e) => { e.preventDefault(); if (isDate(day)) close(day); }}>
      <h3>Pick a date</h3>
      <input ref=${input} class="input" type="date" aria-label="Date" value=${day} onInput=${(e) => setDay(e.target.value)} />
      <div class="quick">${[['Today', today], ['Tomorrow', addDays(today, 1)], ['Next week', nextMonday(today)], ['In a month', addDays(today, 30)]].map(([label, d]) => html`
        <${Button} small key=${label} onClick=${() => close(d)}>${label}<//>`)}</div>
      <div class="actions"><${Button} onClick=${() => close(null)}>Cancel<//><button class="btn btn-primary" disabled=${!isDate(day)}>Set date</button></div>
    </form>`;
  });
}
