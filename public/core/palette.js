/** Ctrl+K: one box to search apps, files and everything apps store. */
import { html, useState, useEffect, useRef, Icon, cls } from '@os/ui';
import { api } from './api.js';
import { apps } from './apps.js';

export function Palette({ close }) {
  const [q, setQ] = useState('');
  const [found, setFound] = useState([]);
  const [index, setIndex] = useState(0);
  const ref = useRef();
  useEffect(() => ref.current.focus(), []);
  useEffect(() => {
    if (!q.trim()) { setFound([]); return; }
    let alive = true;
    const t = setTimeout(() => api.get(`/api/search?q=${encodeURIComponent(q)}`).then((r) => alive && setFound(r)), 120);
    return () => { alive = false; clearTimeout(t); };
  }, [q]);

  const needle = q.trim().toLowerCase();
  const appHits = apps.list()
    .filter((a) => !a.hidden && (!needle || (a.name + ' ' + (a.description || '')).toLowerCase().includes(needle)))
    .slice(0, needle ? 5 : 8)
    .map((a) => ({ key: 'app:' + a.id, label: 'App', title: a.name, snippet: a.description, icon: apps.iconUrl(a), run: () => apps.open(a.id) }));
  const items = [...appHits, ...found.map((r) => ({
    key: r.type + (r.path || r.id), label: r.label, title: r.title, snippet: r.snippet,
    glyph: r.type === 'file' ? (r.isDir ? 'folder' : 'file-text') : null,
    icon: r.type === 'doc' && apps.get(r.app) ? apps.iconUrl(apps.get(r.app)) : null,
    run: () => (r.type === 'file' ? apps.openPath(r.path, { isDir: r.isDir }) : apps.open(r.app, { id: r.id, collection: r.collection })),
  }))];
  const selected = Math.min(index, items.length - 1);
  const run = (item) => { close(); item.run(); };
  const onKey = (e) => {
    if (e.key === 'Escape') close();
    else if (e.key === 'ArrowDown') setIndex((selected + 1) % items.length);
    else if (e.key === 'ArrowUp') setIndex((selected - 1 + items.length) % items.length);
    else if (e.key === 'Enter' && items[selected]) run(items[selected]);
    else return;
    e.preventDefault();
    e.stopPropagation();
  };
  useEffect(() => { document.querySelector('.palette-item.active')?.scrollIntoView({ block: 'nearest' }); }, [selected]);

  return html`<div class="palette-back" onPointerDown=${(e) => e.target === e.currentTarget && close()}>
    <div class="palette" role="dialog" aria-label="Search">
      <input ref=${ref} class="palette-input" placeholder="Search apps, files, notes, tasks…" aria-label="Search everything" value=${q}
        onInput=${(e) => { setQ(e.target.value); setIndex(0); }} onKeyDown=${onKey} />
      <div class="palette-list">
        ${items.map((it, i) => html`<button key=${it.key} class=${cls('palette-item', i === selected && 'active')} onPointerMove=${() => setIndex(i)} onClick=${() => run(it)}>
          ${it.icon ? html`<img src=${it.icon} alt="" />` : html`<${Icon} name=${it.glyph || 'search'} size=${20} />`}
          <span class="grow"><span class="ellipsis">${it.title}</span>${it.snippet && html`<small class="muted ellipsis">${it.snippet}</small>`}</span>
          <span class="chip">${it.label}</span></button>`)}
        ${!items.length && html`<p class="muted pad">Nothing matches “${q}”.</p>`}
      </div>
    </div>
  </div>`;
}
