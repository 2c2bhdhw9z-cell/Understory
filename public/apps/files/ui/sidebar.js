/** Sidebar places with the storage meter, the breadcrumb path and the upload panel. */
import { html, Icon, IconButton, Button, SideItem, SideTitle, fmt, cls } from '@os/ui';
import { placeLabel, plural } from '../lib/util.js';

export const PLACES = [
  { path: '/', label: 'Home', icon: 'home' },
  { path: '/Documents', label: 'Documents', icon: 'file-text' },
  { path: '/Pictures', label: 'Pictures', icon: 'image' },
  { path: '/Music', label: 'Music', icon: 'music' },
  { path: '/Downloads', label: 'Downloads', icon: 'download' },
];

export const VIEWS = {
  starred: { label: 'Starred', icon: 'star' },
  recent: { label: 'Recent', icon: 'clock' },
  trash: { label: 'Trash', icon: 'trash-2' },
  search: { label: 'Search results', icon: 'search' },
};

const KINDS = [['Images', 'var(--info)'], ['Audio', 'var(--warning)'], ['Video', 'var(--danger)'], ['Text', 'var(--accent)'], ['Other', 'var(--muted)']];

function Storage({ usage }) {
  if (!usage) return null;
  const parts = KINDS.map(([kind, color]) => ({ kind, color, bytes: usage.byKind[kind] || 0 })).filter((p) => p.bytes);
  return html`<div class="files-storage" aria-label="Storage used">
    <div class="small"><strong>${fmt.bytes(usage.bytes)}</strong> <span class="muted">used by ${plural(usage.files, 'file')}</span></div>
    <div class="files-meter">${parts.map((p) => html`<span title=${`${p.kind}: ${fmt.bytes(p.bytes)}`} style=${`flex-grow:${p.bytes};background:${p.color}`}></span>`)}</div>
    <ul class="files-legend">${parts.map((p) => html`<li><i style=${`background:${p.color}`}></i><span class="grow">${p.kind}</span><span class="muted">${fmt.bytes(p.bytes)}</span></li>`)}</ul>
  </div>`;
}

export function Places({ loc, trashCount, usage, onGo, onMenu, drop, dropKey }) {
  const place = (p) => {
    const active = loc.kind === 'folder' && loc.path === p.path;
    return html`<${SideItem} key=${p.path} icon=${p.icon} label=${p.label} title=${p.label} active=${active} aria-current=${active ? 'page' : undefined}
      class=${cls('side-item', active && 'active', dropKey === `side:${p.path}` && 'drop')}
      onClick=${() => onGo({ kind: 'folder', path: p.path })} onContextMenu=${(e) => onMenu(e, { kind: 'folder', path: p.path })}
      ...${drop({ folder: p.path }, `side:${p.path}`)} />`;
  };
  const special = (kind, extra = {}, target = null) => html`<${SideItem} icon=${VIEWS[kind].icon} label=${VIEWS[kind].label} title=${VIEWS[kind].label}
    active=${loc.kind === kind} class=${cls('side-item', loc.kind === kind && 'active', dropKey === `side:${kind}` && 'drop')}
    onClick=${() => onGo({ kind })} onContextMenu=${(e) => onMenu(e, { kind })} ...${extra} ...${target ? drop(target, `side:${kind}`) : {}} />`;
  return html`<nav class="sidebar files-places" aria-label="Places">
    ${PLACES.map(place)}
    <${SideTitle}>Library<//>
    ${special('starred', {}, { star: true })}
    ${special('recent')}
    ${special('trash', { count: trashCount || undefined }, { trash: true })}
    <div class="spacer"></div>
    <${Storage} usage=${usage} />
  </nav>`;
}

export function Crumbs({ loc, onGo, onMenu, drop, dropKey, max }) {
  if (loc.kind !== 'folder') {
    const view = VIEWS[loc.kind];
    return html`<nav class="files-crumbs" aria-label="Path"><span class="files-crumb current" aria-current="page"><${Icon} name=${view.icon} size=${15} />
      <span class="ellipsis">${loc.kind === 'search' ? `Results for “${loc.q}”` : view.label}</span></span></nav>`;
  }
  const names = loc.path.split('/').filter(Boolean);
  const all = [{ label: 'Home', path: '/' }, ...names.map((label, i) => ({ label, path: `/${names.slice(0, i + 1).join('/')}` }))];
  const hidden = all.length > max ? all.slice(1, all.length - (max - 1)) : [];
  const shown = hidden.length ? [all[0], null, ...all.slice(1 + hidden.length)] : all;
  return html`<nav class="files-crumbs" aria-label="Path">${shown.map((c, i) => html`
    ${i > 0 && html`<${Icon} name="chevron-right" size=${13} class="muted" />`}
    ${c === null
      ? html`<button type="button" class="files-crumb" aria-label="Show hidden folders" title=${placeLabel(loc.path)}
          onClick=${(e) => onMenu(e, null, hidden)}>…</button>`
      : html`<button type="button" class=${cls('files-crumb', c.path === loc.path && 'current', dropKey === `crumb:${c.path}` && 'drop')}
          aria-current=${c.path === loc.path ? 'page' : undefined} title=${placeLabel(c.path)}
          onClick=${() => onGo({ kind: 'folder', path: c.path })} onContextMenu=${(e) => onMenu(e, { kind: 'folder', path: c.path })}
          ...${drop({ folder: c.path }, `crumb:${c.path}`)}><span class="ellipsis">${c.label}</span></button>`}`)}
  </nav>`;
}

export function UploadPanel({ jobs, onCancel, onClose }) {
  const busy = jobs.filter((j) => j.status === 'waiting' || j.status === 'uploading');
  const failed = jobs.filter((j) => j.status === 'error');
  const total = jobs.reduce((n, j) => n + (j.status === 'cancelled' ? 0 : j.size), 0);
  const loaded = jobs.reduce((n, j) => n + (j.status === 'cancelled' ? 0 : j.loaded), 0);
  const percent = total ? Math.round((loaded / total) * 100) : 100;
  const title = busy.length ? `Uploading ${plural(busy.length, 'file')} · ${percent}%`
    : failed.length ? `${plural(failed.length, 'upload')} failed` : `Uploaded ${plural(jobs.filter((j) => j.status === 'done').length, 'file')}`;
  return html`<div class="files-uploads" role="region" aria-label="Uploads">
    <div class="row"><strong class="grow ellipsis">${title}</strong>
      ${busy.length > 0 && html`<${Button} small onClick=${() => onCancel()}>Cancel all<//>`}
      <${IconButton} icon="x" size=${13} title="Hide uploads" onClick=${onClose} /></div>
    <progress max="100" value=${percent} aria-label="Upload progress"></progress>
    <ul>${jobs.slice(-50).map((j) => html`<li key=${j.id}>
      <${Icon} name=${j.status === 'done' ? 'check-circle' : j.status === 'error' ? 'alert-triangle' : j.status === 'cancelled' ? 'x-circle' : 'upload'} size=${13} class=${`files-up-${j.status}`} />
      <span class="grow ellipsis" title=${j.name}>${j.name}</span>
      <span class="muted small">${j.status === 'error' ? j.error : j.status === 'uploading' ? `${Math.round((j.loaded / (j.size || 1)) * 100)}%` : j.status === 'cancelled' ? 'Cancelled' : fmt.bytes(j.size)}</span>
      ${(j.status === 'uploading' || j.status === 'waiting') && html`<${IconButton} icon="x" size=${11} title=${`Cancel ${j.name}`} onClick=${() => onCancel(j.id)} />`}
    </li>`)}</ul>
  </div>`;
}
