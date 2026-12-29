// Unit converter: type on either side; every other unit is listed underneath.
import { html, usePref, Button, IconButton, cls } from '@os/ui';
import { CATEGORIES, convert } from './units.js';
import { evaluate, format, grouped } from './engine.js';

// Mid-sentence "Kilometres" reads as "kilometres"; Celsius and Fahrenheit are names and stay.
const said = (category, name, n) => {
  if (category === 'temperature') return name;
  const lower = name[0].toLowerCase() + name.slice(1);
  return n === '1' ? lower.replace('feet', 'foot').replace('inches', 'inch').replace(/s(?= per | \(|$)/, '') : lower;
};

const read = (text) => {
  if (!text.trim()) return null;
  try { return evaluate(text); } catch { return undefined; }
};

export function Convert({ ctx }) {
  const [state, setState] = usePref(ctx, 'convert', { category: 'length', side: 'from', text: '1', pairs: {} });
  const category = CATEGORIES[state.category] ? state.category : 'length';
  const cat = CATEGORIES[category];
  const [from, to] = state.pairs[category] || [cat.from, cat.to];
  const set = (patch) => setState({ ...state, ...patch });
  const pair = (a, b) => set({ pairs: { ...state.pairs, [category]: [a, b] } });

  const typed = read(state.text);
  const bad = typed === undefined;
  const source = state.side === 'from' ? from : to;
  const other = (unit) => (typed === null || bad ? '' : format(convert(category, typed, source, unit)));
  const fromText = state.side === 'from' ? state.text : other(from);
  const toText = state.side === 'to' ? state.text : other(to);

  const unitSelect = (value, onChange, label) => html`<select class="input" aria-label=${label} value=${value} onChange=${(e) => onChange(e.target.value)}>
    ${Object.entries(cat.units).map(([id, [name]]) => html`<option key=${id} value=${id} selected=${id === value}>${name}</option>`)}</select>`;

  // The typed number stays with its unit, so swapping never adds rounding noise (5 km stays 5).
  const swap = () => set({ pairs: { ...state.pairs, [category]: [to, from] }, side: state.side === 'from' ? 'to' : 'from' });
  const copy = async () => {
    try { await navigator.clipboard.writeText(toText); ctx.toast(`Copied ${toText}`); } catch { ctx.toast('The browser would not allow copying.'); }
  };

  return html`<div class="calc-convert">
    <div class="calc-chips" role="tablist" aria-label="What to convert">${Object.entries(CATEGORIES).map(([id, c]) => html`
      <button type="button" role="tab" aria-selected=${category === id} class=${cls('calc-chip', category === id && 'active')} onClick=${() => set({ category: id, side: 'from' })}>${c.label}</button>`)}</div>
    <div class="calc-conv-row">
      <div class="calc-conv-side">
        ${unitSelect(from, (u) => pair(u, to), 'From unit')}
        <input class="input calc-conv-value" type="text" aria-label="From value" value=${fromText} onInput=${(e) => set({ side: 'from', text: e.target.value })} />
      </div>
      <${IconButton} icon="repeat" title="Swap units" onClick=${swap} />
      <div class="calc-conv-side">
        ${unitSelect(to, (u) => pair(from, u), 'To unit')}
        <input class="input calc-conv-value" type="text" aria-label="To value" value=${toText} onInput=${(e) => set({ side: 'to', text: e.target.value })} />
      </div>
    </div>
    <div class="calc-conv-note">
      ${bad ? html`<span class="calc-error">That is not a number. Sums like 5*12 work too.</span>`
        : typed !== null ? html`<span>${grouped(fromText)} ${said(category, cat.units[from][0], fromText)} = <strong>${grouped(toText)}</strong> ${said(category, cat.units[to][0], toText)}</span>
          <${Button} small icon="copy" onClick=${copy}>Copy result<//>` : html`<span class="muted">Type a value on either side.</span>`}
    </div>
    ${typed !== null && !bad && html`<table class="grid calc-all"><thead><tr><th>Unit</th><th>Value</th></tr></thead><tbody>
      ${Object.entries(cat.units).filter(([id]) => id !== source).map(([id, [name]]) => html`
        <tr key=${id} class=${cls(id === (state.side === 'from' ? to : from) && 'active')} title="Use as the other unit" onClick=${() => (state.side === 'from' ? pair(from, id) : pair(id, to))}>
          <td>${name}</td><td class="mono">${grouped(other(id))}</td></tr>`)}
    </tbody></table>`}
  </div>`;
}
