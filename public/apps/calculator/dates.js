// Date calculator: how long between two days, and what day comes a while after (or before) another.
import { html, usePref, Button, Segmented, fmt } from '@os/ui';
import { between, addTo, longDate } from './datemath.js';

const plural = (n, word) => `${n.toLocaleString('en')} ${word}${n === 1 ? '' : 's'}`;

export function Dates({ ctx }) {
  const today = fmt.iso();
  const [s, setS] = usePref(ctx, 'dates', {});
  const set = (patch) => setS({ ...s, ...patch });
  const a = s.a ?? today;
  const b = s.b ?? today;
  const start = s.start ?? today;
  const op = s.op || 'add';
  const amounts = s.amounts || {};
  const gap = between(a, b, s.inclusive);
  const clean = Object.fromEntries(['years', 'months', 'weeks', 'days'].map((k) => [k, Math.min(100000, Math.max(0, Math.round(Number(amounts[k]) || 0)))]));
  const result = addTo(start, clean, op === 'add' ? 1 : -1);
  const fromToday = result && between(today, result);

  const dateInput = (label, value, key) => html`<label class="calc-field"><span>${label}</span>
    <input class="input" type="date" value=${value} onInput=${(e) => set({ [key]: e.target.value })} /></label>`;

  return html`<div class="calc-dates">
    <section class="card">
      <h3>Days between two dates</h3>
      <div class="calc-fields">
        ${dateInput('From', a, 'a')}
        ${dateInput('To', b, 'b')}
      </div>
      <label class="calc-check"><input type="checkbox" checked=${!!s.inclusive} onChange=${(e) => set({ inclusive: e.target.checked })} /> Count the last day too</label>
      ${!gap ? html`<div class="muted">Pick both dates.</div>` : html`<div class="calc-big" data-testid="gap">${plural(gap.days, 'day')}</div>
        <ul class="calc-facts">
          <li>${[gap.years && plural(gap.years, 'year'), gap.months && plural(gap.months, 'month'), plural(gap.monthDays, 'day')].filter(Boolean).join(', ')}</li>
          <li>${plural(gap.weeks, 'week')} and ${plural(gap.weekDays, 'day')}</li>
          <li>${plural(gap.weekdays, 'weekday')} (Monday to Friday)</li>
          ${gap.backwards && html`<li class="muted">“To” is earlier than “From”.</li>`}
        </ul>`}
      <${Button} small variant="ghost" icon="rotate-ccw" onClick=${() => set({ a: undefined, b: undefined, inclusive: false })}>Reset to today<//>
    </section>
    <section class="card">
      <h3>Add or subtract</h3>
      <div class="calc-fields">
        ${dateInput('Start date', start, 'start')}
        <label class="calc-field"><span>Direction</span>
          <${Segmented} value=${op} onChange=${(v) => set({ op: v })} options=${[{ value: 'add', label: 'Add' }, { value: 'subtract', label: 'Subtract' }]} /></label>
      </div>
      <div class="calc-fields calc-fields-4">${['years', 'months', 'weeks', 'days'].map((k) => html`
        <label class="calc-field"><span>${k[0].toUpperCase() + k.slice(1)}</span>
          <input class="input" type="number" min="0" max="100000" inputmode="numeric" value=${amounts[k] ?? ''} placeholder="0" onInput=${(e) => set({ amounts: { ...amounts, [k]: e.target.value } })} /></label>`)}</div>
      ${!result ? html`<div class="muted">Pick a start date within the years 1 to 9999.</div>` : html`
        <div class="calc-big" data-testid="result-date">${longDate(result)}</div>
        <div class="muted">${result === today ? 'That is today.' : fromToday.backwards ? `${plural(fromToday.days, 'day')} ago` : `in ${plural(fromToday.days, 'day')}`}</div>`}
      <${Button} small variant="ghost" icon="rotate-ccw" onClick=${() => set({ start: undefined, amounts: {}, op: 'add' })}>Reset<//>
    </section>
  </div>`;
}
