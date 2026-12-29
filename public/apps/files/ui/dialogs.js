/**
 * Dialogs: name clashes, properties, version history and the large preview with its text editor.
 * Each one takes focus, so keys never reach the listing behind it.
 */
import { html, useState, useEffect, useRef, Button, Icon, IconButton, Switch, SaveState, useAutosave, fmt, cls } from '@os/ui';
import { FileContent, TextBlock } from './preview.js';
import { extOf, iconFor, isTextual, kindLabel, kindOf, parentOf, placeLabel, plural, folderName, whenLabel } from '../lib/util.js';

const EDIT_LIMIT = 1_000_000;

// ---------------------------------------------------------------- name clashes

function Conflict({ name, folder, remaining, canReplace, replaced = 'A replaced item goes to the Trash.', close }) {
  const [all, setAll] = useState(false);
  const ref = useRef();
  useEffect(() => ref.current.focus(), []);
  const answer = (action) => close({ action, all });
  return html`<h3>“${name}” is already in ${folderName(folder)}</h3>
    <div>Keep both, or replace the one that is there? ${replaced}</div>
    ${remaining > 1 && html`<label class="row"><input type="checkbox" checked=${all} onChange=${(e) => setAll(e.target.checked)} /> Do the same for all ${remaining} clashes</label>`}
    <div class="actions">
      <button type="button" class="btn" onClick=${() => close({ action: 'cancel' })}>Cancel</button>
      <button type="button" class="btn" onClick=${() => answer('skip')}>Skip</button>
      ${canReplace && html`<button type="button" class="btn" onClick=${() => answer('replace')}>Replace</button>`}
      <button type="button" ref=${ref} class="btn btn-primary" onClick=${() => answer('keep')}>Keep both</button>
    </div>`;
}

export async function askConflict(ctx, props) {
  return (await ctx.modal(({ close }) => html`<${Conflict} ...${props} close=${close} />`)) || { action: 'cancel' };
}

// ---------------------------------------------------------------- properties

const stamp = (t) => (t ? `${fmt.date(t)}, ${fmt.time(t)}` : '');

/** Focuses the element when the dialog opens. */
function useInitialFocus() {
  const ref = useRef();
  useEffect(() => ref.current?.focus(), []);
  return ref;
}

function Properties({ ctx, items, inTrash, close, onVersions }) {
  const [list, setList] = useState(items);
  const done = useInitialFocus();
  const [all, setAll] = useState(null);
  const [versions, setVersions] = useState(null);
  const [dimensions, setDimensions] = useState(null);
  const one = list.length === 1 ? list[0] : null;
  const isHome = one?.id === 'root';
  const hasFolder = items.some((i) => i.type === 'dir');

  useEffect(() => {
    if (hasFolder && !inTrash) ctx.fs.all().then(setAll).catch(() => setAll([]));
    if (one?.type === 'file' && !inTrash) ctx.fs.versions(one.path).then(setVersions).catch(() => setVersions([]));
    if (one && kindOf(one) === 'image' && !inTrash) {
      const img = new Image();
      img.onload = () => setDimensions(`${img.naturalWidth} × ${img.naturalHeight} pixels`);
      img.src = ctx.fs.url(one.path);
    }
  }, []);

  let bytes = 0;
  let files = 0;
  let folders = 0;
  for (const item of list) {
    if (item.type === 'file') { bytes += item.size; continue; }
    for (const f of all || []) {
      if (!f.path.startsWith(item.path + '/')) continue;
      if (f.type === 'file') { bytes += f.size; files++; } else folders++;
    }
  }
  const counting = hasFolder && !inTrash && !all;
  const openers = one?.type === 'file' ? ctx.openersFor(one.path) : [];
  const size = counting ? 'Counting…' : `${fmt.bytes(bytes)}${bytes >= 1024 ? ` (${bytes.toLocaleString()} bytes)` : ''}`;

  const toggleStar = async (starred) => {
    try {
      setList([await ctx.fs.star(one.path, starred)]);
    } catch (e) { ctx.toast(e.message); }
  };

  const rows = [
    one && ['Name', one.name],
    ['Kind', one ? `${kindLabel(one)}${one.type === 'file' && extOf(one.name) ? ` (${extOf(one.name)})` : ''}` : plural(list.length, 'item')],
    one && !isHome && (inTrash ? ['Was in', placeLabel(one.trashedFrom)] : ['Location', placeLabel(parentOf(one.path))]),
    !(inTrash && hasFolder) && ['Size', size],
    hasFolder && !inTrash && ['Contains', counting ? 'Counting…' : `${plural(files, 'file')}, ${plural(folders, 'folder')}`],
    dimensions && ['Dimensions', dimensions],
    one && ['Created', stamp(one.created)],
    one && ['Modified', stamp(one.modified)],
    one && inTrash && ['Deleted', stamp(one.trashedAt)],
    one?.type === 'file' && !inTrash && ['Opens with', openers[0]?.name || 'Files preview'],
  ].filter(Boolean);

  return html`<div class="files-properties">
    <div class="row"><${Icon} name=${one ? iconFor(one) : 'layers'} size=${28} /><h3 class="grow ellipsis">Properties</h3></div>
    <dl class="files-meta">${rows.map(([k, v]) => html`<dt>${k}</dt><dd>${v}</dd>`)}</dl>
    ${one && !inTrash && !isHome && html`<${Switch} label="Starred" checked=${one.starred} onChange=${toggleStar} />`}
    <div class="actions">
      ${versions && html`<${Button} icon="history" onClick=${() => { close(); onVersions(one); }}>Version history (${versions.length})<//>`}
      <div class="spacer"></div>
      <button type="button" ref=${done} class="btn btn-primary" onClick=${() => close()}>Close</button>
    </div>
  </div>`;
}

export function showProperties(ctx, items, opts = {}) {
  return ctx.modal(({ close }) => html`<${Properties} ctx=${ctx} items=${items} close=${close} ...${opts} />`);
}

// ---------------------------------------------------------------- version history

function Versions({ ctx, file, close }) {
  const [current, setCurrent] = useState(file);
  const [list, setList] = useState(null);
  const [pick, setPick] = useState('current');
  const [text, setText] = useState(null);
  const version = list?.find((v) => v.v === pick);
  const versionsRef = useRef();
  useEffect(() => versionsRef.current?.querySelector('[role="option"]')?.focus(), []);

  const load = async () => {
    try {
      const info = await ctx.fs.statId(file.id);
      setCurrent(info);
      setList(await ctx.fs.versions(info.path));
    } catch (e) { ctx.toast(e.message); close(); }
  };
  useEffect(() => { load(); return ctx.fs.subscribe(() => load()); }, []);

  useEffect(() => {
    let alive = true;
    setText(null);
    if (!isTextual(file) || !list) return undefined;
    const request = version ? ctx.fs.readVersion(current.path, version.v) : ctx.fs.readText(current.path);
    request.then((t) => alive && setText(t)).catch((e) => alive && setText(e.message));
    return () => { alive = false; };
  }, [pick, list, current.modified]);

  const versionUrl = version && `/api/fs/version?path=${encodeURIComponent(current.path)}&v=${encodeURIComponent(version.v)}`;
  const content = () => {
    const kind = kindOf(current);
    if (isTextual(current)) return text === null ? html`<p class="muted pad">Loading…</p>` : html`<${TextBlock} file=${current} text=${text} />`;
    if (!version) return html`<${FileContent} ctx=${ctx} file=${current} />`;
    if (kind === 'image') return html`<div class="files-picture"><img src=${versionUrl} alt="Selected version" /></div>`;
    if (kind === 'audio') return html`<div class="files-audio"><audio key=${versionUrl} controls src=${versionUrl}></audio></div>`;
    if (kind === 'video') return html`<video key=${versionUrl} class="files-video" controls src=${versionUrl}></video>`;
    return html`<p class="muted pad">No preview for this kind of file. Download it to look inside.</p>`;
  };

  const restore = async () => {
    try {
      await ctx.fs.restoreVersion(current.path, version.v);
      ctx.toast(`Restored the version edited ${whenLabel(version.modified)}. What was there is kept in the history.`);
      setPick('current');
    } catch (e) { ctx.toast(e.message); }
  };
  const save = () => {
    const a = Object.assign(document.createElement('a'), {
      href: version ? versionUrl : ctx.fs.url(current.path, { download: true }),
      download: current.name,
    });
    document.body.append(a);
    a.click();
    a.remove();
  };
  const row = (key, title, sub) => html`<button type="button" role="option" aria-selected=${pick === key} class=${cls('list-item', pick === key && 'active')} key=${key} onClick=${() => setPick(key)}>
    <span class="grow"><div class="ellipsis">${title}</div><small class="muted">${sub}</small></span></button>`;

  return html`<div class="files-versions">
    <div class="row"><${Icon} name="history" size=${18} /><h3 class="grow ellipsis">Version history of ${current.name}</h3></div>
    <div class="files-versions-body">
      <div ref=${versionsRef} class="files-versions-list" role="listbox" aria-label="Versions" onKeyDown=${(e) => {
        if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
        e.preventDefault();
        const rows = [...e.currentTarget.querySelectorAll('[role="option"]')];
        const next = rows[rows.indexOf(document.activeElement) + (e.key === 'ArrowDown' ? 1 : -1)];
        if (next) { next.focus(); next.click(); }
      }}>
        ${row('current', 'Current version', `${whenLabel(current.modified)} · ${fmt.bytes(current.size)}`)}
        ${list?.map((v, i) => row(v.v, `Version ${list.length - i}`, `${whenLabel(v.modified)} · ${fmt.bytes(v.size)}`))}
        ${list && !list.length && html`<p class="muted small pad">No earlier versions yet. One is kept when the file is saved over.</p>`}
      </div>
      <div class="files-versions-view">${content()}</div>
    </div>
    <div class="actions">
      <${Button} icon="download" onClick=${save}>Download this version<//>
      <div class="spacer"></div>
      <${Button} onClick=${() => close()}>Close<//>
      <${Button} variant="primary" icon="rotate-ccw" disabled=${!version} onClick=${restore}>Restore this version<//>
    </div>
  </div>`;
}

export function showVersions(ctx, file) {
  return ctx.modal(({ close }) => html`<${Versions} ctx=${ctx} file=${file} close=${close} />`, { wide: true });
}

// ---------------------------------------------------------------- large preview and editor

function TextEditor({ ctx, file }) {
  const [text, setText] = useState(null);
  const fresh = useRef(true);
  const ref = useRef();
  // Renames and moves are followed as they happen: a save made while the page is
  // unloading gets only one request out, so it cannot look the path up first.
  const path = useRef(file.path);
  useEffect(() => ctx.fs.subscribe(async () => {
    try { path.current = (await ctx.fs.statId(file.id)).path; }
    catch (e) { if (e.status === 404) path.current = null; }
  }), []);
  const saver = useAutosave(ctx, async (value) => {
    if (!path.current) throw new Error('This file is in the Trash now.');
    const snapshot = fresh.current; // the first save of a session keeps the old content as a version
    fresh.current = false;
    try { await ctx.fs.write(path.current, value, { snapshot }); }
    catch (e) { fresh.current = snapshot; throw e; }
  }, 700);
  useEffect(() => { ctx.fs.readText(file.path).then(setText).catch((e) => ctx.toast(e.message)); }, []);
  useEffect(() => { if (text !== null) ref.current?.focus(); }, [text === null]);
  // Large files are too big to send while the page closes: ask before leaving with unsaved text.
  useEffect(() => {
    const warn = (e) => { if (saver.dirty && new Blob([ref.current?.value || '']).size > 55_000) { saver.flush(); e.preventDefault(); } };
    addEventListener('beforeunload', warn);
    return () => removeEventListener('beforeunload', warn);
  }, []);
  if (text === null) return html`<p class="muted pad">Loading…</p>`;
  return html`<textarea ref=${ref} class="input files-editor" aria-label="File content" spellcheck=${false} value=${text}
      onInput=${(e) => { setText(e.target.value); saver.queue(e.target.value); }}></textarea>
    <div class="row"><span class="grow muted small">Changes are saved as you type.</span><${SaveState} status=${saver.status} /></div>`;
}

function QuickView({ ctx, file: first, siblings, close, edit, onDownload, onExtract, onBrowse }) {
  const [file, setFile] = useState(first);
  const [editing, setEditing] = useState(edit);
  const closer = useInitialFocus(); // Space or Enter then closes the preview again
  const openers = ctx.openersFor(file.path);
  const editable = isTextual(file) && file.size <= EDIT_LIMIT;
  const at = siblings.findIndex((f) => f.id === file.id);
  const browse = (step) => {
    const next = siblings[(at + step + siblings.length) % siblings.length];
    setFile(next);
    onBrowse(next);
  };
  const many = !editing && at >= 0 && siblings.length > 1;
  return html`<div class="files-quick" tabindex="-1" onKeyDown=${(e) => {
    if (!many || e.target.closest('textarea, audio, video') || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return;
    e.preventDefault();
    browse(e.key === 'ArrowRight' ? 1 : -1);
  }}>
    <div class="row files-quick-head"><${Icon} name=${iconFor(file)} size=${18} /><h3 class="grow ellipsis" title=${file.name}>${file.name}</h3>
      ${many && html`<${IconButton} icon="chevron-left" title="Previous file (Left arrow)" onClick=${() => browse(-1)} />
        <span class="muted small">${at + 1} of ${siblings.length}</span>
        <${IconButton} icon="chevron-right" title="Next file (Right arrow)" onClick=${() => browse(1)} />`}
      ${editable && !editing && html`<${Button} small icon="pencil" onClick=${() => setEditing(true)}>Edit<//>`}
      ${kindOf(file) === 'archive' && html`<${Button} small icon="folder-open" onClick=${() => { close(); onExtract(file); }}>Extract here<//>`}
      ${openers.map((app) => html`<${Button} small icon="external-link" onClick=${() => { close(); ctx.openApp(app.id, { path: file.path }); }}>Open in ${app.name}<//>`)}
      <${Button} small icon="download" onClick=${() => onDownload(file)}>Download<//>
      <button type="button" ref=${closer} class="iconbtn" title="Close preview" aria-label="Close preview" onClick=${() => close()}><${Icon} name="x" size=${17} /></button>
    </div>
    <div class=${cls('files-quick-body', editing && 'editing')}>
      ${editing ? html`<${TextEditor} ctx=${ctx} file=${file} />` : html`<${FileContent} key=${file.id} ctx=${ctx} file=${file} />`}
    </div>
  </div>`;
}

export function showQuickView(ctx, file, opts = {}) {
  return ctx.modal(({ close }) => html`<${QuickView} ctx=${ctx} file=${file} close=${close} ...${opts} />`, { wide: true });
}
