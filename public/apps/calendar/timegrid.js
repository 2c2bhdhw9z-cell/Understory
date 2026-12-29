// Week and day view: an all-day strip over a 24-hour grid. Drag empty time to create, drag events to move,
// drag their top or bottom edge to resize. Overlapping events stand side by side.
import { html, useState, useEffect, useRef, useLayoutEffect, Icon, cls } from '@os/ui';
import { addDays, diffDays, formatTime, minutesOf, parseISO, timeOf, weekNumber } from './dates.js';
import { columns, lanes } from './layout.js';
import { DayRow, byFinger, colourStyle, dayName, itemTitle, timeText, useDayDrag } from './rows.js';

export const HOUR = 48;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const spanMinutes = (it) => diffDays(it.endDate, it.date) * 1440 + minutesOf(it.end) - minutesOf(it.start);
/** Things that belong in the all-day strip rather than on the clock. */
export const isBanner = (it) => it.kind !== 'event' || it.allDay || spanMinutes(it) >= 1440;

/** The timed pieces of one day: [{ item, from, to }] in minutes. */
function segments(items, date) {
  const out = [];
  for (const item of items) {
    if (isBanner(item) || item.date > date || item.endDate < date) continue;
    const from = item.date === date ? minutesOf(item.start) : 0;
    const to = item.endDate === date ? minutesOf(item.end) : 1440;
    if (to > from || item.date === date) out.push({ item, from, to: Math.max(from, to) });
  }
  return out;
}

/** Minutes since 00:00 of `base` → the stored date and time. */
function fromMinutes(base, start, end) {
  const sd = Math.floor(start / 1440);
  const ed = Math.floor(end / 1440);
  return { date: addDays(base, sd), start: timeOf(start - sd * 1440), endDate: addDays(base, ed), end: timeOf(end - ed * 1440) };
}

/** Where a drag would put things, given the pointer's date and minute. */
export function dragResult(drag, point) {
  if (drag.type === 'create') {
    const floor = (m) => Math.floor(m / 15) * 15;
    const a = floor(drag.anchor.minute);
    const b = floor(point.minute);
    return fromMinutes(drag.anchor.date, Math.min(a, b), Math.max(a, b) + 15);
  }
  const { item } = drag;
  const start = minutesOf(item.start);
  const end = start + spanMinutes(item);
  const snap = (m) => Math.round(m / 15) * 15;
  const day = diffDays(point.date, item.date) * 1440;
  const at = day + point.minute;
  if (drag.type === 'move') {
    let next = start + snap(at - drag.grab - start);
    // Something within one day stays within the day it is dropped on.
    if (end <= 1440) next = clamp(next, day, day + 1440 - Math.max(end - start, 15));
    return fromMinutes(item.date, next, next + (end - start));
  }
  if (drag.type === 'end') return fromMinutes(item.date, start, Math.max(start + 15, snap(at)));
  return fromMinutes(item.date, Math.min(end - 15, Math.max(0, snap(at))), end);
}

export function TimeGrid({ days, items, today, now, selected, clock24, weekNumbers, scrollTick, on }) {
  const scroll = useRef();
  const body = useRef();
  const strip = useRef();
  const [drag, setDrag] = useState(null); // { type, item, anchor, grab, result }
  const stop = useRef(null);
  const dayDrag = useDayDrag(strip, { ...on, createDays: on.createAllDay });
  const nowDate = new Date(now);
  const nowMinutes = nowDate.getHours() * 60 + nowDate.getMinutes();

  // Show the working day (around now when today is visible), or earlier if something starts before that.
  useLayoutEffect(() => {
    let hour = days.includes(today) ? clamp(nowDate.getHours() - 3, 7, 15) : 7;
    for (const it of items) if (!isBanner(it) && days.includes(it.date)) hour = Math.min(hour, Number(it.start.slice(0, 2)));
    scroll.current.scrollTop = hour * HOUR - (hour ? 8 : 0);
  }, [scrollTick]); // once, and again when "Today" is pressed
  useEffect(() => () => stop.current?.(), []);

  const banners = items.filter(isBanner);
  const stripCap = days.length === 1 ? 8 : 4;
  const stripLanes = clamp(lanes(banners, days).reduce((n, p) => Math.max(n, p.lane + 1), 0), 1, stripCap);

  // ---------------------------------------------------------------- pointer

  const pointAt = (x, y) => {
    const cols = [...body.current.querySelectorAll('.cal-tg-col')];
    const col = cols.find((c) => x < c.getBoundingClientRect().right) || cols.at(-1);
    const top = body.current.getBoundingClientRect().top;
    return { date: col.dataset.date, minute: clamp(((y - top) / HOUR) * 60, 0, 1440) };
  };

  const begin = (e, type, item = null) => {
    if (e.button !== 0 || byFinger()) return; // a finger scrolls; its tap arrives as a click
    e.preventDefault();
    e.stopPropagation();
    if (item) e.currentTarget.closest('.cal-block').focus({ preventScroll: true });
    const origin = pointAt(e.clientX, e.clientY);
    const state = { type, item, anchor: origin, result: null, moved: false };
    if (type === 'move') state.grab = diffDays(origin.date, item.date) * 1440 + origin.minute - minutesOf(item.start);
    let last = { x: e.clientX, y: e.clientY };
    const update = () => {
      const point = pointAt(last.x, last.y);
      if (type === 'create') point.date = origin.date;
      state.result = dragResult(state, point);
      setDrag({ ...state });
    };
    const move = (ev) => {
      if (!state.moved && Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) < 5) return;
      state.moved = true;
      last = { x: ev.clientX, y: ev.clientY };
      const box = scroll.current.getBoundingClientRect();
      if (ev.clientY > box.bottom - 28) scroll.current.scrollTop += 16;
      else if (ev.clientY < box.top + 28) scroll.current.scrollTop -= 16;
      update();
    };
    const finish = () => {
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', up);
      removeEventListener('pointercancel', finish);
      removeEventListener('keydown', escape, true);
      stop.current = null;
      setDrag(null);
    };
    const up = async () => {
      const { moved, result } = state;
      finish();
      if (!moved) {
        if (item) return on.open(item);
        const from = Math.floor(origin.minute / 30) * 30;
        return on.createTimed(fromMinutes(origin.date, Math.min(from, 1410), Math.min(from + 60, 1440)));
      }
      if (type === 'create') return on.createTimed(result);
      const same = result.date === item.date && result.start === item.start && result.endDate === item.endDate && result.end === item.end;
      if (same) return;
      setDrag({ ...state }); // keep the preview until the change is saved
      await on.change(item, result);
      setDrag(null);
    };
    const escape = (ev) => { if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); finish(); } };
    stop.current?.();
    stop.current = finish;
    addEventListener('pointermove', move);
    addEventListener('pointerup', up);
    addEventListener('pointercancel', finish);
    addEventListener('keydown', escape, true);
  };

  // ---------------------------------------------------------------- drawing

  const place = (from, to, col = 0, cols = 1, span = 1) => `top:${(from / 60) * HOUR}px;height:${Math.max(20, ((to - from) / 60) * HOUR - 1)}px;left:calc(${(col / cols) * 100}% + 1px);width:calc(${(span / cols) * 100}% - 3px)`;

  const block = ({ item: seg, col, cols, span }, d) => {
    const { item, from, to } = seg;
    const short = to - from < 45;
    const time = `${formatTime(item.start, clock24, { short: !clock24 })} – ${formatTime(item.end, clock24, { short: !clock24 })}`;
    return html`<div key=${item.key} class=${cls('cal-block', short && 'short', drag?.item?.key === item.key && 'dragging')}
      style=${`${place(from, to, col, cols, span)};${colourStyle(item)}`} data-key=${item.key} tabindex="0" role="button"
      aria-label=${`${itemTitle(item)}, ${dayName(item.date)}, ${timeText(item, clock24)}`} title=${`${itemTitle(item)}\n${timeText(item, clock24)}${item.location ? '\n' + item.location : ''}`}
      onPointerDown=${(e) => begin(e, 'move', item)} onClick=${(e) => { if (e.detail === 0 || byFinger()) on.open(item); }} onContextMenu=${(e) => on.menu(e, item)}
      onKeyDown=${(e) => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); on.open(item); }
        if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); on.remove(item); }
      }}>
      ${item.date === d && html`<div class="cal-resize top" title="Drag to change the start" onPointerDown=${(e) => begin(e, 'start', item)}></div>`}
      <div class="cal-block-title">${item.repeating && html`<${Icon} name="repeat" size=${10} />`}<strong>${itemTitle(item)}</strong>${short && html`<span class="cal-block-time">${formatTime(item.start, clock24, { short: true })}</span>`}</div>
      ${!short && html`<div class="cal-block-time">${time}</div>`}
      ${!short && item.location && html`<div class="cal-block-place"><${Icon} name="map-pin" size=${10} /> ${item.location}</div>`}
      ${days.length === 1 && to - from >= 90 && item.ev.notes && html`<div class="cal-block-notes">${item.ev.notes}</div>`}
      ${item.last === d && html`<div class="cal-resize bottom" title="Drag to change the end" onPointerDown=${(e) => begin(e, 'end', item)}></div>`}
    </div>`;
  };

  const preview = (date) => {
    const r = drag?.result;
    if (!r || r.date > date || r.endDate < date) return null;
    const from = r.date === date ? minutesOf(r.start) : 0;
    const to = r.endDate === date ? minutesOf(r.end) : 1440;
    if (to <= from && r.date !== date) return null;
    return html`<div class="cal-preview" style=${`${place(from, to)};${drag.item ? colourStyle(drag.item) : ''}`}>
      <strong>${formatTime(r.start, clock24, { short: !clock24 })} – ${formatTime(r.end, clock24, { short: !clock24 })}</strong> ${drag.item ? itemTitle(drag.item) : 'New event'}</div>`;
  };

  return html`<div class=${cls('cal-tg', drag && 'busy', drag && 'drag-' + drag.type)} style=${`--days:${days.length}`}>
    <div class="cal-tg-head">
      <div class="cal-tg-gutter">${weekNumbers && html`<span class="cal-weeknum" title="Week number">W${weekNumber(days[days.length > 1 ? 3 : 0])}</span>`}</div>
      <div class="cal-tg-days">${days.map((d) => html`<button type="button" key=${d} class=${cls('cal-tg-day', d === today && 'today', d === selected && days.length > 1 && 'selected')}
        title=${`Open ${dayName(d)}`} onClick=${() => on.showDay(d)}><span>${dayName(d, { weekday: 'short' })}</span><strong>${Number(d.slice(8))}</strong></button>`)}</div>
    </div>
    <div class="cal-tg-allday" ref=${strip}>
      <div class="cal-tg-gutter cal-muted">all-day</div>
      <div class="cal-tg-strip" style=${`height:${stripLanes * 20 + 12}px`}>
        <${DayRow} days=${days} items=${banners} max=${stripLanes} today=${today} clock24=${clock24} drag=${dayDrag} on=${on} onMore=${on.more} />
      </div>
      ${dayDrag.ghost}
    </div>
    <div class="cal-tg-scroll" ref=${scroll}>
      <div class="cal-tg-body" ref=${body} style=${`height:${24 * HOUR}px`}>
        <div class="cal-tg-gutter cal-hours">
          ${Array.from({ length: 23 }, (_, i) => html`<span key=${i} style=${`top:${(i + 1) * HOUR}px`}>${formatTime(timeOf((i + 1) * 60), clock24, { short: !clock24 })}</span>`)}
          ${days.includes(today) && html`<span class="cal-now-label" style=${`top:${(nowMinutes / 60) * HOUR}px`}>${formatTime(timeOf(nowMinutes), clock24, { short: !clock24 })}</span>`}
        </div>
        ${days.map((d) => html`<div key=${d} class=${cls('cal-tg-col', d === today && 'today', [0, 6].includes(parseISO(d).getDay()) && 'weekend')} data-date=${d} aria-label=${dayName(d)}
          onPointerDown=${(e) => begin(e, 'create')} onClick=${(e) => {
            if (!byFinger() || e.target !== e.currentTarget) return;
            const from = Math.min(Math.floor(pointAt(e.clientX, e.clientY).minute / 30) * 30, 1410);
            on.createTimed(fromMinutes(d, from, Math.min(from + 60, 1440)));
          }} onContextMenu=${(e) => on.timeMenu(e, d, pointAt(e.clientX, e.clientY).minute)}>
          ${columns(segments(items, d)).map((c) => block(c, d))}
          ${preview(d)}
          ${d === today && html`<div class="cal-now" style=${`top:${(nowMinutes / 60) * HOUR}px`} title="Now"></div>`}
        </div>`)}
      </div>
    </div>
  </div>`;
}
