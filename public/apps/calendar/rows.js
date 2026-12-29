// Rows of days with event chips: the month grid and the all-day strip of week and day view. Dragging works on both.
import { html, useState, useEffect, useRef, useLayoutEffect, Icon, cls } from '@os/ui';
import { diffDays, addDays, parseISO, formatTime, weekNumber } from './dates.js';
import { lanes, fit } from './layout.js';
import { onDay } from './model.js';

export const dayName = (date, options = { weekday: 'long', day: 'numeric', month: 'long' }) => parseISO(date).toLocaleDateString([], options);

/** "13:00 – 14:00", "All day", "Tue 29 Dec 22:00 – Wed 30 Dec 01:00". */
export function timeText(item, clock24) {
  if (item.kind === 'task') return item.time ? `Due ${formatTime(item.time, clock24)}` : 'Due';
  if (item.kind === 'birthday') return item.age ? `Birthday, turns ${item.age}` : 'Birthday';
  const short = { weekday: 'short', day: 'numeric', month: 'short' };
  if (item.allDay) return item.date === item.endDate ? 'All day' : `${dayName(item.date, short)} – ${dayName(item.endDate, short)}`;
  const from = formatTime(item.start, clock24);
  const to = formatTime(item.end, clock24);
  if (item.date === item.last) return `${from} – ${to}`;
  return `${dayName(item.date, short)} ${from} – ${dayName(item.endDate, short)} ${to}`;
}

/** A finger scrolls the grid and taps; only a mouse or pen drags. */
let pointer = 'mouse';
addEventListener('pointerdown', (e) => { pointer = e.pointerType; }, true);
export const byFinger = () => pointer === 'touch';

export const itemTitle = (item) => (item.kind === 'event' ? item.title || '(No title)' : item.title);
export const colourStyle = (item) => (item.color ? `--ev:${item.color}` : '');

export function useSize(ref) {
  const [size, setSize] = useState({ width: 1000, height: 600 });
  useLayoutEffect(() => {
    const el = ref.current;
    const read = (width, height) => { if (width && height) setSize((s) => (s.width === width && s.height === height ? s : { width, height })); };
    read(el.clientWidth, el.clientHeight);
    const ro = new ResizeObserver(([e]) => read(e.contentRect.width, e.contentRect.height));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return size;
}

export function TaskCheck({ item, onToggle }) {
  return html`<button type="button" class=${cls('cal-check', item.done && 'done')} role="checkbox" aria-checked=${item.done}
    aria-label=${`${item.done ? 'Mark not done' : 'Mark done'}: ${item.title}`} title=${item.done ? 'Mark not done' : 'Mark done'}
    onClick=${(e) => { e.stopPropagation(); onToggle(item); }}>${item.done && html`<${Icon} name="check" size=${10} />`}</button>`;
}

/** One event, task or birthday in a day cell. */
export function Chip({ item, before, after, clock24, style, dragging, on, begin }) {
  const event = item.kind === 'event';
  const bar = event && (item.allDay || item.date !== item.last);
  const time = event && !item.allDay ? formatTime(item.start, clock24, { short: true }) : '';
  const label = `${itemTitle(item)}, ${dayName(item.date)}, ${timeText(item, clock24)}`;
  return html`<div class=${cls('cal-chip', item.kind, bar && 'bar', event && !bar && 'timed', item.done && 'done', before && 'before', after && 'after', dragging && 'dragging')}
    style=${`${style || ''};${colourStyle(item)}`} data-key=${item.key} tabindex="0" role="button" aria-label=${label} title=${`${itemTitle(item)}\n${timeText(item, clock24)}${item.location ? '\n' + item.location : ''}`}
    onPointerDown=${(e) => begin?.(e, item)} onClick=${(e) => { if (!begin || e.detail === 0 || byFinger()) on.open(item); }}
    onContextMenu=${(e) => on.menu(e, item)}
    onKeyDown=${(e) => {
      if (e.target !== e.currentTarget) return;
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); on.open(item); }
      if ((e.key === 'Delete' || e.key === 'Backspace') && event) { e.preventDefault(); on.remove(item); }
    }}>
    ${item.kind === 'task' && html`<${TaskCheck} item=${item} onToggle=${on.toggle} />`}
    ${item.kind === 'birthday' && html`<${Icon} name="flower-2" size=${12} />`}
    ${event && !bar && html`<span class="cal-dot"></span>`}
    ${time && html`<span class="cal-chip-time">${time}</span>`}
    <span class="cal-chip-title">${itemTitle(item)}${item.kind === 'birthday' && item.age ? ` (${item.age})` : ''}</span>
    ${item.repeating && html`<${Icon} name="repeat" size=${10} class="cal-chip-mark" />`}
  </div>`;
}

/**
 * Pointer dragging over day cells: a chip moves by whole days; empty space selects days for a new event.
 */
export function useDayDrag(rootRef, on) {
  const [drag, setDrag] = useState(null);
  const handlers = useRef(on);
  handlers.current = on;
  const stop = useRef(null);
  useEffect(() => () => stop.current?.(), []);

  const dateAt = (x, y) => {
    const root = rootRef.current;
    for (const el of document.elementsFromPoint(x, y)) if (el.classList.contains('cal-cell') && root.contains(el)) return el.dataset.date;
    return null;
  };

  const begin = (e, item = null) => {
    if (e.button !== 0 || byFinger() || e.target.closest('button')) return;
    e.stopPropagation();
    e.preventDefault(); // no text selection while dragging
    if (item) e.currentTarget.focus({ preventScroll: true });
    const from = dateAt(e.clientX, e.clientY);
    if (!from) return;
    const movable = !item || item.kind !== 'birthday';
    const state = { item, from, to: from, moved: false };
    const move = (ev) => {
      if (!state.moved && Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) < 5) return;
      state.moved = true;
      if (!movable) return;
      state.to = dateAt(ev.clientX, ev.clientY) || state.to;
      const box = rootRef.current.getBoundingClientRect();
      setDrag({ ...state, x: ev.clientX - box.left, y: ev.clientY - box.top });
    };
    const finish = () => {
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', up);
      removeEventListener('pointercancel', finish);
      removeEventListener('keydown', escape, true);
      stop.current = null;
      setDrag(null);
    };
    const up = (ev) => {
      const inside = dateAt(ev.clientX, ev.clientY);
      finish();
      if (item) {
        if (!state.moved) handlers.current.open(item);
        // Dropped outside the days: the move is off.
        else if (inside && state.to !== state.from) handlers.current.moveDays(item, diffDays(state.to, state.from));
      } else {
        const [a, b] = [state.from, state.to].sort();
        handlers.current.createDays(a, b);
      }
    };
    const escape = (ev) => { if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); finish(); } };
    stop.current?.();
    stop.current = finish;
    addEventListener('pointermove', move);
    addEventListener('pointerup', up);
    addEventListener('pointercancel', finish);
    addEventListener('keydown', escape, true);
  };

  /** Should this day light up for the drag in progress? */
  const lit = (date) => {
    if (!drag) return false;
    if (!drag.item) {
      const [a, b] = [drag.from, drag.to].sort();
      return date >= a && date <= b;
    }
    const start = addDays(drag.item.date, diffDays(drag.to, drag.from));
    return date >= start && date <= addDays(start, diffDays(drag.item.endDate, drag.item.date));
  };

  const ghost = drag?.item && html`<div class="cal-ghost" style=${`left:${drag.x + 12}px;top:${drag.y + 10}px;${colourStyle(drag.item)}`}>
    <strong>${itemTitle(drag.item)}</strong> ${dayName(addDays(drag.item.date, diffDays(drag.to, drag.from)), { weekday: 'short', day: 'numeric', month: 'short' })}</div>`;

  /** A finger's tap on an empty day (a mouse is handled by begin). */
  const tap = (date) => {
    if (!byFinger()) return;
    if (handlers.current.tapDay) handlers.current.tapDay(date);
    else handlers.current.createDays(date, date);
  };

  return { begin, tap, lit, ghost, key: drag?.item?.key };
}

/** A row of consecutive days with its bars and chips. `max` is how many lanes fit. */
export function DayRow({ days, items, max, today, selected, month, numbers, weeks, clock24, drag, on, onMore }) {
  const placed = lanes(items, days);
  const { shown, more } = fit(placed, max, days.length);
  const header = numbers ? 26 : 3;
  return html`<div class=${cls('cal-week', !numbers && 'strip')} style=${`grid-template-columns:repeat(${days.length},minmax(0,1fr));grid-template-rows:${header}px repeat(${max},20px) minmax(0,1fr)`}>
    ${days.map((d, i) => html`<div key=${d} class=${cls('cal-cell', month && d.slice(0, 7) !== month && 'other', d === today && 'today', d === selected && 'selected', drag.lit(d) && 'drop', [0, 6].includes(parseISO(d).getDay()) && 'weekend')}
      data-date=${d} style=${`grid-column:${i + 1}`} aria-label=${dayName(d, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
      onPointerDown=${(e) => drag.begin(e)} onClick=${(e) => { if (!e.target.closest('button')) drag.tap(d); }} onContextMenu=${(e) => on.dayMenu(e, d)}>
      ${numbers && html`<div class="cal-cell-head">
        ${weeks && i === 0 && html`<span class="cal-weeknum" title="Week number">W${weekNumber(days[0])}</span>`}
        <button type="button" class="cal-daynum" title=${`Open ${dayName(d)}`} onClick=${() => on.showDay(d)}>${d.slice(8) === '01' ? dayName(d, { day: 'numeric', month: 'short' }) : Number(d.slice(8))}</button>
      </div>`}
    </div>`)}
    ${shown.map((p) => html`<${Chip} key=${p.item.key} item=${p.item} before=${p.before} after=${p.after} clock24=${clock24} on=${on} begin=${drag.begin} dragging=${drag.key === p.item.key}
      style=${`grid-column:${p.from + 1} / ${p.to + 2};grid-row:${p.lane + 2}`} />`)}
    ${more.map((n, i) => n > 0 && html`<button type="button" key=${'more' + days[i]} class="cal-more" style=${`grid-column:${i + 1};grid-row:${max + 1}`}
      aria-label=${`${n} more on ${dayName(days[i])}`} onClick=${(e) => onMore(e, days[i])}>+${n} more</button>`)}
  </div>`;
}

/** Everything on one day, opened from "+N more". */
export function DayPopover({ date, items, x, y, width, height, clock24, on, onClose }) {
  const ref = useRef();
  useEffect(() => ref.current.querySelector('.cal-chip, button')?.focus(), []);
  const list = onDay(items, date);
  const w = 260;
  return html`<div class="cal-pop-back" onPointerDown=${(e) => { if (e.target === e.currentTarget) onClose(); }}>
    <div class="cal-popover" ref=${ref} role="dialog" aria-label=${dayName(date)} style=${`left:${Math.max(6, Math.min(x - w / 2, width - w - 6))}px;top:${Math.max(6, Math.min(y - 20, height - 320))}px;width:${w}px`}
      onKeyDown=${(e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } }}>
      <div class="row"><strong class="grow">${dayName(date, { weekday: 'long', day: 'numeric', month: 'short' })}</strong>
        <button type="button" class="iconbtn" title="Close" aria-label="Close" onClick=${onClose}><${Icon} name="x" size=${14} /></button></div>
      <div class="cal-pop-list">${list.map((item) => html`<${Chip} key=${item.key} item=${item} clock24=${clock24}
        on=${{ ...on, open: (it) => { onClose(); on.open(it); } }} />`)}</div>
      <button type="button" class="btn btn-small" onClick=${() => { onClose(); on.showDay(date); }}>Open day</button>
    </div>
  </div>`;
}

export const weekDates = (first, n = 7) => Array.from({ length: n }, (_, i) => addDays(first, i));
