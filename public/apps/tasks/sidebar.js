// Left column: today's progress, the smart views, your lists and tags.
import { html, useState, Icon, IconButton, SideItem, SideTitle, cls } from '@os/ui';
import { Ring } from './parts.js';
import { listKey } from './model.js';

export const VIEWS = [
  { id: 'today', label: 'Today', icon: 'sun' },
  { id: 'upcoming', label: 'Upcoming', icon: 'calendar' },
  { id: 'overdue', label: 'Overdue', icon: 'alert-triangle' },
  { id: 'all', label: 'All', icon: 'layers' },
  { id: 'done', label: 'Done', icon: 'check-circle' },
];

export function Summary({ summary, onOverdue, size }) {
  const { done, total, left, overdue } = summary;
  return html`<div class="tasks-summary">
    <${Ring} value=${total ? done / total : 0} size=${size} empty=${!total} />
    <div class="tasks-summary-text">
      <strong>${!total ? 'Nothing due today' : !left ? 'All done today' : `${done} of ${total} done`}</strong>
      <span class="muted">${!total ? 'Enjoy the quiet.' : !left ? `${done} finished. Nicely done.` : `${left} left today`}</span>
      ${overdue > 0 && html`<button type="button" class="tasks-overlink" onClick=${onOverdue}>${overdue} overdue</button>`}
    </div>
  </div>`;
}

/**
 * `drag` is true while tasks are being dragged: views and lists then accept the drop.
 */
export function Sidebar({ view, counts, lists, listCounts, tags, tag, summary, drag, onView, onTag, onNewList, onListMenu, onTagMenu, onDropList, onDropView }) {
  const [over, setOver] = useState(null);
  const target = (key, run) => (drag ? {
    onDragOver: (e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; if (over !== key) setOver(key); },
    onDragLeave: (e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOver((o) => (o === key ? null : o)); },
    onDrop: (e) => { e.preventDefault(); e.stopPropagation(); setOver(null); run(); },
  } : {});
  const item = (id, label, icon, count, extra = {}) => html`<div class=${cls('tasks-navrow', over === id && 'drop')} key=${id} ...${extra.drop || {}}>
    <${SideItem} icon=${icon} label=${label} active=${view === id} count=${count || ''} color=${extra.color} data-view=${id}
      onClick=${() => onView(id)} onContextMenu=${extra.menu} />
    ${extra.menu && html`<${IconButton} icon="more-horizontal" title=${`Options for ${label}`} size=${14} class="tasks-more" onClick=${extra.menu} />`}
  </div>`;

  return html`<nav class="sidebar tasks-side" aria-label="Views and lists">
    <${Summary} summary=${summary} onOverdue=${() => onView('overdue')} />
    ${VIEWS.map((v) => item(v.id, v.label, v.icon, counts[v.id], {
      color: v.id === 'overdue' && counts.overdue ? 'var(--danger)' : '',
      drop: v.id === 'today' ? target('today', () => onDropView('today')) : {},
    }))}
    <div class="tasks-sidehead"><${SideTitle}>Lists<//><${IconButton} icon="plus" title="New list" size=${14} onClick=${onNewList} /></div>
    ${item('inbox', 'Inbox', 'inbox', counts.inbox, { drop: target('inbox', () => onDropList('')) })}
    ${lists.map((l) => item('list:' + l.name, l.name, 'circle', listCounts.get(listKey(l.name)), {
      color: l.color,
      drop: target('list:' + l.name, () => onDropList(l.name)),
      menu: (e) => onListMenu(e, l),
    }))}
    ${!lists.length && html`<div class="tasks-hint">Make a list with + or type @Name when adding a task.</div>`}
    <${SideTitle}>Tags<//>
    ${tags.length ? html`<div class="tasks-tagcloud">${tags.map(([name, count]) => html`
      <button type="button" key=${name} class=${cls('tasks-tagbtn', tag === name && 'active')} aria-pressed=${tag === name}
        onClick=${() => onTag(tag === name ? null : name)} onContextMenu=${(e) => onTagMenu(e, name)}>#${name}<span>${count || ''}</span></button>`)}</div>`
      : html`<div class="tasks-hint">Type #word in a task to tag it.</div>`}
  </nav>`;
}
