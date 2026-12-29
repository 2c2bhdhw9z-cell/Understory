// The month grid: weeks of day cells, with as many bars per day as the window has room for.
import { html, useRef } from '@os/ui';
import { isPhone } from '/core/device.js';
import { addDays, addMonths, startOfMonth, startOfWeek } from './dates.js';
import { DayRow, dayName, useDayDrag, useSize, weekDates } from './rows.js';

/** The weeks a month covers, as arrays of seven dates. */
export function monthWeeks(date, weekStart) {
  const first = startOfMonth(date);
  const last = addDays(addMonths(first, 1), -1);
  const weeks = [];
  for (let day = startOfWeek(first, weekStart); day <= last; day = addDays(day, 7)) weeks.push(weekDates(day));
  return weeks;
}

export function MonthView({ cursor, weekStart, items, today, selected, clock24, weekNumbers, on }) {
  const ref = useRef();
  const size = useSize(ref);
  const weeks = monthWeeks(cursor, weekStart);
  const max = Math.max(1, Math.floor((size.height / weeks.length - 27) / 20));
  // A phone's day cells are too small to edit in: a tap opens that day.
  const drag = useDayDrag(ref, isPhone() ? { ...on, tapDay: on.showDay } : on);
  const narrow = size.width < 620;
  return html`<div class="cal-month">
    <div class="cal-weekdays">${weeks[0].map((d) => html`<div key=${d}>${dayName(d, { weekday: narrow ? 'narrow' : 'short' })}</div>`)}</div>
    <div class="cal-weeks" ref=${ref}>
      ${weeks.map((days) => html`<${DayRow} key=${days[0]} days=${days} items=${items} max=${max} today=${today} selected=${selected} month=${cursor.slice(0, 7)}
        numbers weeks=${weekNumbers} clock24=${clock24} drag=${drag} on=${on} onMore=${on.more} />`)}
      ${drag.ghost}
    </div>
  </div>`;
}
