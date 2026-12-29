// Start screen, outline, version history and the small dialogs.
import { html, useState, useEffect, useLayoutEffect, useRef, Button, IconButton, Icon, EmptyState, cls, fmt } from '@os/ui';
import { TEMPLATES } from './templates.js';

export const stem = (path) => path.split('/').pop().replace(/\.page$/i, '');

export function StartScreen({ ctx, onNew, onOpen, onBrowse, onImport }) {
  const [files, setFiles] = useState(null);
  const load = () => ctx.fs.all().then((all) => setFiles(all.filter((f) => f.type !== 'dir' && /\.page$/i.test(f.name)))).catch((e) => ctx.toast(e.message));
  useEffect(() => { load(); return ctx.fs.subscribe(load); }, []);
  const recent = ctx.prefs.get('recent', []);
  const opened = (f) => recent.find((r) => r.id === f.id)?.at || 0;
  const recents = (files || []).filter(opened).sort((a, b) => opened(b) - opened(a)).slice(0, 8);
  const others = (files || []).filter((f) => !recents.includes(f)).sort((a, b) => b.modified - a.modified);
  const row = (f) => html`<button type="button" class="list-item" key=${f.id} onClick=${() => onOpen(f.path)}
      onContextMenu=${(e) => ctx.contextMenu(e, [
        { label: 'Open', icon: 'file-text', onClick: () => onOpen(f.path) },
        { label: 'Move to Trash', icon: 'trash-2', danger: true, onClick: async () => {
          await ctx.fs.trash(f.path);
          ctx.toast(`Moved “${stem(f.path)}” to the Trash`, { action: 'Undo', onAction: () => ctx.fs.restore(f.id) });
        } },
      ])}>
      <${Icon} name="file-text" size=${18} /><span class="grow ellipsis">${stem(f.path)}</span>
      <span class="muted small ellipsis writer-where">${ctx.paths.dirname(f.path).slice(1).split('/').join(' / ') || 'Home'}</span>
      <span class="muted small">${fmt.ago(f.modified)}</span></button>`;
  return html`<div class="writer-start">
    <div class="writer-start-in">
      <h2>New document</h2>
      <div class="writer-templates">${TEMPLATES.map((t) => html`<button type="button" class="writer-template" key=${t.id} onClick=${() => onNew(t)}>
        <span class="writer-sheet"><${Icon} name=${t.icon} size=${24} /></span><span>${t.name}</span></button>`)}</div>
      <div class="row writer-start-actions">
        <${Button} icon="folder-open" onClick=${onBrowse}>Open…<//>
        <${Button} icon="upload" onClick=${onImport}>Import…<//>
      </div>
      ${files && !files.length && html`<${EmptyState} icon="file-text" title="No documents yet" hint="Pick a starting point above. Documents are kept in your Documents folder." />`}
      ${recents.length > 0 && html`<h3>Recent</h3><div class="list writer-recent">${recents.map(row)}</div>`}
      ${others.length > 0 && html`<h3>${recents.length ? 'Other documents' : 'Your documents'}</h3><div class="list">${others.map(row)}</div>`}
    </div>
  </div>`;
}

export function Outline({ headings, onGo, onClose, children }) {
  return html`<nav class="sidebar writer-outline" aria-label="Outline">
    <div class="row"><div class="side-title grow">Outline</div><${IconButton} icon="x" title="Hide outline" onClick=${onClose} /></div>
    ${!headings.length && html`<div class="muted small writer-hint">Headings appear here. Choose “Heading 1” in the style box, or type # and a space.</div>`}
    ${headings.map((h, i) => html`<button type="button" class="side-item" key=${i} style=${`padding-left:${8 + (h.level - 1) * 12}px`} title=${h.text} onClick=${() => onGo(h.node)}><span class="ellipsis">${h.text}</span></button>`)}
    ${children}
  </nav>`;
}

export function History({ ctx, path, refresh, current, onPreview, onKeep, onClose }) {
  const [list, setList] = useState(null);
  useEffect(() => { let on = true; ctx.fs.versions(path).then((v) => on && setList(v)).catch(() => on && setList([])); return () => { on = false; }; }, [path, refresh]);
  return html`<aside class="writer-history" aria-label="Version history">
    <div class="row"><div class="side-title grow">Version history</div><${IconButton} icon="x" title="Close history" onClick=${onClose} /></div>
    <${Button} small icon="save" onClick=${onKeep}>Keep this version<//>
    <button type="button" class=${cls('side-item', !current && 'active')} onClick=${() => onPreview(null)}><${Icon} name="file-text" size=${15} /><span class="grow">Current text</span></button>
    ${list && !list.length && html`<div class="muted small writer-hint">No earlier versions yet. One is kept as you keep writing, at most once a minute.</div>`}
    ${list?.map((v) => html`<button type="button" class=${cls('side-item writer-version', current === v.v && 'active')} key=${v.v} onClick=${() => onPreview(v)}>
      <${Icon} name="history" size=${15} /><span class="grow">${fmt.dateTime(v.modified || v.savedAt)}</span><span class="count">${fmt.bytes(v.size || 0)}</span></button>`)}
  </aside>`;
}

export function LinkForm({ start, close }) {
  const [text, setText] = useState(start.text);
  const [url, setUrl] = useState(start.url);
  const urlRef = useRef();
  useLayoutEffect(() => urlRef.current.focus(), []);
  return html`<form class="col" onSubmit=${(e) => { e.preventDefault(); if (url.trim()) close({ text, url }); }}>
    <h3>${start.url ? 'Edit link' : 'Add link'}</h3>
    <label class="col">Address<input ref=${urlRef} class="input" value=${url} placeholder="example.com or name@example.com" onInput=${(e) => setUrl(e.target.value)} /></label>
    <label class="col">Text to show<input class="input" value=${text} placeholder="Same as the address" onInput=${(e) => setText(e.target.value)} /></label>
    <div class="actions"><button type="button" class="btn" onClick=${() => close(null)}>Cancel</button><button class="btn btn-primary" disabled=${!url.trim()}>Save link</button></div>
  </form>`;
}

export function TableForm({ close }) {
  const [rows, setRows] = useState('3');
  const [cols, setCols] = useState('3');
  const first = useRef();
  useLayoutEffect(() => { first.current.focus(); first.current.select(); }, []);
  const clamp = (v, max) => Math.max(1, Math.min(max, Math.round(Number(v) || 1)));
  return html`<form class="col" onSubmit=${(e) => { e.preventDefault(); close({ rows: clamp(rows, 100), cols: clamp(cols, 20) }); }}>
    <h3>Insert table</h3>
    <label class="col">Rows<input ref=${first} class="input" type="number" min="1" max="100" value=${rows} onInput=${(e) => setRows(e.target.value)} /></label>
    <label class="col">Columns<input class="input" type="number" min="1" max="20" value=${cols} onInput=${(e) => setCols(e.target.value)} /></label>
    <div class="actions"><button type="button" class="btn" onClick=${() => close(null)}>Cancel</button><button class="btn btn-primary">Insert</button></div>
  </form>`;
}
