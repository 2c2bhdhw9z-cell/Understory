/** File content by kind, and the preview pane on the right. */
import { html, useState, useEffect, Button, Icon, IconButton, fmt, markdown } from '@os/ui';
import { Roots, fileRef } from '/core/roots.js';
import { request } from '/core/api.js';
import { readZip } from '../lib/zip.js';
import { iconFor, isTextual, kindLabel, kindOf, parentOf, placeLabel, plural, sizeLabel, whenLabel } from '../lib/util.js';

const TEXT_LIMIT = 200_000;
const ARCHIVE_LIMIT = 40 * 1024 * 1024;

export const fileUrl = (ctx, file) => `${ctx.fs.url(file.path)}&t=${file.modified}`;

/** Links in previews open in a new browser tab instead of navigating away from the desktop. */
function guardLinks(e) {
  const link = e.target.closest('a');
  if (!link) return;
  e.preventDefault();
  if (/^https?:/i.test(link.getAttribute('href') || '')) window.open(link.href, '_blank', 'noopener');
}

/** Very small CSV reader (quotes and commas) for a table preview. */
function parseCsv(text, limit = 100) {
  const rows = [[]];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length && rows.length <= limit; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { rows.at(-1).push(cell); cell = ''; }
    else if (c === '\n') { rows.at(-1).push(cell); cell = ''; rows.push([]); }
    else if (c !== '\r') cell += c;
  }
  rows.at(-1).push(cell);
  return rows.filter((r) => r.length > 1 || r[0] !== '');
}

export function TextBlock({ file, text, partial }) {
  if (text === '') return html`<p class="muted files-noprev">This file is empty.</p>`;
  const long = partial || text.length > TEXT_LIMIT;
  const shown = long ? text.slice(0, TEXT_LIMIT) : text;
  const cut = long && html`<p class="muted small">Only the beginning of this long file is shown.</p>`;
  if (kindOf(file) === 'markdown') {
    return html`<div class="files-markdown" onClick=${guardLinks} dangerouslySetInnerHTML=${{ __html: markdown(shown) }}></div>${cut}`;
  }
  if (file.name.toLowerCase().endsWith('.csv')) {
    const [head, ...rows] = parseCsv(shown);
    return html`<div class="files-table"><table class="grid"><thead><tr>${head?.map((c) => html`<th>${c}</th>`)}</tr></thead>
      <tbody>${rows.map((r) => html`<tr>${r.map((c) => html`<td>${c}</td>`)}</tr>`)}</tbody></table></div>${cut}`;
  }
  return html`<pre class="files-text">${shown}</pre>${cut}`;
}

function TextContent({ ctx, file }) {
  const [text, setText] = useState(null);
  const [error, setError] = useState(null);
  const long = file.size > TEXT_LIMIT;
  useEffect(() => {
    let alive = true;
    // Only the start of a long file is fetched.
    const read = long
      ? request('GET', ctx.fs.url(file.path), { headers: { Range: `bytes=0-${TEXT_LIMIT - 1}` } }).then((r) => r.text())
      : ctx.fs.readText(file.path);
    read.then((t) => alive && setText(t), (e) => alive && setError(e.message));
    return () => { alive = false; };
  }, [file.path, file.modified]);
  if (error) return html`<p class="muted files-noprev">${error}</p>`;
  if (text === null) return html`<p class="muted files-noprev">Loading…</p>`;
  return html`<${TextBlock} file=${file} text=${text} partial=${long} />`;
}

function ArchiveContent({ ctx, file }) {
  const [entries, setEntries] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => {
    let alive = true;
    if (file.size > ARCHIVE_LIMIT) { setError('This archive is too large to list here. Extract it to see inside.'); return undefined; }
    ctx.fs.readBytes(file.path).then((bytes) => alive && setEntries(readZip(bytes))).catch((e) => alive && setError(e.message));
    return () => { alive = false; };
  }, [file.path, file.modified]);
  if (error) return html`<p class="muted files-noprev">${error}</p>`;
  if (!entries) return html`<p class="muted files-noprev">Reading archive…</p>`;
  const files = entries.filter((e) => !e.dir);
  return html`<div class="files-archive" aria-label="Archive contents">
    <p class="muted small">${plural(files.length, 'file')}, ${fmt.bytes(files.reduce((n, e) => n + e.size, 0))} unpacked</p>
    <ul>${entries.slice(0, 200).map((e) => html`<li><${Icon} name=${e.dir ? 'folder' : 'file'} size=${13} /><span class="grow ellipsis" title=${e.name}>${e.name}</span>${!e.dir && html`<span class="muted small">${fmt.bytes(e.size)}</span>`}</li>`)}</ul>
    ${entries.length > 200 && html`<p class="muted small">…and ${entries.length - 200} more.</p>`}
  </div>`;
}

/** The content of one file: picture, player, text, archive listing or a plain icon. */
export function FileContent({ ctx, file, onDimensions }) {
  const kind = kindOf(file);
  const url = fileUrl(ctx, file);
  if (kind === 'image') {
    return html`<div class="files-picture"><img key=${url} src=${url} alt=${file.name} draggable=${false}
      onLoad=${(e) => onDimensions?.(`${e.target.naturalWidth} × ${e.target.naturalHeight}`)} /></div>`;
  }
  if (kind === 'audio') {
    return html`<div class="files-audio"><${Icon} name="music" size=${40} /><audio key=${url} controls preload="metadata" src=${url} aria-label=${`Play ${file.name}`}></audio></div>`;
  }
  if (kind === 'video') return html`<video key=${url} class="files-video" controls preload="metadata" src=${url} aria-label=${`Play ${file.name}`}></video>`;
  // A .sheet is stored as data only Sheets can lay out; its raw text would mean nothing to a reader.
  if (/\.sheet$/i.test(file.name)) return html`<div class="files-noprev"><${Icon} name=${iconFor(file)} size=${56} /><p class="muted">Open this spreadsheet to see it in Sheets.</p></div>`;
  if (isTextual(file)) return html`<${TextContent} key=${file.id} ctx=${ctx} file=${file} />`;
  if (kind === 'archive') return html`<${ArchiveContent} key=${file.id} ctx=${ctx} file=${file} />`;
  return html`<div class="files-noprev"><${Icon} name=${iconFor(file)} size=${56} /><p class="muted">No preview for ${kindLabel(file).toLowerCase()}s.</p></div>`;
}

const Meta = ({ rows }) => html`<dl class="files-meta">${rows.filter(Boolean).map(([k, v]) => html`<dt>${k}</dt><dd>${v}</dd>`)}</dl>`;

export function PreviewPane({ ctx, selected, here, inTrash, actions, onClose }) {
  const [dimensions, setDimensions] = useState(null);
  const one = selected.length === 1 ? selected[0] : null;
  useEffect(() => setDimensions(null), [one?.id, one?.modified]);

  let body;
  if (!selected.length) {
    body = html`<div class="files-preview-head"><${Icon} name=${here.icon} size=${44} /><h3>${here.name}</h3><div class="muted small">${here.summary}</div></div>
      ${here.folder && here.folder.id !== 'root' && !inTrash && html`<${Roots} key=${here.folder.id} ctx=${ctx} item=${fileRef(here.folder)} class="files-roots" />`}
      <p class="muted small files-hint">Select something to preview it here.</p>`;
  } else if (!one) {
    const bytes = selected.reduce((n, f) => n + (f.size || 0), 0);
    const folders = selected.filter((f) => f.type === 'dir').length;
    body = html`<div class="files-preview-head"><${Icon} name="layers" size=${44} /><h3>${plural(selected.length, 'item')} selected</h3>
        <div class="muted small">${[folders && plural(folders, 'folder'), selected.length - folders && plural(selected.length - folders, 'file')].filter(Boolean).join(', ')}${bytes ? ` · ${fmt.bytes(bytes)} in files` : ''}</div></div>
      <div class="files-preview-actions">${actions.many.map((a) => html`<${Button} small icon=${a.icon} onClick=${a.onClick}>${a.label}<//>`)}</div>`;
  } else {
    body = html`<div class="files-preview-title"><h3 title=${one.name}>${one.name}</h3>
        <div class="muted small">${kindLabel(one)} · ${sizeLabel(one)}</div></div>
      ${one.type === 'dir' || inTrash
        ? html`<div class="files-noprev"><${Icon} name=${iconFor(one)} size=${56} />${inTrash && html`<p class="muted small">Restore it to open it.</p>`}</div>`
        : html`<${FileContent} ctx=${ctx} file=${one} onDimensions=${setDimensions} />`}
      <div class="files-preview-actions">${actions.one(one).map((a) => html`<${Button} small icon=${a.icon} variant=${a.variant} onClick=${a.onClick}>${a.label}<//>`)}</div>
      <${Meta} rows=${[
        dimensions && ['Dimensions', dimensions],
        ['Modified', whenLabel(one.modified)],
        ['Created', whenLabel(one.created)],
        inTrash ? ['Was in', placeLabel(one.trashedFrom)] : ['Where', placeLabel(parentOf(one.path))],
        inTrash && ['Deleted', whenLabel(one.trashedAt)],
      ]} />
      ${!inTrash && html`<${Roots} key=${one.id} ctx=${ctx} item=${fileRef(one)} class="files-roots" />`}`;
  }
  return html`<aside class="files-preview" aria-label="Preview">
    <${IconButton} icon="x" title="Close preview pane" size=${14} class="files-preview-close" onClick=${onClose} />
    ${body}
  </aside>`;
}
