/** The grid and list views, thumbnails and the inline rename box. */
import { html, useState, useEffect, useLayoutEffect, useRef, Icon, cls } from '@os/ui';
import { cachedThumb, loadThumb } from '../lib/thumbs.js';
import { iconFor, kindLabel, kindOf, parentOf, placeLabel, sizeLabel, whenLabel } from '../lib/util.js';

export function Thumb({ ctx, file, size }) {
  const image = kindOf(file) === 'image' && !file.trashedAt;
  const [src, setSrc] = useState(() => (image ? cachedThumb(file) : null));
  const [broken, setBroken] = useState(false);
  const holder = useRef();
  useEffect(() => {
    setBroken(false);
    if (!image) return undefined;
    const ready = cachedThumb(file);
    setSrc(ready);
    if (ready) return undefined;
    let alive = true;
    // Only pictures that come into view are fetched.
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((e) => e.isIntersecting)) return;
      observer.disconnect();
      loadThumb(ctx, file).then((url) => alive && setSrc(url), () => alive && setBroken(true));
    });
    observer.observe(holder.current);
    return () => { alive = false; observer.disconnect(); };
  }, [file.id, file.modified]);
  if (image && !broken) {
    return html`<span ref=${holder} class="files-thumb" style=${`width:${size}px;height:${size}px`}>
      ${src && html`<img src=${src} alt="" draggable=${false} onError=${() => setBroken(true)} />`}</span>`;
  }
  return html`<${Icon} name=${iconFor(file)} size=${size} class=${`files-ic files-ic-${kindOf(file)}`} />`;
}

/** Enter or clicking elsewhere saves, Escape keeps the old name. onDone resolves false to keep editing. */
function RenameInput({ item, onDone }) {
  const [value, setValue] = useState(item.name);
  const ref = useRef();
  const busy = useRef(false);
  // Before paint, so a fast typist never has the selection changed under their fingers.
  useLayoutEffect(() => {
    const input = ref.current;
    input.focus();
    const dot = item.name.lastIndexOf('.');
    input.setSelectionRange(0, item.type === 'dir' || dot <= 0 ? item.name.length : dot);
    input.scrollIntoView({ block: 'nearest' });
  }, []);
  const finish = async (name, viaBlur) => {
    if (busy.current) return;
    busy.current = true;
    if (!(await onDone(item, name, viaBlur))) {
      busy.current = false;
      ref.current?.focus();
    }
  };
  const stop = (e) => e.stopPropagation();
  return html`<input ref=${ref} class="input files-rename" aria-label="New name" spellcheck=${false} value=${value}
    onInput=${(e) => setValue(e.target.value)} onClick=${stop} onDblClick=${stop} onContextMenu=${stop}
    onKeyDown=${(e) => {
      e.stopPropagation();
      if (e.key === 'Enter') { e.preventDefault(); finish(value, false); }
      else if (e.key === 'Escape') { e.preventDefault(); finish(null, false); }
    }}
    onBlur=${() => finish(value, true)} />`;
}

const COLUMNS = {
  location: { label: 'Location', value: (f) => placeLabel(parentOf(f.path)) },
  from: { label: 'Original location', value: (f) => placeLabel(f.trashedFrom) },
  modified: { label: 'Modified', value: (f) => whenLabel(f.modified) },
  trashed: { label: 'Deleted', value: (f) => whenLabel(f.trashedAt) },
  type: { label: 'Type', value: kindLabel },
  size: { label: 'Size', value: sizeLabel },
};

const LAYOUTS = {
  folder: ['modified', 'type', 'size'],
  starred: ['location', 'modified', 'size'],
  recent: ['location', 'modified', 'size'],
  search: ['location', 'modified', 'size'],
  trash: ['from', 'trashed', 'size'],
};

export function FileView({ ctx, items, mode, kind, sel, cutIds, renaming, sort, onSort, handlers, dropKey }) {
  const itemProps = (f) => {
    const selected = sel.ids.has(f.id);
    const editing = renaming === f.id;
    const drop = f.type === 'dir' && kind !== 'trash' ? handlers.drop({ folder: f.path }, f.path) : {};
    return {
      role: 'option',
      'aria-selected': selected,
      'aria-label': f.name,
      'data-id': f.id,
      title: editing ? undefined : kind === 'search' && f.snippet ? f.snippet : f.name,
      class: cls(mode === 'grid' ? 'files-tile' : 'files-line', selected && 'selected', sel.cursor === f.id && 'cursor', cutIds.has(f.id) && 'cut', dropKey === f.path && 'drop'),
      draggable: kind !== 'trash' && !editing,
      onClick: (e) => handlers.click(e, f),
      onDblClick: (e) => handlers.open(e, f),
      onContextMenu: (e) => handlers.menu(e, f),
      onDragStart: (e) => handlers.dragStart(e, f),
      onDragEnd: handlers.dragEnd,
      ...drop,
    };
  };
  const name = (f) => (renaming === f.id ? html`<${RenameInput} item=${f} onDone=${handlers.renameDone} />` : html`<span class="files-name">${f.name}</span>`);
  const snippet = (f) => kind === 'search' && f.snippet && html`<small class="files-snippet muted">${f.snippet}</small>`;

  if (mode === 'grid') {
    return html`<div class="files-grid">${items.map((f) => html`<div key=${f.id} ...${itemProps(f)}>
      <div class="files-art"><${Thumb} ctx=${ctx} file=${f} size=${kindOf(f) === 'image' && !f.trashedAt ? 72 : 48} />
        ${f.starred && html`<span class="files-star" title="Starred"><${Icon} name="star" size=${13} /></span>`}</div>
      ${name(f)}${snippet(f)}
      ${(kind === 'search' || kind === 'recent' || kind === 'starred') && html`<small class="files-where muted">${placeLabel(parentOf(f.path))}</small>`}
      ${kind === 'trash' && html`<small class="files-where muted" title="Original location">${placeLabel(f.trashedFrom)}</small>`}
    </div>`)}</div>`;
  }

  const columns = LAYOUTS[kind];
  const head = (key, label) => html`<button type="button" class=${cls('files-th', `files-col-${key}`)} aria-label=${`Sort by ${label}`}
    aria-sort=${sort?.key === key ? (sort.dir > 0 ? 'ascending' : 'descending') : undefined} onClick=${() => onSort(key)}>
    <span class="ellipsis">${label}</span>${sort?.key === key && html`<${Icon} name=${sort.dir > 0 ? 'chevron-up' : 'chevron-down'} size=${13} />`}</button>`;
  return html`<div class="files-list">
    <div class="files-head">${head('name', 'Name')}${columns.map((c) => head(c, COLUMNS[c].label))}</div>
    ${items.map((f) => html`<div key=${f.id} ...${itemProps(f)}>
      <div class="files-col-name">
        <${Thumb} ctx=${ctx} file=${f} size=${22} />
        <div class="files-label">${name(f)}${snippet(f)}</div>
        ${f.starred && html`<span class="files-star" title="Starred"><${Icon} name="star" size=${12} /></span>`}
      </div>
      ${columns.map((c) => html`<div class=${`files-cell files-col-${c}`}>${COLUMNS[c].value(f)}</div>`)}
    </div>`)}
  </div>`;
}
