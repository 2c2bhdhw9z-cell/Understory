// The sidebar: a mini month to jump around with, switches for what is shown, and what is next.
import { html, useState, useEffect, useMemo, IconButton, Icon, cls } from '@os/ui';
import { addDays, addMonths, at, formatTime, parseISO, startOfWeek, toISO } from './dates.js';
import { itemsIn, occurrencesIn } from './model.js';
import { colourStyle, dayName, itemTitle, weekDates } from './rows.js';

export function MiniMonth({ data, cursor, from, to, today, weekStart, onPick }) {
  const [month, setMonth] = useState(cursor.slice(0, 7));
  useEffect(() => setMonth(cursor.slice(0, 7)), [cursor]);
  const first = `${month}-01`;
  const days = weekDates(startOfWeek(first, weekStart), 42);
  const busy = useMemo(() => {
    const set = new Set();
    for (const it of itemsIn(data, days[0], days[41])) {
      for (let d = it.date < days[0] ? days[0] : it.date, i = 0; d <= it.last && i < 42; d = addDays(d, 1), i++) set.add(d);
    }
    return set;
  }, [data.events, data.tasks, data.contacts, month, weekStart]);
  const shift = (n) => setMonth(addMonths(first, n).slice(0, 7));
  return html`<div class="cal-mini" role="group" aria-label="Mini month">
    <div class="cal-mini-head">
      <strong class="grow">${dayName(first, { month: 'long', year: 'numeric' })}</strong>
      <${IconButton} icon="chevron-left" size=${14} title="Previous month in the mini calendar" onClick=${() => shift(-1)} />
      <${IconButton} icon="chevron-right" size=${14} title="Next month in the mini calendar" onClick=${() => shift(1)} />
    </div>
    <div class="cal-mini-grid">
      ${days.slice(0, 7).map((d) => html`<span key=${'h' + d} class="cal-mini-name">${dayName(d, { weekday: 'narrow' })}</span>`)}
      ${days.map((d) => html`<button type="button" key=${d} data-mini=${d}
        class=${cls(d.slice(0, 7) !== month && 'other', d === today && 'today', d >= from && d <= to && 'in-range', d === cursor && 'cursor', busy.has(d) && 'busy')}
        aria-label=${`Go to ${dayName(d, { day: 'numeric', month: 'long', year: 'numeric' })}`} aria-current=${d === today ? 'date' : undefined}
        onClick=${() => onPick(d)}>${parseISO(d).getDate()}</button>`)}
    </div>
  </div>`;
}

/** The next few events that have not ended yet. */
export function NextUp({ events, now, clock24, onOpen }) {
  const today = toISO(now);
  const list = useMemo(() => {
    const ends = (o) => (o.allDay ? at(addDays(o.endDate, 1)) : at(o.endDate, o.end));
    const starts = (o) => at(o.date, o.allDay ? '00:00' : o.start);
    return events.flatMap((ev) => occurrencesIn(ev, today, addDays(today, 45)))
      .filter((o) => ends(o) > now).sort((a, b) => starts(a) - starts(b)).slice(0, 5);
  }, [events, Math.floor(now / 60_000)]);
  const when = (o) => {
    const day = o.date <= today ? 'Today' : o.date === addDays(today, 1) ? 'Tomorrow' : dayName(o.date, { weekday: 'short', day: 'numeric', month: 'short' });
    return o.allDay ? day : `${day}, ${formatTime(o.start, clock24, { short: !clock24 })}`;
  };
  return html`<div class="cal-next" role="group" aria-label="Next up">
    <div class="side-title">Next up</div>
    ${!list.length && html`<p class="muted small">No events in the next weeks.</p>`}
    ${list.map((o) => html`<button type="button" key=${o.key} class="cal-next-item" style=${colourStyle(o)} onClick=${() => onOpen(o)}>
      <span class="cal-dot"></span><span class="grow"><span class="ellipsis">${itemTitle(o)}</span><small class="muted">${when(o)}</small></span>
      ${o.repeating && html`<${Icon} name="repeat" size=${11} />`}</button>`)}
  </div>`;
}
