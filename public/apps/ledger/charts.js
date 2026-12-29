// Small SVG charts: a donut of spending by category and bars of income and spending by month.
import { html } from '@os/ui';
import { money, monthName } from './model.js';

export function Donut({ slices, total, currency, onPick }) {
  const R = 54;
  const C = 2 * Math.PI * R;
  let done = 0;
  return html`<div class="ledger-donut">
    <svg viewBox="0 0 140 140" width="170" height="170" role="img" aria-label="Spending by category">
      <circle cx="70" cy="70" r=${R} fill="none" stroke="var(--surface-3)" stroke-width="22" />
      ${slices.map((s) => {
        const length = (s.value / total) * C;
        const offset = -done;
        done += length;
        return html`<circle key=${s.name} cx="70" cy="70" r=${R} fill="none" stroke=${s.color} stroke-width="22" stroke-dasharray=${`${Math.max(0, length - 1)} ${C - Math.max(0, length - 1)}`} stroke-dashoffset=${offset} transform="rotate(-90 70 70)" class=${onPick ? 'ledger-slice' : ''} onClick=${() => onPick?.(s.name)}><title>${s.name}: ${money(s.value, currency)}</title></circle>`;
      })}
      <text x="70" y="68" text-anchor="middle" class="ledger-donut-total">${money(total, currency)}</text>
      <text x="70" y="84" text-anchor="middle" class="ledger-donut-label">spent</text>
    </svg>
    <ul class="ledger-legend">${slices.map((s) => html`<li key=${s.name}><button type="button" disabled=${!onPick} onClick=${() => onPick?.(s.name)} title=${onPick ? `Show ${s.name} transactions` : s.name}>
      <span class="ledger-key" style=${`background:${s.color}`}></span><span class="grow ellipsis">${s.name}</span>
      <span class="muted small">${Math.round((s.value / total) * 100)}%</span><strong>${money(s.value, currency)}</strong></button></li>`)}</ul>
  </div>`;
}

const nice = (n) => {
  const base = 10 ** Math.floor(Math.log10(n || 1));
  return [1, 2, 2.5, 5, 10].map((f) => f * base).find((v) => v >= n);
};

export function MonthBars({ months, current, currency, onPick }) {
  const W = 640;
  const H = 200;
  const left = 46;
  const bottom = 22;
  const top = nice(Math.max(1, ...months.flatMap((m) => [m.income, m.spent])));
  const y = (v) => 8 + (H - bottom - 8) * (1 - v / top);
  const step = (W - left) / months.length;
  const short = (v) => (v >= 1000 ? `${+(v / 1000).toFixed(1)}k` : String(+v.toFixed(1)));
  return html`<div class="ledger-bars">
    <svg viewBox=${`0 0 ${W} ${H}`} role="img" aria-label="Income and spending by month">
      ${[0, 0.25, 0.5, 0.75, 1].map((f) => html`<g key=${f}><line x1=${left} x2=${W} y1=${y(top * f)} y2=${y(top * f)} class="ledger-gridline" />
        <text x=${left - 6} y=${y(top * f) + 3} text-anchor="end" class="ledger-axis">${short(top * f)}</text></g>`)}
      ${months.map((m, i) => {
        const x = left + i * step;
        const w = Math.min(18, step / 2 - 4);
        const label = `${monthName(m.month)}: income ${money(m.income, currency)}, spent ${money(m.spent, currency)}`;
        return html`<g key=${m.month} class="ledger-month" role="button" tabindex="0" aria-label=${label} onClick=${() => onPick(m.month)} onKeyDown=${(e) => e.key === 'Enter' && onPick(m.month)}>
          <title>${label}</title>
          <rect x=${x} y="0" width=${step} height=${H} class=${m.month === current ? 'ledger-hit current' : 'ledger-hit'} />
          <rect x=${x + step / 2 - w - 1} y=${y(m.income)} width=${w} height=${y(0) - y(m.income)} rx="2" class="ledger-in" />
          <rect x=${x + step / 2 + 1} y=${y(m.spent)} width=${w} height=${y(0) - y(m.spent)} rx="2" class="ledger-out" />
          <text x=${x + step / 2} y=${H - 6} text-anchor="middle" class="ledger-axis">${monthName(m.month, { month: 'short' })}</text>
        </g>`;
      })}
    </svg>
    <div class="row small muted"><span class="ledger-key ledger-in-key"></span>Income<span class="ledger-key ledger-out-key"></span>Spending<span class="grow"></span>Click a month to open it.</div>
  </div>`;
}
