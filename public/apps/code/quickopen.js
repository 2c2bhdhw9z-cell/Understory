// "Go to file": type parts of a name, pick with the arrows, open with Enter.
import { html, useState, useEffect, useLayoutEffect, useRef, Icon, cls } from '@os/ui';
import { ROOT, nameOf, parentOf, iconFor } from './tree.js';

/** Letters in order; matches in the file name rank above matches spread over the path. */
export function rank(paths, query) {
  const q = query.toLowerCase().replace(/\s+/g, '');
  const inOrder = (text) => { let i = 0; for (const ch of text) if (ch === q[i]) i++; return i >= q.length; };
  return paths.map((path) => {
    const name = nameOf(path).toLowerCase();
    const score = !q ? 1 : name.startsWith(q) ? 4 : name.includes(q) ? 3 : inOrder(name) ? 2 : inOrder(path.toLowerCase()) ? 1 : 0;
    return { path, score };
  }).filter((x) => x.score).sort((a, b) => b.score - a.score || a.path.localeCompare(b.path)).map((x) => x.path);
}

function QuickOpen({ paths, close }) {
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const input = useRef();
  const list = useRef();
  const found = rank(paths, query).slice(0, 50);
  const at = Math.min(index, Math.max(0, found.length - 1));
  useLayoutEffect(() => { input.current.focus(); }, []); // before the first keystroke can arrive
  useEffect(() => { list.current.children[at]?.scrollIntoView({ block: 'nearest' }); }, [at]);
  const onKey = (e) => {
    if (e.key === 'ArrowDown') setIndex((at + 1) % (found.length || 1));
    else if (e.key === 'ArrowUp') setIndex((at + found.length - 1) % (found.length || 1));
    else if (e.key === 'Enter') { if (found[at]) close(found[at]); }
    else return;
    e.preventDefault();
  };
  return html`<h3>Go to file</h3>
    <input ref=${input} class="input" type="text" aria-label="File name" placeholder="Type part of a file name" value=${query}
      onInput=${(e) => { setQuery(e.target.value); setIndex(0); }} onKeyDown=${onKey} />
    <div class="code-quick" role="listbox" aria-label="Files" ref=${list}>
      ${found.map((path, i) => html`<button type="button" role="option" key=${path} aria-selected=${i === at} class=${cls('list-item', i === at && 'active')} onClick=${() => close(path)}>
        <${Icon} name=${iconFor(path)} size=${14} /><span>${nameOf(path)}</span><span class="muted small ellipsis grow">${parentOf(path).startsWith(ROOT) ? parentOf(path).slice(ROOT.length + 1) : parentOf(path)}</span></button>`)}
      ${!found.length && html`<div class="code-hint">No file matches “${query}”.</div>`}
    </div>`;
}

export const quickOpen = (ctx, paths) => ctx.modal(({ close }) => html`<${QuickOpen} paths=${paths} close=${close} />`);
