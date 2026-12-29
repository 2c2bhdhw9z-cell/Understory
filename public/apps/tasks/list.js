// The list view: sections of rows, with drag to reorder.
import { html, useState, useEffect, Icon, IconButton, cls } from '@os/ui';
import { Check, Meta } from './parts.js';

export function Row({ task, ui, showDue, showList, dropMark }) {
  const picked = ui.selected.has(task.id);
  return html`<div class=${cls('tasks-row', task.done && 'done', picked && 'selected', ui.openId === task.id && 'open', ui.flash === task.id && 'flash', dropMark)}
    data-task=${task.id} role="listitem" tabindex=${ui.cursor === task.id ? 0 : -1} aria-selected=${picked} draggable=${true}
    onClick=${(e) => ui.click(e, task.id)} onDblClick=${() => ui.open(task.id, 'title')} onContextMenu=${(e) => ui.menu(e, task.id)}
    onDragStart=${(e) => ui.dragStart(e, task.id)} onDragEnd=${ui.dragEnd}>
    ${ui.selecting && html`<button type="button" role="checkbox" aria-checked=${picked} class=${cls('tasks-pick', picked && 'on')}
      aria-label=${`Select ${task.title || 'Untitled task'}`} onClick=${(e) => { e.stopPropagation(); ui.toggleSelect(task.id); }}><${Icon} name="check" size=${11} /></button>`}
    <${Check} task=${task} onToggle=${() => ui.toggle(task.id)} />
    <div class="tasks-rowmain">
      <div class="tasks-title">${task.title || html`<span class="muted">Untitled task</span>`}</div>
      <${Meta} task=${task} ui=${ui} showDue=${showDue} showList=${showList} />
    </div>
    ${task.priority > 0 && html`<span class=${cls('tasks-flag', 'p' + task.priority)} title=${['', 'Low', 'Medium', 'High'][task.priority] + ' priority'}><${Icon} name="flag" size=${13} /></span>`}
    <${IconButton} icon="more-horizontal" title="Task actions" size=${15} class="tasks-more" onClick=${(e) => { e.stopPropagation(); ui.menu(e, task.id); }}
      onDblClick=${(e) => e.stopPropagation()} />
  </div>`;
}

export function ListView({ groups, ui, collapsed, onCollapse, view, searching, dragging, onDrop, actions = {} }) {
  const [mark, setMark] = useState(null); // where a drop would land: {key, index}
  useEffect(() => { if (!dragging) setMark(null); }, [dragging]);

  const over = (e, key, index) => {
    if (!dragging) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = 'move';
    if (mark?.key !== key || mark.index !== index) setMark({ key, index });
  };
  const drop = (e) => {
    e.preventDefault();
    e.stopPropagation();
    const at = mark;
    setMark(null);
    const group = at && groups.find((g) => g.key === at.key);
    if (group) onDrop(group, at.index);
  };

  return html`<div class="tasks-list" role="list" aria-label="Tasks" onDrop=${drop}
    onDragOver=${(e) => { const last = groups.filter((g) => !g.muted && !g.fixed).at(-1); if (last) over(e, last.key, last.tasks.length); }}
    onDragLeave=${(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setMark(null); }}>
    ${groups.map((g) => {
      const shut = g.collapsible && collapsed.includes(g.key);
      return html`<section class=${cls('tasks-group', g.muted && 'muted-group', g.danger && 'danger-group')} key=${g.key} aria-label=${g.label || 'Tasks'}>
        ${g.label && html`<div class="tasks-grouphead" onDragOver=${(e) => !g.muted && !g.fixed && over(e, g.key, 0)}>
          ${g.collapsible ? html`<button type="button" aria-expanded=${!shut} onClick=${() => onCollapse(g.key)}>
              <${Icon} name=${shut ? 'chevron-right' : 'chevron-down'} size=${13} />${g.label}<span>${g.tasks.length}</span></button>`
            : html`<h4>${g.label}<span>${g.tasks.length}</span></h4>`}
          ${actions[g.key] && html`<button type="button" class="tasks-groupaction" onClick=${actions[g.key].run}>${actions[g.key].label}</button>`}
        </div>`}
        ${!shut && g.tasks.map((t, i) => {
          const dropMark = mark?.key === g.key ? (mark.index === i ? 'drop-before' : mark.index === i + 1 && i === g.tasks.length - 1 ? 'drop-after' : '') : '';
          return html`<div key=${t.id} onDragOver=${(e) => {
            if (g.muted || g.fixed) return;
            const r = e.currentTarget.getBoundingClientRect();
            over(e, g.key, e.clientY > r.top + r.height / 2 ? i + 1 : i);
          }}><${Row} task=${t} ui=${ui} dropMark=${dropMark}
            showDue=${!(view === 'upcoming' || view === 'overdue') || searching}
            showList=${!(view.startsWith('list:') || view === 'inbox' || view === 'all') || searching} /></div>`;
        })}
      </section>`;
    })}
  </div>`;
}
