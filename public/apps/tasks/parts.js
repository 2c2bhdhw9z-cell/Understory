// Small pieces shared by the list, the board and the detail pane.
import { html, useState, useRef, useLayoutEffect, Icon, cls, fmt } from '@os/ui';
import { dayLabel, isOverdue } from './model.js';

export const PRIORITY_NAMES = ['No priority', 'Low priority', 'Medium priority', 'High priority'];

export function Check({ task, onToggle }) {
  const name = task.title || 'Untitled task';
  return html`<button type="button" role="checkbox" aria-checked=${task.done} class=${cls('tasks-check', 'p' + task.priority, task.done && 'done')}
    aria-label=${`${task.done ? 'Mark not done' : 'Complete'}: ${name}`} title=${task.done ? 'Mark not done' : 'Complete'}
    onClick=${(e) => { e.stopPropagation(); onToggle(); }}><${Icon} name="check" size=${12} /></button>`;
}

export const timeText = (due, time) => fmt.time(new Date(`${due}T${time}`));

/** Everything about a task that fits on one line under its title. */
export function Meta({ task, ui, showDue = true, showList = true }) {
  const done = task.subtasks.filter((s) => s.done).length;
  const list = showList && task.list && ui.colorOf(task.list);
  const overdue = isOverdue(task, ui.today, ui.time);
  const due = task.done ? '' : showDue && task.due ? dayLabel(task.due, ui.today) : '';
  const when = [due, !task.done && task.time && timeText(task.due, task.time)].filter(Boolean).join(' ');
  const finished = task.done && task.doneAt ? `Done ${fmt.time(task.doneAt)}` : '';
  const bits = [
    when && html`<span class=${cls('tasks-due', overdue ? 'over' : task.due === ui.today && 'now')}><${Icon} name="calendar" size=${12} />${when}</span>`,
    finished && html`<span><${Icon} name="check-circle" size=${12} />${finished}</span>`,
    task.repeat && html`<span title="Repeats"><${Icon} name="repeat" size=${12} /></span>`,
    task.subtasks.length > 0 && html`<span class="tasks-subcount" title=${`${done} of ${task.subtasks.length} subtasks done`}><${Icon} name="list-checks" size=${12} />${done}/${task.subtasks.length}
      <i class="tasks-minibar"><b style=${`width:${(100 * done) / task.subtasks.length}%`}></b></i></span>`,
    task.notes.trim() && html`<span title="Has notes"><${Icon} name="file-text" size=${12} /></span>`,
    ...task.tags.map((tag) => html`<span class="tasks-tag">#${tag}</span>`),
    list && html`<span class="tasks-inlist"><i class="tasks-dot" style=${`background:${list}`}></i>${task.list}</span>`,
  ].filter(Boolean);
  return bits.length ? html`<div class="tasks-meta">${bits}</div>` : null;
}

export function Ring({ value, size = 44, empty = false }) {
  const r = size / 2 - 4;
  const len = 2 * Math.PI * r;
  return html`<svg class="tasks-ring" width=${size} height=${size} viewBox=${`0 0 ${size} ${size}`} aria-hidden="true">
    <circle cx=${size / 2} cy=${size / 2} r=${r} fill="none" stroke="var(--surface-3)" stroke-width="5" />
    ${value > 0 && html`<circle cx=${size / 2} cy=${size / 2} r=${r} fill="none" stroke="var(--accent-line)" stroke-width="5" stroke-linecap="round"
      stroke-dasharray=${`${len * Math.min(1, value)} ${len}`} transform=${`rotate(-90 ${size / 2} ${size / 2})`} />`}
    ${value >= 1 ? html`<path d="M-6 0.5l4 4 8-9" transform=${`translate(${size / 2} ${size / 2}) scale(${size / 44})`} fill="none" stroke="var(--accent-line)" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" />`
      : size >= 36 && html`<text x="50%" y="50%" dy="0.36em" text-anchor="middle">${empty ? '–' : `${Math.round(value * 100)}%`}</text>`}
  </svg>`;
}

/**
 * An input or textarea that shows `value` but is never rewritten while it has the keyboard,
 * so saves and changes from other windows cannot move the cursor or eat typing.
 */
export function Field({ as = 'input', value, onType, onBlur, inputRef, ...rest }) {
  const own = useRef();
  const ref = inputRef || own;
  const latest = useRef(value);
  latest.current = value;
  const grow = () => {
    const el = ref.current;
    if (as !== 'textarea' || !el) return;
    // A one-line title fits its text. A larger box only grows, so the pane never jumps while you type.
    if (rest.rows === '1') el.style.height = 'auto';
    else if (el.scrollHeight <= el.clientHeight) return;
    el.style.height = el.scrollHeight + 2 + 'px';
  };
  const sync = () => {
    const el = ref.current;
    if (el && el.value !== String(latest.current)) el.value = latest.current;
    grow();
  };
  useLayoutEffect(() => {
    if (document.activeElement !== ref.current) sync();
    else grow();
  });
  const Tag = as;
  return html`<${Tag} ref=${ref} ...${rest}
    onInput=${(e) => { grow(); onType?.(e.target.value, e); }}
    onBlur=${(e) => { onBlur?.(e.target.value, e); sync(); }} />`;
}

/** Width of an element, kept up to date, for layouts that follow the window rather than the screen. */
export function useWidth(ref) {
  const [width, setWidth] = useState(1000);
  useLayoutEffect(() => {
    setWidth(ref.current.clientWidth || 1000);
    const ro = new ResizeObserver(([e]) => { if (e.contentRect.width) setWidth(e.contentRect.width); });
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return width;
}
