// Calculator: standard and scientific, programmer, unit converter, date maths and a function grapher.
import { html, render, useState, useEffect, useRef, usePref, Icon, cls } from '@os/ui';
import { Calc } from './calc.js';
import { Programmer } from './programmer.js';
import { Convert } from './convert.js';
import { Dates } from './dates.js';
import { Graph } from './graph.js';

const TABS = [
  ['calc', 'Calculate', 'calculator', Calc],
  ['programmer', 'Programmer', 'cpu', Programmer],
  ['convert', 'Convert', 'repeat', Convert],
  ['dates', 'Dates', 'calendar', Dates],
  ['graph', 'Graph', 'line-chart', Graph],
];

function App({ ctx }) {
  const [tab, setTab] = usePref(ctx, 'tab', 'calc');
  const [width, setWidth] = useState(800);
  const root = useRef();
  useEffect(() => {
    const ro = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    ro.observe(root.current);
    return () => ro.disconnect();
  }, []);
  const found = TABS.find((t) => t[0] === tab) || TABS[0];
  const View = found[3];
  return html`<div ref=${root} class=${cls('app calc', width < 620 && 'calc-narrow', width < 440 && 'calc-tiny')}>
    <div class="calc-tabs" role="tablist">${TABS.map(([id, label, icon]) => html`
      <button type="button" role="tab" aria-selected=${found[0] === id} title=${label} class=${found[0] === id ? 'active' : ''}
        onClick=${() => setTab(id)}><${Icon} name=${icon} size=${15} /><span>${label}</span></button>`)}</div>
    <div class="calc-body"><${View} ctx=${ctx} width=${width} /></div>
  </div>`;
}

export default function mount(el, ctx) {
  if (!document.getElementById('css-calculator')) document.head.append(Object.assign(document.createElement('link'), { id: 'css-calculator', rel: 'stylesheet', href: '/apps/calculator/style.css' }));
  render(html`<${App} ctx=${ctx} />`, el);
  return () => render(null, el);
}
