// The agenda (a list of the coming weeks) and the search results.
import { html, Button, EmptyState, Icon, cls } from '@os/ui';
import { addDays, diffDays, formatTime, isDate } from './dates.js';
import { onDay, repeatLabel } from './model.js';
import { TaskCheck, colourStyle, dayName, itemTitle, timeText } from './rows.js';

const relative = (d, today) => ({ 0: 'Today', 1: 'Tomorrow', [-1]: 'Yesterday' })[diffDays(d, today)] || '';

function timeFor(item, day, clock24) {
  if (item.kind === 'task') return item.time ? formatTime(item.time, clock24) : 'Due';
  if (item.kind === 'birthday') return 'Birthday';
  if (item.allDay) return item.date === item.last ? 'All day' : `Day ${diffDays(day, item.date) + 1} of ${diffDays(item.last, item.date) + 1}`;
  if (item.date === item.last) return `${formatTime(item.start, clock24)} – ${formatTime(item.end, clock24)}`;
  if (day === item.date) return `from ${formatTime(item.start, clock24)}`;
  return day === item.last ? `until ${formatTime(item.end, clock24)}` : 'All day';
}

function Row({ item, time, clock24, on, note }) {
  const event = item.kind === 'event';
  const detail = [event && item.location, event && repeatLabel(item.ev), item.kind === 'birthday' && item.age ? `turns ${item.age}` : '', note].filter(Boolean).join(' · ');
  return html`<div class=${cls('cal-row', item.kind, item.done && 'done', item.past && 'past')} style=${colourStyle(item)} data-key=${item.key} tabindex="0" role="button"
    aria-label=${`${itemTitle(item)}, ${dayName(item.date)}, ${timeText(item, clock24)}`}
    onClick=${() => on.open(item)} onContextMenu=${(e) => on.menu(e, item)}
    onKeyDown=${(e) => {
      if (e.target !== e.currentTarget) return;
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); on.open(item); }
      if ((e.key === 'Delete' || e.key === 'Backspace') && event) { e.preventDefault(); on.remove(item); }
    }}>
    <span class="cal-row-time">${time}</span>
    ${item.kind === 'task' ? html`<${TaskCheck} item=${item} onToggle=${on.toggle} />`
      : item.kind === 'birthday' ? html`<${Icon} name="flower-2" size=${14} />` : html`<span class="cal-dot"></span>`}
    <span class="cal-row-main"><strong>${itemTitle(item)}</strong>${detail && html`<span class="muted small">${detail}</span>`}</span>
  </div>`;
}

export function Agenda({ from, weeks, items, today, clock24, overdue, on, onMore }) {
  const days = [];
  for (let d = from, i = 0; i < weeks * 7; i++, d = addDays(d, 1)) {
    const list = onDay(items, d);
    if (list.length) days.push([d, list]);
  }
  const until = dayName(addDays(from, weeks * 7 - 1), { day: 'numeric', month: 'long', year: 'numeric' });
  return html`<div class="cal-agenda">
    ${overdue.length > 0 && html`<section class="cal-agenda-day overdue">
      <h3><span>Overdue</span><small>${overdue.length} ${overdue.length === 1 ? 'task' : 'tasks'}</small></h3>
      <div>${overdue.map((item) => html`<${Row} key=${item.key} item=${item} time=${dayName(item.date, { day: 'numeric', month: 'short' })} clock24=${clock24} on=${on} />`)}</div>
    </section>`}
    ${days.map(([d, list]) => html`<section class=${cls('cal-agenda-day', d === today && 'today')} key=${d} data-day=${d}>
      <h3><button type="button" class="cal-link" title="Open day" onClick=${() => on.showDay(d)}>${dayName(d, { weekday: 'short', day: 'numeric', month: 'short' })}</button>
        <small>${relative(d, today)}</small></h3>
      <div>${list.map((item) => html`<${Row} key=${item.key} item=${item} time=${timeFor(item, d, clock24)} clock24=${clock24} on=${on} />`)}</div>
    </section>`)}
    ${!days.length && !overdue.length && html`<${EmptyState} icon="calendar" title="Nothing scheduled" hint=${`No events, due tasks or birthdays until ${until}. Press N or use quick add.`} />`}
    <div class="cal-agenda-more"><${Button} small icon="chevron-down" onClick=${onMore}>Show 8 more weeks<//>
      <span class="muted small">Showing until ${until}</span></div>
  </div>`;
}

export function Results({ results, query, today, clock24, on }) {
  if (!results.length) {
    return html`<div class="cal-agenda"><${EmptyState} icon="search" title=${`No events match “${query.trim()}”`} hint="Search looks at titles, places and notes." /></div>`;
  }
  return html`<div class="cal-agenda cal-results" aria-label="Search results">
    <p class="muted small">${results.length} ${results.length === 1 ? 'event' : 'events'} found</p>
    ${results.map((item) => html`<${Row} key=${item.key} item=${item} clock24=${clock24} on=${{ ...on, open: on.openResult }}
      time=${isDate(item.date) && dayName(item.date, item.date.slice(0, 4) === today.slice(0, 4) ? { weekday: 'short', day: 'numeric', month: 'short' } : { day: 'numeric', month: 'short', year: 'numeric' })}
      note=${[timeText(item, clock24), item.past ? 'past' : ''].filter(Boolean).join(' · ')} />`)}
  </div>`;
}
