// The soil, drawn in SVG: terrain, roots, pockets, and a clear click target on every square.
import { html, cls } from '@os/ui';
import { W, H, N, SEEDS, STONE, WATER, CLAY, COMPOST, TERRAIN, neighbours, costOf } from './engine.js';

const S = 48;
export const WHO = ['your', "the computer's"];
const cx = (i) => (i % W) * S + S / 2;
const cy = (i) => Math.floor(i / W) * S + S / 2;

export function cellLabel(s, i) {
  const what = s.own[i] ? `${WHO[s.own[i] - 1]} ${SEEDS[s.own[i] - 1] === i ? 'seedling' : 'root'}`
    : s.terrain[i] === WATER ? (s.drops[i] ? `water, ${s.drops[i]} drops` : 'dry pocket') : TERRAIN[s.terrain[i]];
  return `Row ${Math.floor(i / W) + 1}, column ${(i % W) + 1}: ${what}`;
}

function Ground({ s, i }) {
  const x = (i % W) * S;
  const y = Math.floor(i / W) * S;
  const t = s.terrain[i];
  const odd = (i % W + Math.floor(i / W)) % 2;
  return html`<g>
    <rect x=${x} y=${y} width=${S} height=${S} class=${cls('rootbound-soil', t === CLAY ? 'clay' : 'loam', odd && 'odd')} />
    ${t === CLAY && html`<path class="rootbound-grain" d=${`M${x + 6} ${y + 14}h14M${x + 24} ${y + 28}h18M${x + 8} ${y + 39}h12`} />`}
    ${t === STONE && html`<path class="rootbound-stone" d=${`M${x + 7} ${y + 31}l6-18 17-6 12 13-4 18-18 4z`} /><path class="rootbound-shine" d=${`M${x + 14} ${y + 15}l14-5`} />`}
    ${t === COMPOST && html`<g class="rootbound-compost"><ellipse cx=${x + 24} cy=${y + 30} rx="17" ry="11" /><circle cx=${x + 17} cy=${y + 25} r="3" /><circle cx=${x + 29} cy=${y + 31} r="3" /><circle cx=${x + 30} cy=${y + 21} r="2.500" /></g>`}
    ${t === WATER && html`<g class=${cls('rootbound-pocket', !s.drops[i] && 'dry')}>
      <ellipse cx=${x + 24} cy=${y + 24} rx=${13 + Math.min(10, s.drops[i])} ry=${11 + Math.min(9, s.drops[i]) * 0.8} />
      <text x=${x + 24} y=${y + 29}>${s.drops[i] || ''}</text></g>`}
  </g>`;
}

export function Soil({ s, can, hint, cursor, onCell }) {
  const fresh = new Set([...(s.last[0]?.grew || []), ...(s.last[1]?.grew || []), ...s.current.grew]);
  const justDrank = s.current.grew.length && !s.over ? {} : (s.last[s.over ? s.turn : 1 - s.turn]?.drank || {});
  const cells = [...Array(N).keys()];
  return html`<svg class="rootbound-board" viewBox=${`0 -18 ${W * S} ${H * S + 18}`} role="grid" aria-label="Soil">
    <rect x="0" y="-18" width=${W * S} height="18" class="rootbound-surface" />
    ${cells.map((i) => html`<${Ground} s=${s} i=${i} />`)}
    ${cells.filter((i) => s.own[i] && s.parent[i] >= 0).map((i) => html`<line key=${i} class=${cls('rootbound-root', s.own[i] === 1 ? 'you' : 'foe', fresh.has(i) && 'fresh')}
      x1=${cx(s.parent[i])} y1=${cy(s.parent[i])} x2=${cx(i)} y2=${cy(i)} pathLength="1" />`)}
    ${cells.filter((i) => s.own[i]).map((i) => html`<circle class=${cls('rootbound-knot', s.own[i] === 1 ? 'you' : 'foe')} cx=${cx(i)} cy=${cy(i)}
      r=${neighbours[i].some((n) => s.terrain[n] === WATER) ? 9 : 6} />`)}
    ${(s.last[1]?.grew || []).map((i) => html`<circle class="rootbound-newest" cx=${cx(i)} cy=${cy(i)} r="13"><title>Grown on the computer's last turn</title></circle>`)}
    ${SEEDS.map((i, p) => html`<g class=${cls('rootbound-seed', p ? 'foe' : 'you')} transform=${`translate(${cx(i)} ${cy(i)})`}>
      <path class="stem" d="M0 0V-30" /><path d="M0-30C-5-42-20-38-20-30C-14-22-4-24 0-30Z" /><path d="M0-30C5-42 20-38 20-30C14-22 4-24 0-30Z" /><circle r="10" />
      <text y="4">${p ? 'C' : 'Y'}</text></g>`)}
    ${can.map((i) => html`<g class="rootbound-can"><circle cx=${cx(i)} cy=${cy(i)} r="10" />${costOf(s, i) === 2 && html`<text x=${cx(i)} y=${cy(i) + 4}>2</text>`}</g>`)}
    ${hint.map((i, n) => html`<g class="rootbound-hintmark"><circle cx=${cx(i)} cy=${cy(i)} r="15" /><text x=${cx(i)} y=${cy(i) + 5}>${n + 1}</text></g>`)}
    ${Object.entries(justDrank).map(([i, n]) => html`<text key=${`${s.round}-${s.turn}-${i}`} class=${cls('rootbound-gain', (s.over ? s.turn : 1 - s.turn) ? 'foe' : 'you')} x=${Math.min(cx(+i) + 14, W * S - 16)} y=${cy(+i) - 12}>+${n}</text>`)}
    ${cursor !== null && html`<rect class="rootbound-cursor" x=${(cursor % W) * S + 2} y=${Math.floor(cursor / W) * S + 2} width=${S - 4} height=${S - 4} rx="8" />`}
    ${cells.map((i) => html`<rect class="rootbound-hit" data-cell=${i} x=${(i % W) * S} y=${Math.floor(i / W) * S} width=${S} height=${S}
      role="gridcell" aria-label=${cellLabel(s, i)} onClick=${() => onCell(i)}><title>${cellLabel(s, i)}</title></rect>`)}
  </svg>`;
}
