// Where things go: side-by-side columns for overlapping times, lanes for all-day bars. Pure.
import { diffDays } from './dates.js';

/**
 * items: [{ from, to }] in minutes of one day. Returns [{ item, col, cols, span }]:
 * column `col` of `cols` in its cluster of overlaps, `span` columns wide.
 */
export function columns(items, minLength = 30) {
  const list = items.map((item) => ({ item, s: item.from, e: Math.max(item.to, item.from + minLength) }))
    .sort((a, b) => a.s - b.s || b.e - a.e);
  const out = [];
  let cluster = [];
  let ends = [];
  let clusterEnd = -1;
  const flush = () => {
    const cols = ends.length;
    for (const c of cluster) {
      let span = 1; // stretch into free columns on the right
      while (c.col + span < cols && !cluster.some((o) => o.col === c.col + span && o.s < c.e && o.e > c.s)) span++;
      out.push({ item: c.item, col: c.col, cols, span });
    }
    cluster = [];
    ends = [];
    clusterEnd = -1;
  };
  for (const x of list) {
    if (cluster.length && x.s >= clusterEnd) flush();
    let col = ends.findIndex((end) => end <= x.s);
    if (col < 0) col = ends.length;
    ends[col] = x.e;
    cluster.push({ ...x, col });
    clusterEnd = Math.max(clusterEnd, x.e);
  }
  flush();
  return out;
}

/** Order inside a week row: longer bars first, then all-day things, then by start time. */
const laneOrder = (a, b) => a.from - b.from || (b.to - b.from) - (a.to - a.from)
  || Number(!a.item.allDay) - Number(!b.item.allDay)
  || (a.item.start || a.item.time || '').localeCompare(b.item.start || b.item.time || '')
  || (a.item.kind === 'task' ? 1 : 0) - (b.item.kind === 'task' ? 1 : 0)
  || a.item.title.localeCompare(b.item.title);

/**
 * items with { date, endDate } placed on a row of consecutive days.
 * Returns [{ item, from, to, lane, before, after }] (from/to are column indexes).
 */
export function lanes(items, days) {
  const first = days[0];
  const last = days[days.length - 1];
  const end = (i) => i.last || i.endDate;
  const list = items.filter((i) => i.date <= last && end(i) >= first).map((item) => ({
    item,
    from: Math.max(0, diffDays(item.date, first)),
    to: Math.min(days.length - 1, diffDays(end(item), first)),
    before: item.date < first,
    after: end(item) > last,
  })).sort(laneOrder);
  const taken = [];
  for (const x of list) {
    let lane = 0;
    const busy = () => { for (let c = x.from; c <= x.to; c++) if (taken[lane]?.[c]) return true; return false; };
    while (busy()) lane++;
    taken[lane] ||= [];
    for (let c = x.from; c <= x.to; c++) taken[lane][c] = true;
    x.lane = lane;
  }
  return list;
}

/**
 * Which placed bars fit in `max` lanes. When a day has more, its last lane holds "+N more".
 * Returns { shown, more: [count per day column] }.
 */
export function fit(placed, max, dayCount) {
  const deepest = Array.from({ length: dayCount }, () => 0);
  for (const x of placed) for (let c = x.from; c <= x.to; c++) deepest[c] = Math.max(deepest[c], x.lane + 1);
  const shown = [];
  const more = Array.from({ length: dayCount }, () => 0);
  for (const x of placed) {
    let ok = x.lane < max - 1;
    if (!ok && x.lane === max - 1) {
      ok = true;
      for (let c = x.from; c <= x.to; c++) if (deepest[c] > max) ok = false;
    }
    if (ok) shown.push(x);
    else for (let c = x.from; c <= x.to; c++) more[c]++;
  }
  return { shown, more };
}
