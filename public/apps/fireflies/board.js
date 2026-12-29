// The night garden: squares are buttons, fireflies glide above them, light beams are drawn in SVG.
import { html, cls } from '@os/ui';
import { flash } from './engine.js';
import { isTouch } from '/core/device.js';

const NAMES = { '.': 'grass', T: 'tree', '~': 'pond', m: 'moss' };
const COLOR = { a: 'amber', b: 'blue' };

export const Tree = () => html`<svg viewBox="0 0 40 40" aria-hidden="true"><path d="M20 3 30 17h-5l8 11h-9l9 0H7l9 0H7l8-11h-5Z" fill="#2f6b45"/><path d="M20 3 30 17h-5l8 11H20Z" fill="#255637"/><rect x="17.500" y="28" width="5" height="9" rx="1" fill="#6b4a33"/></svg>`;
export const Bloom = ({ color }) => html`<svg class=${`fireflies-bloom ${COLOR[color]}`} viewBox="0 0 40 40" aria-hidden="true">
  ${[0, 72, 144, 216, 288].map((r) => html`<ellipse cx="20" cy="10" rx="5.500" ry="9" transform=${`rotate(${r} 20 20)`} />`)}<circle cx="20" cy="20" r="5" /></svg>`;

export function Board({ p, pos, effect, hint, cursor, look, onCell, onHover, onHold }) {
  const { w, h } = p;
  const at = (i) => ({ x: (i % w) + 0.5, y: Math.floor(i / w) + 0.5 });
  const percent = (i) => `left:${(at(i).x / w) * 100}%;top:${(at(i).y / h) * 100}%;--cell:${100 / w}cqw`;
  // What would happen if the lantern were lit where the pointer or cursor is.
  const preview = look === null || look === undefined ? null : flash(p, pos, look);

  // A finger cannot hover: it holds a square to see where the fireflies would go, and taps to light it.
  const mouse = (e, to) => { if (e.pointerType !== 'touch') onHover?.(to); };
  const hold = (e, i) => { if (isTouch()) { e.preventDefault(); onHold?.(i); } };
  return html`<div class="fireflies-board" role="grid" aria-label="Night garden" style=${`--w:${w};--h:${h}`} onPointerLeave=${(e) => mouse(e, null)}>
    <div class="fireflies-cells">
      ${p.terrain.map((t, i) => {
        const bloom = p.blooms.find((b) => b.at === i);
        const fly = pos.indexOf(i);
        const label = `Row ${Math.floor(i / w) + 1}, column ${(i % w) + 1}: ${[fly >= 0 && `${COLOR[p.flies[fly].color]} firefly`, bloom && `${COLOR[bloom.color]} bloom`, !bloom && fly < 0 && NAMES[t], (bloom || fly >= 0) && t !== '.' && NAMES[t]].filter(Boolean).join(' on ')}`;
        return html`<button type="button" tabindex="-1" data-cell=${i} aria-label=${label}
          class=${cls('fireflies-cell', `t-${NAMES[t]}`, (i + Math.floor(i / w)) % 2 && 'odd', i === cursor && 'cursor', i === hint && 'hint')}
          onMouseDown=${(e) => e.preventDefault()} onPointerEnter=${(e) => mouse(e, i)} onClick=${() => onCell(i)} onContextMenu=${(e) => hold(e, i)}>
          ${t === 'T' && html`<${Tree} />`}${bloom && html`<${Bloom} color=${bloom.color} />`}
        </button>`;
      })}
    </div>
    <svg class="fireflies-beams" viewBox=${`0 0 ${w} ${h}`} aria-hidden="true">
      ${preview?.moved > 0 && preview.called.map((c) => {
        const from = at(pos[c.fly]);
        const to = at(preview.next[c.fly]);
        const l = at(look);
        return html`<g class="fireflies-preview"><line x1=${l.x} y1=${l.y} x2=${from.x} y2=${from.y} /><circle cx=${to.x} cy=${to.y} r="0.200" /></g>`;
      })}
      ${effect && html`<g class="fireflies-flash" key=${effect.n}>${effect.beams.map((b) => html`<line x1=${at(effect.at).x} y1=${at(effect.at).y}
        x2=${at(effect.at).x + b.dx * b.reach} y2=${at(effect.at).y + b.dy * b.reach} />`)}<circle cx=${at(effect.at).x} cy=${at(effect.at).y} r="0.420" /></g>`}
    </svg>
    ${pos.map((square, i) => {
      const color = p.flies[i].color;
      const home = p.blooms.some((b) => b.at === square && b.color === color);
      return html`<span key=${i} class=${cls('fireflies-fly', COLOR[color], home && 'home')} data-fly=${i} data-at=${square} style=${percent(square)} aria-hidden="true"><i></i></span>`;
    })}
  </div>`;
}
