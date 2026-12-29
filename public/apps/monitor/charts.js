/** The two small charts of Monitor: round-trip time over the last two minutes, and storage by kind. */
import { html, useState, fmt } from '@os/ui';
import { isTouch } from '/core/device.js';

export const KIND_COLORS = {
  Images: '#3f9bd1', Audio: '#b852b8', Video: '#d9533f', Text: '#6fb54e', Other: '#8d9aa8',
  'App data': '#e59a2c', 'Old versions': '#26a88d', Trash: '#8b6f52',
};

export const SAMPLES = 60;

const ceiling = (v) => [20, 50, 100, 200, 500, 1000, 2000, 5000, 10000].find((c) => v <= c) || Math.ceil(v / 10000) * 10000;

/** samples: oldest first, { at, ms } with ms null for a request that failed. label(t) formats the moment. */
export function LatencyChart({ samples: taken, label }) {
  // A finger has no hover: tapping the graph reads the check under it.
  const [picked, setPicked] = useState(null);
  const read = (s) => `${s.ms === null ? 'No answer' : `${s.ms} ms`} at ${label(s.at)}`;
  const chosen = taken.find((s) => s.at === picked);
  const samples = taken.map((s) => s.ms);
  const ok = samples.filter((v) => v !== null);
  const top = ceiling(Math.max(1, ...ok));
  const x = (i) => ((SAMPLES - samples.length + i) / (SAMPLES - 1)) * 600;
  const y = (v) => 96 - (v / top) * 90;
  const runs = [];
  samples.forEach((v, i) => {
    if (v === null) return runs.push([]);
    if (!runs.length) runs.push([]);
    runs.at(-1).push([x(i), y(v)]);
  });
  const line = (r) => r.map(([a, b]) => `${a.toFixed(1)},${b.toFixed(1)}`).join(' ');
  return html`<div class="monitor-graph">
    <span class="monitor-axis">${top} ms</span>
    <svg viewBox="0 0 600 100" preserveAspectRatio="none" role="img" aria-label=${`Response time over the last ${samples.length} checks, at most ${ok.length ? Math.max(...ok) : 0} milliseconds`}>
      ${[6, 51, 96].map((g) => html`<line x1="0" x2="600" y1=${g} y2=${g} class="monitor-gridline" vector-effect="non-scaling-stroke" />`)}
      ${runs.filter((r) => r.length).map((r) => html`
        <polygon class="monitor-area" points=${`${r[0][0].toFixed(1)},96 ${line(r)} ${r.at(-1)[0].toFixed(1)},96`} />
        <polyline class="monitor-line" points=${line(r.length === 1 ? [[r[0][0] - 5, r[0][1]], r[0]] : r)} vector-effect="non-scaling-stroke" />`)}
      ${samples.map((v, i) => v === null && html`<line x1=${x(i)} x2=${x(i)} y1="6" y2="96" class="monitor-lost" vector-effect="non-scaling-stroke" />`)}
      ${taken.map((s, i) => html`<rect key=${s.at} class="monitor-hit" x=${x(i) - 5} y="0" width="10" height="100" onClick=${isTouch() ? () => setPicked(s.at) : undefined}><title>${read(s)}</title></rect>`)}
    </svg>
    <span class="monitor-axis">0 ms</span>
    ${isTouch() && html`<span class="monitor-picked" role="status">${chosen ? read(chosen) : 'Tap the graph to read one check.'}</span>`}
  </div>`;
}

export function StorageChart({ storage }) {
  const parts = Object.entries(storage).filter(([, bytes]) => bytes > 0).sort((a, b) => b[1] - a[1]);
  const total = parts.reduce((s, [, b]) => s + b, 0);
  if (!total) return html`<p class="muted">Nothing stored yet. Files and app data will be counted here.</p>`;
  const C = 2 * Math.PI * 42;
  let done = 0;
  return html`<div class="monitor-donut">
    <svg viewBox="0 0 100 100" role="img" aria-label=${`Storage by kind, ${fmt.bytes(total)} in all`}>
      ${parts.map(([kind, bytes]) => {
        const len = (bytes / total) * C;
        const el = html`<circle key=${kind} cx="50" cy="50" r="42" fill="none" stroke=${KIND_COLORS[kind] || '#888'} stroke-width="13"
          stroke-dasharray=${`${Math.max(0.6, len - (parts.length > 1 ? 0.8 : 0))} ${C}`} stroke-dashoffset=${-done} transform="rotate(-90 50 50)"><title>${kind}: ${fmt.bytes(bytes)}</title></circle>`;
        done += len;
        return el;
      })}
      <text x="50" y="50" class="monitor-total">${fmt.bytes(total)}</text>
      <text x="50" y="62" class="monitor-sub">in all</text>
    </svg>
    <ul>${parts.map(([kind, bytes]) => html`<li key=${kind}><span class="monitor-dot" style=${`background:${KIND_COLORS[kind] || '#888'}`}></span><span class="grow">${kind}</span><span class="muted">${fmt.bytes(bytes)}</span></li>`)}</ul>
  </div>`;
}
