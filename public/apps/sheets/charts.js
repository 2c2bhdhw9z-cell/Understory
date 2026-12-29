// Bar, line and pie charts drawn as SVG from a block of cells, so they change as the cells do.
import { html, useState, IconButton, cls } from '@os/ui';
import { DateVal, cellName, general, textOf } from './formula.js';
import { isTouch, isPhone } from '/core/device.js';
import { rectName, display } from './model.js';

const COLORS = ['var(--accent)', '#5b9bd5', '#e8a23d', '#d6739b', '#9b85d0', '#d9795d', '#4fb3a0', '#b8a63f'];
export const CHART_TYPES = [['bar', 'Bar chart', 'bar-chart-3'], ['line', 'Line chart', 'line-chart'], ['pie', 'Pie chart', 'pie-chart']];

/** Headings and first-column names become labels; every column with numbers becomes a series. */
export function chartData(calc, sheet, range) {
  let grid = [];
  for (let r = range.r1; r <= range.r2; r++) {
    const row = [];
    for (let c = range.c1; c <= range.c2; c++) {
      const v = calc.value(sheet, r, c);
      const cell = sheet.cells[cellName(r, c)];
      row.push({ v: v === '' ? null : v, text: cell ? display(v, cell.s, cell.v).text : '' });
    }
    grid.push(row);
  }
  // A single row of numbers reads left to right.
  const flipped = grid.length <= 2 && (grid[0]?.length || 0) > 2;
  if (flipped) grid = grid[0].map((_, j) => grid.map((row) => row[j]));
  const isNum = (x) => typeof x.v === 'number';
  const isText = (x) => typeof x.v === 'string' || x.v instanceof DateVal;
  const width = grid[0]?.length || 0;
  const header = grid.length > 1 && grid[0].some((x) => typeof x.v === 'string') && !grid[0].slice(width > 1 ? 1 : 0).some(isNum);
  const body = header ? grid.slice(1) : grid;
  const labelled = width > 1 && body.some((row) => isText(row[0])) && !body.some((row) => isNum(row[0]));
  const series = [];
  for (let j = labelled ? 1 : 0; j < width; j++) {
    if (!body.some((row) => isNum(row[j]))) continue;
    series.push({ name: header && grid[0][j].v !== null ? textOf(grid[0][j].v) : `Series ${series.length + 1}`, values: body.map((row) => (isNum(row[j]) ? row[j].v : null)) });
  }
  let labels = body.map((row, i) => (labelled ? row[0].text || String(i + 1) : String(i + 1)));
  // Rows with neither a label nor a number only add gaps.
  const keep = body.map((row) => row.some((x) => x.v !== null));
  labels = labels.filter((_, i) => keep[i]);
  for (const s of series) s.values = s.values.filter((_, i) => keep[i]);
  return { labels, series };
}

function niceStep(span) {
  const raw = span / 4 || 1;
  const mag = 10 ** Math.floor(Math.log10(raw));
  return [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw);
}
const short = (n) => (Math.abs(n) >= 1e6 ? general(n / 1e6) + 'M' : Math.abs(n) >= 1e4 ? general(n / 1e3) + 'k' : general(n));
const clip = (s, n) => (s.length > n ? s.slice(0, Math.max(1, n - 1)) + '…' : s);

export function ChartSvg({ data, type, w, h }) {
  const { labels, series } = data;
  if (!series.length) return html`<div class="sheets-nochart">No numbers in this range.</div>`;
  if (type === 'pie') {
    const parts = series[0].values.map((v, i) => ({ v: v > 0 ? v : 0, label: labels[i], i })).filter((p) => p.v > 0);
    const total = parts.reduce((s, p) => s + p.v, 0);
    if (!total) return html`<div class="sheets-nochart">A pie needs numbers above zero.</div>`;
    const R = Math.max(30, Math.min(h / 2 - 10, w / 4));
    const cx = R + 12;
    const cy = h / 2;
    let a = -Math.PI / 2;
    const at = (angle) => `${cx + R * Math.cos(angle)} ${cy + R * Math.sin(angle)}`;
    const slices = parts.map((p, k) => {
      const next = a + (p.v / total) * Math.PI * 2;
      const tip = `${p.label}: ${general(p.v)} (${((p.v / total) * 100).toFixed(1)}%)`;
      const fill = COLORS[k % COLORS.length];
      const el = parts.length === 1
        ? html`<circle cx=${cx} cy=${cy} r=${R} style=${{ fill }}><title>${tip}</title></circle>`
        : html`<path d=${`M${cx} ${cy}L${at(a)}A${R} ${R} 0 ${next - a > Math.PI ? 1 : 0} 1 ${at(next)}Z`} style=${{ fill, stroke: 'var(--surface)' }}><title>${tip}</title></path>`;
      a = next;
      return el;
    });
    const room = Math.max(1, Math.floor((h - 8) / 18));
    const lx = cx + R + 18;
    return html`<svg width=${w} height=${h} role="img" aria-label="Pie chart">${slices}
      ${parts.slice(0, room).map((p, k) => html`<g transform=${`translate(${lx} ${Math.max(6, cy - (Math.min(room, parts.length) * 18) / 2) + k * 18})`}>
        <rect width="10" height="10" y="2" rx="2" style=${{ fill: COLORS[k % COLORS.length] }} />
        <text x="16" y="11">${clip(p.label, Math.floor((w - lx - 70) / 7))} · ${Math.round((p.v / total) * 100)}%</text></g>`)}</svg>`;
  }
  const all = series.flatMap((s) => s.values).filter((v) => v !== null);
  let lo = Math.min(0, ...all);
  let hi = Math.max(0, ...all);
  if (hi === lo) hi = lo + 1;
  const step = niceStep(hi - lo);
  lo = Math.floor(lo / step) * step;
  hi = Math.ceil(hi / step) * step;
  const legend = series.length > 1 || series[0].name !== 'Series 1' ? 20 : 4;
  const left = 46;
  const bottom = 22;
  const pw = w - left - 10;
  const ph = h - legend - bottom - 8;
  const y = (v) => legend + 4 + ph - ((v - lo) / (hi - lo)) * ph;
  const slot = pw / Math.max(1, labels.length);
  const ticks = [];
  for (let v = lo; v <= hi + step / 2; v += step) ticks.push(parseFloat(v.toPrecision(12)));
  const every = Math.ceil(44 / slot) || 1;
  const bar = Math.max(1, (slot * 0.74) / series.length);
  let lx = left;
  return html`<svg width=${w} height=${h} role="img" aria-label=${type === 'bar' ? 'Bar chart' : 'Line chart'}>
    ${ticks.map((v) => html`<line x1=${left} x2=${w - 10} y1=${y(v)} y2=${y(v)} class=${v === 0 ? 'sheets-zero' : 'sheets-gridline'} /><text x=${left - 6} y=${y(v) + 4} text-anchor="end">${short(v)}</text>`)}
    ${labels.map((label, i) => i % every === 0 && html`<text x=${left + slot * (i + 0.5)} y=${h - 6} text-anchor="middle">${clip(label, Math.max(3, Math.floor((slot * every) / 5.8)))}</text>`)}
    ${type === 'bar' && series.map((s, k) => s.values.map((v, i) => v !== null && html`<rect x=${left + slot * i + slot * 0.13 + bar * k} width=${Math.max(1, bar - 1)} rx="2"
      y=${Math.min(y(v), y(0))} height=${Math.abs(y(v) - y(0))} style=${{ fill: COLORS[k % COLORS.length] }}><title>${`${labels[i]} · ${s.name}: ${general(v)}`}</title></rect>`))}
    ${type === 'line' && series.map((s, k) => {
      let pen = 'M';
      let d = '';
      s.values.forEach((v, i) => { if (v === null) { pen = 'M'; return; } d += `${pen}${left + slot * (i + 0.5)} ${y(v)}`; pen = 'L'; });
      return html`<path d=${d} fill="none" stroke-width="2.5" stroke-linejoin="round" style=${{ stroke: COLORS[k % COLORS.length] }} />
        ${s.values.map((v, i) => v !== null && html`<circle cx=${left + slot * (i + 0.5)} cy=${y(v)} r="3.5" style=${{ fill: COLORS[k % COLORS.length] }}><title>${`${labels[i]} · ${s.name}: ${general(v)}`}</title></circle>`)}`;
    })}
    ${legend > 4 && series.map((s, k) => {
      const name = clip(s.name, 16);
      const at = lx;
      lx += 26 + name.length * 7;
      return html`<g transform=${`translate(${at} 4)`}><rect width="10" height="10" y="1" rx="2" style=${{ fill: COLORS[k % COLORS.length] }} /><text x="14" y="10">${name}</text></g>`;
    })}
  </svg>`;
}

/** A chart floating over the sheet: drag it by its title, resize from the corner. */
export function ChartCard({ ctx, ctl, chart }) {
  const { S } = ctl;
  const [live, setLive] = useState(null);
  const box = { ...chart, ...live };
  // On a phone a chart is never drawn wider than the screen, or its buttons could not be reached.
  if (isPhone() && ctl.dom.scroll) box.w = Math.min(box.w, ctl.dom.scroll.clientWidth - 54);
  const sheet = ctl.sheet();
  const data = chartData(ctl.values(), sheet, chart.range);
  const title = chart.title || (data.series.length === 1 && data.series[0].name !== 'Series 1' ? data.series[0].name : `Chart of ${rectName(chart.range)}`);
  const selected = S.chart === chart.id;

  const select = () => { ctl.commit(); S.chart = chart.id; ctl.focusGrid(); ctl.redraw(); };
  const grab = (kind) => (e) => {
    if (e.button !== 0 || e.target.closest('button')) return;
    e.preventDefault();
    e.stopPropagation();
    select();
    const from = { x: e.clientX, y: e.clientY };
    let next = null;
    const move = (ev) => {
      const dx = ev.clientX - from.x;
      const dy = ev.clientY - from.y;
      next = kind === 'move' ? { x: Math.max(0, chart.x + dx), y: Math.max(0, chart.y + dy) } : { w: Math.max(240, chart.w + dx), h: Math.max(160, chart.h + dy) };
      setLive(next);
    };
    const up = () => {
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', up);
      if (next) ctl.updateChart(chart.id, next);
      setLive(null);
    };
    addEventListener('pointermove', move);
    addEventListener('pointerup', up);
  };
  const rename = async () => {
    const name = await ctx.prompt('Chart title', { title: 'Rename chart', value: title, ok: 'Rename', allowEmpty: true });
    if (name !== null) ctl.updateChart(chart.id, { title: name.trim() });
    ctl.focusGrid();
  };

  return html`<figure class=${cls('sheets-chart', selected && 'on')} aria-label=${title} style=${{ left: box.x + 'px', top: box.y + 'px', width: box.w + 'px', height: box.h + 'px' }}
      onPointerDown=${(e) => { e.stopPropagation(); if (!e.target.closest('button')) select(); }} onDblClick=${(e) => e.stopPropagation()}
      onContextMenu=${(e) => { e.preventDefault(); e.stopPropagation(); select(); ctx.contextMenu(e, [
        ...CHART_TYPES.map(([type, label]) => ({ label, checked: chart.type === type, onClick: () => ctl.updateChart(chart.id, { type }) })),
        'separator', { label: 'Rename…', icon: 'pencil', onClick: rename }, { label: 'Delete chart', icon: 'trash-2', danger: true, onClick: () => ctl.removeChart(chart.id) },
      ]); }}>
    <figcaption onPointerDown=${grab('move')}>
      <span class="ellipsis" title="Double-click to rename" onDblClick=${rename}>${title}</span>
      <span class="sheets-chartbtns" onMouseDown=${(e) => e.preventDefault()}>
        ${CHART_TYPES.map(([type, label, icon]) => html`<${IconButton} icon=${icon} size=${14} title=${label} active=${chart.type === type} onClick=${() => ctl.updateChart(chart.id, { type })} />`)}
        <${IconButton} icon="x" size=${14} title="Delete chart" onClick=${() => ctl.removeChart(chart.id)} />
      </span>
    </figcaption>
    <${ChartSvg} data=${data} type=${chart.type} w=${box.w - 14} h=${box.h - (isTouch() ? 52 : 42)} />
    <span class="sheets-grow" title="Drag to resize" onPointerDown=${grab('size')}></span>
  </figure>`;
}
