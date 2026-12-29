// Find and replace. Matches are painted with the CSS Highlight API, so the text itself is never touched.
import { html, useState, useEffect, useLayoutEffect, useRef, Button, IconButton } from '@os/ui';
import { BLOCKS } from './doc.js';

export function findRanges(root, query, matchCase) {
  if (!query) return [];
  let text = '';
  const map = []; // [start in text, node]
  const walk = (node) => {
    for (const n of node.childNodes) {
      if (n.nodeType === 3) { map.push([text.length, n]); text += n.data; continue; }
      const block = BLOCKS.has(n.nodeName) || n.nodeName === 'BR';
      if (block) text += '\u0000';
      walk(n);
      if (block) text += '\u0000';
    }
  };
  walk(root);
  const norm = (s) => (matchCase ? s : s.toLowerCase()).replace(/\u00a0/g, ' ');
  const hay = norm(text);
  const needle = norm(query);
  if (hay.length !== text.length) return []; // a case change altered the length (rare scripts)
  const locate = (i, end) => {
    let lo = 0;
    let hi = map.length - 1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (end ? map[mid][0] < i : map[mid][0] <= i) lo = mid; else hi = mid - 1; }
    return [map[lo][1], i - map[lo][0]];
  };
  const out = [];
  for (let i = hay.indexOf(needle); i >= 0 && out.length < 5000; i = hay.indexOf(needle, i + needle.length)) {
    const r = document.createRange();
    r.setStart(...locate(i, false));
    r.setEnd(...locate(i + needle.length, true));
    out.push(r);
  }
  return out;
}

function paint(ranges, current) {
  if (!CSS.highlights) return;
  CSS.highlights.delete('writer-find');
  CSS.highlights.delete('writer-find-current');
  if (ranges.length) CSS.highlights.set('writer-find', new Highlight(...ranges));
  if (ranges[current]) {
    const top = new Highlight(ranges[current]);
    top.priority = 1;
    CSS.highlights.set('writer-find-current', top);
  }
}

export function FindBar({ ctx, ed, tick, focusKey, onClose }) {
  const [query, setQuery] = useState(() => ed.selectionText().split('\n')[0].slice(0, 80));
  const [replacement, setReplacement] = useState('');
  const [matchCase, setMatchCase] = useState(false);
  const [state, setState] = useState({ ranges: [], at: 0 });
  const input = useRef();
  const wanted = useRef(0);

  const reveal = (r) => {
    const host = ed.el.closest('.writer-canvas');
    if (!r || !host) return;
    const box = r.getBoundingClientRect();
    const view = host.getBoundingClientRect();
    if (box.top < view.top + 20 || box.bottom > view.bottom - 40) host.scrollTop += box.top - view.top - view.height / 2;
  };
  const search = (at, show) => {
    const ranges = findRanges(ed.el, query, matchCase);
    const i = ranges.length ? ((at % ranges.length) + ranges.length) % ranges.length : 0;
    wanted.current = i;
    setState({ ranges, at: i });
    paint(ranges, i);
    if (show) reveal(ranges[i]);
  };
  useEffect(() => search(0, true), [query, matchCase]);
  useEffect(() => search(wanted.current, false), [tick]);
  // Layout effect: the field must have the keyboard before the next keystroke arrives.
  useLayoutEffect(() => { input.current.focus(); input.current.select(); }, [focusKey]);
  useEffect(() => () => paint([], 0), []);

  const step = (by) => search(state.at + by, true);
  const replaceOne = () => {
    const r = state.ranges[state.at];
    if (!r) return;
    // If the replacement still contains the search words, move past what was just written.
    const again = findRanges(Object.assign(document.createElement('div'), { textContent: replacement }), query, matchCase).length;
    wanted.current = state.at + again;
    ed.replaceRanges([r], replacement);
    // The buttons grey out with nothing left to find; keep the keyboard in the window.
    if (document.activeElement?.tagName === 'BUTTON' && !findRanges(ed.el, query, matchCase).length) ed.focus();
  };
  const replaceAll = () => {
    const n = state.ranges.length;
    if (!n) return;
    ed.replaceRanges(state.ranges, replacement);
    ed.focus(); // the button greys out, which would strand Ctrl+Z and Escape
    ctx.toast(`Replaced ${n} ${n === 1 ? 'match' : 'matches'}`, { action: 'Undo', onAction: ed.undo });
  };
  const keys = (e, enter) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose(); }
    else if (e.key === 'Enter') { e.preventDefault(); enter(e); }
  };
  const { ranges, at } = state;
  return html`<div class="writer-find" role="search">
    <input ref=${input} class="input" aria-label="Find" placeholder="Find" value=${query} onInput=${(e) => setQuery(e.target.value)} onKeyDown=${(e) => keys(e, () => step(e.shiftKey ? -1 : 1))} />
    <span class="muted small writer-count" aria-live="polite">${!query ? '' : ranges.length ? `${at + 1} of ${ranges.length}` : 'No matches'}</span>
    <${IconButton} icon="chevron-up" title="Previous match" disabled=${!ranges.length} onClick=${() => step(-1)} />
    <${IconButton} icon="chevron-down" title="Next match" disabled=${!ranges.length} onClick=${() => step(1)} />
    <label class="small writer-case"><input type="checkbox" checked=${matchCase} onChange=${(e) => setMatchCase(e.target.checked)} />Match case</label>
    <input class="input" aria-label="Replace with" placeholder="Replace with" value=${replacement} onInput=${(e) => setReplacement(e.target.value)} onKeyDown=${(e) => keys(e, replaceOne)} />
    <${Button} small disabled=${!ranges.length} onClick=${replaceOne}>Replace<//>
    <${Button} small disabled=${!ranges.length} onClick=${replaceAll}>Replace all<//>
    <${IconButton} icon="x" title="Close find" onClick=${onClose} />
  </div>`;
}
