// Board view: columns by priority or list; drag cards between and within them.
import { html, useState, useEffect, Icon, IconButton, cls } from '@os/ui';
import { Check, Meta } from './parts.js';
import { comparator, inView, matchesQuery, iso, listKey } from './model.js';

const DONE_SHOWN = 30;

/** Columns for the tasks of the current view. Each `patch` is what a task takes on when dropped there. */
export function boardColumns(tasks, { view, by, lists, today, time, sort, query, tag, showDone }) {
  const cmp = comparator(sort);
  const scope = view === 'done' ? 'all' : view;
  const wanted = (t) => (!tag || t.tags.includes(tag)) && (query.trim() ? matchesQuery(t, query) : true);
  const open = tasks.filter((t) => !t.done && wanted(t) && (query.trim() || inView(t, scope, today, time))).sort(cmp);
  let columns;
  if (by === 'list') {
    const inbox = { name: '', color: 'var(--muted)' };
    const names = scope === 'inbox' ? [inbox] : scope.startsWith('list:') ? lists.filter((l) => listKey(l.name) === listKey(scope.slice(5))) : [inbox, ...lists];
    columns = names.map((l) => ({
      key: 'list-' + listKey(l.name), label: l.name || 'Inbox', color: l.color, patch: { list: l.name },
      tasks: open.filter((t) => listKey(t.list) === listKey(l.name)),
    }));
  } else {
    columns = [[3, 'High', 'var(--danger)'], [2, 'Medium', 'var(--warning)'], [1, 'Low', 'var(--info)'], [0, 'No priority', 'var(--muted)']].map(([priority, label, color]) => ({
      key: 'priority-' + priority, label, color, patch: { priority }, tasks: open.filter((t) => t.priority === priority),
    }));
  }
  if (showDone) {
    const listName = scope === 'inbox' ? '' : scope.startsWith('list:') ? scope.slice(5) : null;
    const done = tasks.filter((t) => t.done && wanted(t) && (listName === null || listKey(t.list) === listKey(listName)) && (scope !== 'today' || (t.doneAt && iso(t.doneAt) === today)))
      .sort((a, b) => (b.doneAt || 0) - (a.doneAt || 0));
    columns.push({ key: 'done', label: 'Done', color: 'var(--success)', done: true, tasks: done.slice(0, DONE_SHOWN), more: done.length - DONE_SHOWN });
  }
  return columns;
}

function Card({ task, ui, by, dropMark }) {
  const picked = ui.selected.has(task.id);
  return html`<div class=${cls('tasks-card', task.done && 'done', picked && 'selected', ui.openId === task.id && 'open', ui.flash === task.id && 'flash', dropMark, 'p' + task.priority)}
    data-task=${task.id} role="listitem" tabindex=${ui.cursor === task.id ? 0 : -1} aria-selected=${picked} draggable=${true}
    onClick=${(e) => ui.click(e, task.id)} onDblClick=${() => ui.open(task.id, 'title')} onContextMenu=${(e) => ui.menu(e, task.id)}
    onDragStart=${(e) => ui.dragStart(e, task.id)} onDragEnd=${ui.dragEnd}>
    <${Check} task=${task} onToggle=${() => ui.toggle(task.id)} />
    <div class="tasks-rowmain">
      <div class="tasks-title">${task.title || html`<span class="muted">Untitled task</span>`}</div>
      <${Meta} task=${task} ui=${ui} showList=${by !== 'list'} />
    </div>
  </div>`;
}

function AddCard({ column, onAdd }) {
  const [text, setText] = useState('');
  const add = () => { if (text.trim()) { onAdd(column, text); setText(''); } };
  return html`<input class="tasks-addcard" aria-label=${`Add a task to ${column.label}`} placeholder="+ Add a task" value=${text} maxlength="400"
    onInput=${(e) => setText(e.target.value)}
    onKeyDown=${(e) => {
      if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); add(); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); e.currentTarget.blur(); }
    }} />`;
}

export function Board({ columns, ui, by, dragging, onDrop, onAdd }) {
  const [mark, setMark] = useState(null); // {key, index}
  useEffect(() => { if (!dragging) setMark(null); }, [dragging]);
  const over = (e, key, index) => {
    if (!dragging) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = 'move';
    if (mark?.key !== key || mark.index !== index) setMark({ key, index });
  };

  // Columns out of sight come to the pointer when it nears an edge.
  const scroll = (e) => {
    if (!dragging) return;
    const r = e.currentTarget.getBoundingClientRect();
    if (e.clientX > r.right - 60) e.currentTarget.scrollLeft += 18;
    else if (e.clientX < r.left + 60) e.currentTarget.scrollLeft -= 18;
  };

  return html`<div class="tasks-board" aria-label="Board" onDragOverCapture=${scroll}>
    ${columns.map((c) => html`<section class=${cls('tasks-col', mark?.key === c.key && 'drop')} key=${c.key} aria-label=${c.label}
      onDragOver=${(e) => over(e, c.key, c.tasks.length)}
      onDragLeave=${(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setMark((m) => (m?.key === c.key ? null : m)); }}
      onDrop=${(e) => { e.preventDefault(); e.stopPropagation(); const index = mark?.key === c.key ? mark.index : c.tasks.length; setMark(null); onDrop(c, index); }}>
      <header class="tasks-colhead"><i class="tasks-dot" style=${`background:${c.color}`}></i><h4>${c.label}</h4><span class="muted">${c.tasks.length}</span></header>
      <div class="tasks-cards" role="list">
        ${c.tasks.map((t, i) => html`<div key=${t.id} onDragOver=${(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          over(e, c.key, e.clientY > r.top + r.height / 2 ? i + 1 : i);
        }}><${Card} task=${t} ui=${ui} by=${by} dropMark=${mark?.key === c.key ? (mark.index === i ? 'drop-before' : mark.index === i + 1 && i === c.tasks.length - 1 ? 'drop-after' : '') : ''} /></div>`)}
        ${!c.tasks.length && html`<div class="tasks-colempty">${c.done ? 'Drop a task here to complete it' : 'Drop tasks here'}</div>`}
        ${c.more > 0 && html`<div class="tasks-colempty">and ${c.more} older</div>`}
      </div>
      ${!c.done && html`<${AddCard} column=${c} onAdd=${onAdd} />`}
    </section>`)}
  </div>`;
}
