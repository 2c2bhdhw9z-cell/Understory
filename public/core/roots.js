/**
 * Roots: show and edit the links of one item.
 *   import { Roots, docRef, fileRef } from '/core/roots.js';
 *   html`<${Roots} ctx=${ctx} item=${docRef('notes', note.id)} />`
 */
import { html, useState, useEffect, useRef, Icon, IconButton, cls } from '@os/ui';
import { api } from './api.js';
import { bus } from './bus.js';

export const docRef = (collection, id) => `doc:${collection}:${id}`;
export const fileRef = (file) => `file:${file.id}`;

export const openLinked = (ctx, t) => (t.type === 'file' ? ctx.openPath(t.path, { isDir: t.isDir }) : ctx.openApp(t.app, { id: t.id, collection: t.collection }));

function Picker({ close, exclude }) {
  const [q, setQ] = useState('');
  const [found, setFound] = useState([]);
  const ref = useRef();
  useEffect(() => ref.current.focus(), []);
  useEffect(() => {
    let alive = true;
    const t = setTimeout(() => {
      if (!q.trim()) return setFound([]);
      api.get(`/api/search?q=${encodeURIComponent(q)}`).then((r) => alive && setFound(r));
    }, 120);
    return () => { alive = false; clearTimeout(t); };
  }, [q]);
  const items = found.map((r) => ({ ...r, ref: r.type === 'file' ? `file:${r.id}` : `doc:${r.collection}:${r.id}` })).filter((r) => r.ref !== exclude);
  return html`<h3>Link to…</h3>
    <input ref=${ref} class="input" placeholder="Search notes, tasks, events, files…" aria-label="Search items to link" value=${q} onInput=${(e) => setQ(e.target.value)}
      onKeyDown=${(e) => { if (e.key === 'Enter' && items.length) { e.preventDefault(); close(items[0].ref); } }} />
    <div class="file-picker">
      ${items.map((r) => html`<button type="button" class="list-item" key=${r.ref} onClick=${() => close(r.ref)}>
        <${Icon} name=${r.type === 'file' ? (r.isDir ? 'folder' : 'file-text') : 'link'} size=${15} /><span class="grow ellipsis">${r.title}</span><span class="chip">${r.label}</span></button>`)}
      ${!items.length && html`<p class="muted pad">${q.trim() ? 'Nothing found.' : 'Type a word from the title of a note, task, event or file.'}</p>`}
    </div>
    <div class="actions"><button type="button" class="btn" onClick=${() => close(null)}>Cancel</button></div>`;
}

export function Roots({ ctx, item, class: c }) {
  const [links, setLinks] = useState([]);
  useEffect(() => {
    let alive = true;
    const load = () => api.get(`/api/links?ref=${encodeURIComponent(item)}`).then((r) => alive && setLinks(r)).catch(() => {});
    setLinks([]);
    load();
    const off = [bus.on('links', load), bus.on('fs', load)];
    return () => { alive = false; off.forEach((f) => f()); };
  }, [item]);
  const reload = () => api.get(`/api/links?ref=${encodeURIComponent(item)}`).then(setLinks);
  const add = async () => {
    const other = await ctx.modal(({ close }) => html`<${Picker} close=${close} exclude=${item} />`);
    if (!other) return;
    await api.post('/api/links', { a: item, b: other });
    reload();
  };
  return html`<div class=${cls('roots', c)} aria-label="Links">
    <span class="muted small" title="Roots: items linked to this one"><${Icon} name="waypoints" size=${13} /> Roots</span>
    ${links.map((l) => html`<span class="chip root-chip" key=${l.linkId}>
      <button type="button" class="root-open" title=${`Open ${l.label.toLowerCase()}`} onClick=${() => openLinked(ctx, l)}>${l.title}</button>
      <${IconButton} icon="x" size=${11} title=${`Unlink ${l.title}`} onClick=${async () => { await api.del(`/api/links/${l.linkId}`); reload(); }} /></span>`)}
    <button type="button" class="btn btn-small btn-ghost" onClick=${add}>+ Link</button>
  </div>`;
}
