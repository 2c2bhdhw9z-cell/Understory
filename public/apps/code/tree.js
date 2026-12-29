// The /Projects tree: click to open or fold, right-click for the menu, arrows / F2 / Delete on the keyboard.
import { html, Icon, cls } from '@os/ui';

export const ROOT = '/Projects';
export const parentOf = (p) => p.slice(0, p.lastIndexOf('/')) || '/';
export const nameOf = (p) => p.slice(p.lastIndexOf('/') + 1);
export const extOf = (p) => { const n = nameOf(p); const i = n.lastIndexOf('.'); return i > 0 ? n.slice(i).toLowerCase() : ''; };

const ICONS = { '.html': 'globe', '.htm': 'globe', '.css': 'brush', '.js': 'code', '.mjs': 'code', '.ts': 'code', '.json': 'sliders-horizontal', '.md': 'book-open', '.py': 'terminal', '.png': 'image', '.jpg': 'image', '.svg': 'image' };
export const iconFor = (path) => ICONS[extOf(path)] || 'file-text';

/** Map of folder path -> sorted children, for everything inside /Projects. */
export function childrenByFolder(all) {
  const kids = new Map();
  for (const f of all) {
    if (!f.path.startsWith(ROOT + '/')) continue;
    const parent = parentOf(f.path);
    if (!kids.has(parent)) kids.set(parent, []);
    kids.get(parent).push(f);
  }
  for (const list of kids.values()) {
    list.sort((a, b) => (a.type === b.type ? a.name.localeCompare(b.name, undefined, { numeric: true }) : a.type === 'dir' ? -1 : 1));
  }
  return kids;
}

export function visibleRows(kids, open, folder = ROOT, depth = 0, out = []) {
  for (const f of kids.get(folder) || []) {
    out.push({ f, depth });
    if (f.type === 'dir' && open.has(f.path)) visibleRows(kids, open, f.path, depth + 1, out);
  }
  return out;
}

export function Tree({ rows, open, selected, active, unsaved, onClick, onToggle, onMenu, onRename, onDelete }) {
  const onKey = (e) => {
    const el = e.target.closest('[data-path]');
    if (!el) return;
    const all = [...e.currentTarget.querySelectorAll('[data-path]')];
    const i = all.indexOf(el);
    const f = rows[i]?.f;
    if (!f) return;
    if (e.key === 'ArrowDown') all[i + 1]?.focus();
    else if (e.key === 'ArrowUp') all[i - 1]?.focus();
    else if (e.key === 'ArrowRight' && f.type === 'dir') { if (!open.has(f.path)) onToggle(f.path); else all[i + 1]?.focus(); }
    else if (e.key === 'ArrowLeft') {
      if (f.type === 'dir' && open.has(f.path)) onToggle(f.path);
      else all.find((x) => x.dataset.path === parentOf(f.path))?.focus();
    } else if (e.key === 'F2') onRename(f);
    else if (e.key === 'Delete') onDelete(f);
    else return;
    e.preventDefault();
    e.stopPropagation();
  };
  return html`<div class="code-tree" role="tree" aria-label="Projects" onKeyDown=${onKey}>
    ${rows.map(({ f, depth }) => html`<button type="button" role="treeitem" key=${f.id} data-path=${f.path} title=${f.path}
      class=${cls('code-row', selected === f.path && 'selected', active === f.path && 'active')}
      style=${`padding-left:${6 + depth * 13}px`} aria-expanded=${f.type === 'dir' ? String(open.has(f.path)) : undefined}
      onClick=${(e) => onClick(f, e)} onContextMenu=${(e) => onMenu(e, f)}
      draggable="true" onDragStart=${(e) => { e.dataTransfer.setData('text/x-code-path', f.path); e.dataTransfer.effectAllowed = 'move'; }}>
      <span class="code-twist">${f.type === 'dir' && html`<${Icon} name=${open.has(f.path) ? 'chevron-down' : 'chevron-right'} size=${12} />`}</span>
      <${Icon} name=${f.type === 'dir' ? (open.has(f.path) ? 'folder-open' : 'folder') : iconFor(f.path)} size=${14} />
      <span class="ellipsis grow">${f.name}</span>
      ${unsaved.has(f.path) && html`<span class="code-dot" title="Unsaved changes"></span>`}
    </button>`)}
  </div>`;
}
