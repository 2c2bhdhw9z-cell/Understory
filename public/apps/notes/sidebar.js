// The left column: search, sort, All/Trash, tags and the list of notes.
import { html, useRef, Icon, SearchBox, SideItem, SideTitle, Button, cls, fmt } from '@os/ui';
import { excerpt, snippet, highlightParts, taskProgress } from './md.js';

export const SORTS = [
  { value: 'edited', label: 'Last edited' },
  { value: 'created', label: 'Date created' },
  { value: 'title', label: 'Title A–Z' },
];

export const editedAt = (n) => n.editedAt || n.updatedAt;

export function sortNotes(list, sort) {
  const by = sort === 'title' ? (a, b) => (a.title || 'Untitled note').localeCompare(b.title || 'Untitled note', undefined, { numeric: true, sensitivity: 'base' })
    : sort === 'created' ? (a, b) => b.createdAt - a.createdAt
      : (a, b) => editedAt(b) - editedAt(a);
  return list.slice().sort(by);
}

// Cached per document object: the list is redrawn on every keystroke.
const cache = new WeakMap();
const summary = (n) => {
  let s = cache.get(n);
  if (!s) cache.set(n, (s = { tasks: taskProgress(n.body), excerpt: excerpt(n.body) }));
  return s;
};

const marked = (text, terms) => highlightParts(text, terms).map((p) => (p.hit ? html`<mark>${p.text}</mark>` : p.text));

export function NoteList({ loading, items, total, currentId, list, setList, tags, tag, setTag, query, setQuery, terms, sort, setSort, counts, onOpen, onMenu, onDelete, onEmptyTrash }) {
  const box = useRef();
  const words = terms.filter((t) => t[0] !== '#');
  const trash = list === 'trash';

  const onKeyDown = (e) => {
    const id = e.target.closest('[data-id]')?.dataset.id;
    const i = items.findIndex((n) => n.id === id);
    if (i < 0) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const next = items[i + (e.key === 'ArrowDown' ? 1 : -1)];
      if (!next) return;
      onOpen(next.id);
      box.current.querySelector(`[data-id="${next.id}"]`)?.focus();
    } else if (e.key === 'Delete') {
      e.preventDefault();
      const after = items[i + 1] || items[i - 1];
      onDelete(items[i]).then(() => after && box.current.querySelector(`[data-id="${after.id}"]`)?.focus());
    } else if (e.key === 'F2') {
      e.preventDefault();
      onOpen(id, { focus: 'title' });
    }
  };

  const onSearchKey = (e) => {
    if (e.target.tagName !== 'INPUT' || !items[0]) return;
    if (e.key === 'Enter') { e.preventDefault(); onOpen(items[0].id); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); box.current.querySelector('[data-id]')?.focus(); }
  };

  const row = (n) => {
    const { tasks, excerpt: first } = summary(n);
    return html`<button type="button" class=${cls('notes-item', n.id === currentId && 'active')} key=${n.id} data-id=${n.id}
      aria-current=${n.id === currentId ? 'true' : undefined} onClick=${() => onOpen(n.id)} onContextMenu=${(e) => onMenu(e, n)}>
      <span class="notes-item-title">
        ${n.pinned && !trash && html`<${Icon} name="pin" size=${12} class="notes-pinmark" />`}
        <span class="ellipsis">${marked(n.title || 'Untitled note', words)}</span>
        ${tasks.total > 0 && html`<span class="notes-progress" title=${`${tasks.done} of ${tasks.total} tasks done`}><${Icon} name="check" size=${10} />${tasks.done}/${tasks.total}</span>`}
      </span>
      <span class="notes-item-sub"><span class="notes-item-date">${fmt.shortDate(sort === 'created' ? n.createdAt : editedAt(n))}</span> ${marked(words.length ? snippet(n.body, words) : first || 'No text yet', words)}</span>
    </button>`;
  };

  const pinned = trash ? [] : items.filter((n) => n.pinned);
  const rest = trash ? items : items.filter((n) => !n.pinned);

  return html`<nav class="notes-side" aria-label="Note list">
    <div class="notes-searchrow" onKeyDown=${onSearchKey}><${SearchBox} value=${query} onInput=${setQuery} placeholder="Search notes" /></div>
    <div class="notes-sidenav">
      <${SideItem} icon="notebook-pen" label="All notes" count=${counts.notes} active=${!trash && !tag} onClick=${() => { setList('notes'); setTag(null); }} />
      <${SideItem} icon="trash-2" label="Trash" count=${counts.trash} active=${trash} onClick=${() => { setList('trash'); setTag(null); }} />
    </div>
    ${!trash && tags.length > 0 && html`<${SideTitle}>Tags<//>
      <div class="notes-tags" role="group" aria-label="Tags">
        ${tags.map(([name, count]) => html`<button type="button" key=${name} class=${cls('notes-tagbtn', tag === name && 'active')} aria-pressed=${tag === name}
          title=${tag === name ? 'Show all notes' : `Show notes tagged #${name}`} onClick=${() => setTag(tag === name ? null : name)}>#${name}<span>${count}</span></button>`)}
      </div>`}
    <div class="notes-listhead">
      <span class="muted small">${query || tag ? `${items.length} of ${total}` : `${items.length} ${items.length === 1 ? 'note' : 'notes'}`}</span>
      <select class="notes-sort" aria-label="Sort notes" value=${sort} onChange=${(e) => setSort(e.target.value)}>
        ${SORTS.map((s) => html`<option value=${s.value}>${s.label}</option>`)}
      </select>
    </div>
    <div class="notes-list" ref=${box} onKeyDown=${onKeyDown}>
      ${pinned.length > 0 && html`<div class="notes-group">Pinned</div>`}
      ${pinned.map(row)}
      ${pinned.length > 0 && rest.length > 0 && html`<div class="notes-group">Others</div>`}
      ${rest.map(row)}
      ${items.length === 0 && !loading && html`<p class="notes-none">${query ? `No ${trash ? 'trashed ' : ''}notes match “${query}”.` : trash ? 'The trash is empty.' : tag ? `No notes tagged #${tag}.` : 'No notes yet. Write your first one with the button above.'}</p>`}
    </div>
    ${trash && counts.trash > 0 && html`<div class="notes-sidefoot"><${Button} variant="danger" small icon="trash-2" onClick=${onEmptyTrash}>Empty trash<//></div>`}
  </nav>`;
}
