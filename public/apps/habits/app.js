// Habits: a week grid for one-click ticks, streaks, completion, a year heatmap and daily reminders.
import {
  html, render, useState, useEffect, useRef, useLayoutEffect, useCollection, useAutosave, Button, IconButton, Icon, EmptyState, Segmented, SaveState, cls, downloadBlob,
} from '@os/ui';
import { isTouch } from '/core/device.js';
import { Roots, docRef } from '/core/roots.js';
import * as M from './model.js';

const REMIND = 'habit:';
const byOrder = (a, b) => (a.order ?? 1e9) - (b.order ?? 1e9) || a.createdAt - b.createdAt;
const colorOf = (h) => h.color || M.COLORS[0][1];
const fmtDay = (d, opts) => M.toDate(d).toLocaleDateString([], opts);
const tapWord = () => (isTouch() ? 'Tap' : 'Click');

/** A finger's squares are big enough to scroll sideways: start where today (or the latest week) is. */
function useShowToday(ref, key) {
  useLayoutEffect(() => {
    const box = ref.current;
    if (!box || !isTouch()) return;
    const cell = box.querySelector('.habits-cell.today');
    box.scrollLeft = cell ? box.scrollLeft + cell.getBoundingClientRect().left - box.getBoundingClientRect().left - box.clientWidth / 2 : 0;
  }, [key]);
}

/** Keeps one daily server reminder per habit with a reminder time. */
async function syncReminders(ctx, habits, daysOf, today) {
  const want = new Map();
  for (const h of habits) {
    const at = !h.archived && M.nextReminder(h.reminder, !!daysOf(h)[today]);
    if (at) want.set(REMIND + h.id, { at, repeat: 'daily', title: h.name || 'Habit', body: 'Time for your habit. Tick it off when done.', args: { id: h.id, collection: 'habits' } });
  }
  const have = (await ctx.reminders.list()).filter((r) => r.id.startsWith(REMIND));
  for (const r of have) if (!want.has(r.id)) await ctx.reminders.remove(r.id);
  for (const [id, r] of want) {
    const old = have.find((x) => x.id === id);
    if (!old || old.at !== r.at || old.title !== r.title) await ctx.reminders.set(id, r);
  }
}

function Heatmap({ habit, days, year, setYear, today, toggle }) {
  const first = `${year}-01-01`;
  const last = `${year}-12-31`;
  const start = M.weekStart(first);
  const weeks = Math.floor(M.diffDays(start, last) / 7) + 1;
  const total = Object.keys(days).filter((d) => d >= first && d <= last).length;
  const scroll = useRef();
  useShowToday(scroll, `${habit.id} ${year}`);
  return html`<div class="habits-heat">
    <div class="row">
      <${IconButton} icon="chevron-left" title="Previous year" onClick=${() => setYear(year - 1)} />
      <strong>${year}</strong>
      <${IconButton} icon="chevron-right" title="Next year" disabled=${year >= Number(today.slice(0, 4))} onClick=${() => setYear(year + 1)} />
      <span class="muted small">${total} ${total === 1 ? 'day' : 'days'} ticked. ${tapWord()} a square to change it.</span>
    </div>
    <div class="habits-heatscroll" ref=${scroll}><div class="habits-heatgrid" style=${`grid-template-columns:repeat(${weeks},var(--cell,12px))`}>
      ${Array.from({ length: weeks }, (_, w) => {
        // A month is named over the first week that ends in it.
        const sunday = M.addDays(start, w * 7 + 6);
        const label = sunday <= last && (w === 0 || sunday.slice(5, 7) !== M.addDays(sunday, -7).slice(5, 7));
        return html`<span class="habits-month" key=${'m' + w} style=${`grid-column:${w + 1};grid-row:1`}>${label ? fmtDay(sunday, { month: 'short' }) : ''}</span>`;
      })}
      ${Array.from({ length: weeks * 7 }, (_, i) => {
        const day = M.addDays(start, i);
        if (day < first || day > last) return null;
        return html`<button type="button" key=${day} class=${cls('habits-cell', days[day] && 'on', day === today && 'today')} disabled=${day > today}
          style=${`grid-column:${Math.floor(i / 7) + 1};grid-row:${(i % 7) + 2};${days[day] ? `background:${colorOf(habit)}` : ''}`}
          title=${`${fmtDay(day, { day: 'numeric', month: 'short', year: 'numeric' })}${days[day] ? ', done' : ''}`} aria-label=${`Year square ${day}`} aria-pressed=${!!days[day]} onClick=${() => toggle(habit, day)}></button>`;
      })}
    </div></div>
  </div>`;
}

/** Half a year of all active habits at once: the darker the square, the more of them were ticked. */
function Overall({ habits, daysOf, today, openWeek }) {
  const start = M.addDays(M.weekStart(today), -25 * 7);
  const days = Array.from({ length: 26 * 7 }, (_, i) => M.addDays(start, i));
  const countOn = (d) => habits.filter((h) => daysOf(h)[d]).length;
  const all = days.filter((d) => d <= today && countOn(d) === habits.length).length;
  const scroll = useRef();
  useShowToday(scroll, habits.length);
  return html`<section class="habits-overall card" aria-label="All habits">
    <div class="row wrap"><h3 class="grow">All habits, last 26 weeks</h3><span class="muted small">${all} ${all === 1 ? 'day' : 'days'} with everything done. ${tapWord()} a square to see that week.</span></div>
    <div class="habits-heatscroll" ref=${scroll}><div class="habits-heatgrid plain" style="grid-template-columns:repeat(26,var(--cell,12px))">
      ${days.map((d, i) => {
        const n = countOn(d);
        return html`<button type="button" key=${d} class=${cls('habits-cell', d === today && 'today')} disabled=${d > today} aria-label=${`Week of ${d}, ${n} of ${habits.length}`}
          title=${`${fmtDay(d, { day: 'numeric', month: 'short' })}: ${n} of ${habits.length}`} onClick=${() => openWeek(d)}
          style=${`grid-column:${Math.floor(i / 7) + 1};grid-row:${(i % 7) + 1};${n ? `background:color-mix(in srgb, var(--accent) ${Math.round(30 + (70 * n) / habits.length)}%, var(--surface-3))` : ''}`}></button>`;
      })}
    </div></div>
  </section>`;
}

function Detail({ ctx, col, habit, days, today, saver, toggle, actions, index, count }) {
  const [draft, setDraft] = useState(habit);
  const [year, setYear] = useState(Number(today.slice(0, 4)));
  const patch = useRef({});
  const panel = useRef();
  // On a phone the details open below the week: bring them into view.
  useEffect(() => { if (isTouch()) panel.current.scrollIntoView({ block: 'start' }); }, []);
  useEffect(() => { if (!saver.dirty && !Object.keys(patch.current).length) setDraft(habit); }, [habit.updatedAt]);
  const set = (field, value) => {
    setDraft((d) => ({ ...d, [field]: value }));
    patch.current[field] = value;
    const id = habit.id;
    saver.queue({ ...patch.current }, Object.assign(async (v) => {
      try { await col.update(id, v); } catch (e) { if (e.status !== 404) throw e; }
      for (const k in v) if (patch.current[k] === v[k]) delete patch.current[k];
    }, { key: id }));
  };
  const target = draft.target || 7;
  const stat = (label, value) => html`<div class="habits-stat"><strong>${value}</strong><span class="muted small">${label}</span></div>`;
  return html`<section class="habits-detail card" ref=${panel} aria-label="Habit details">
    <div class="habits-detailhead">
      <span class="habits-dot" style=${`background:${colorOf(draft)}`}></span>
      <input class="input habits-name" aria-label="Habit name" value=${draft.name || ''} onInput=${(e) => set('name', e.target.value)} />
      <${IconButton} icon="x" title="Close details" onClick=${() => actions.select(null)} />
    </div>
    <div class="habits-stats">
      ${stat('Current streak', M.units(M.dayStreak(days, today), 'day'))}
      ${stat('Best streak', M.units(M.bestDayStreak(days), 'day'))}
      ${target < 7 && stat('Weeks on target in a row', M.weekStreak(days, target, today))}
      ${stat('Last 30 days', M.completion({ ...habit, target }, days, today) + '%')}
      ${stat('Last 365 days', M.completion({ ...habit, target }, days, today, 365) + '%')}
      ${stat('Total ticks', Object.keys(days).length)}
    </div>
    <${Heatmap} habit=${draft} days=${days} year=${year} setYear=${setYear} today=${today} toggle=${toggle} />
    <div class="habits-settings">
      <label class="habits-field"><span>Weekly target</span>
        <select class="input" aria-label="Weekly target" value=${String(target)} onChange=${(e) => set('target', Number(e.target.value))}>
          ${[1, 2, 3, 4, 5, 6, 7].map((n) => html`<option value=${String(n)} key=${n}>${n === 7 ? 'Every day' : `${n} ${n === 1 ? 'day' : 'days'} a week`}</option>`)}
        </select></label>
      <label class="habits-field"><span>Daily reminder</span>
        <span class="row"><input class="input" type="time" aria-label="Reminder time" value=${draft.reminder || ''} onInput=${(e) => set('reminder', e.target.value)} />
          ${draft.reminder && html`<${IconButton} icon="x" size=${13} title="Turn reminder off" onClick=${() => set('reminder', '')} />`}</span></label>
      <div class="habits-field"><span>Colour</span>
        <div class="row wrap">${M.COLORS.map(([name, c]) => html`<button type="button" key=${c} class=${cls('habits-swatch', colorOf(draft) === c && 'on')} style=${`background:${c}`} aria-label=${name} aria-pressed=${colorOf(draft) === c} onClick=${() => set('color', c)}></button>`)}</div></div>
    </div>
    <div class="row wrap">
      <${Button} small icon="arrow-up" disabled=${index <= 0} onClick=${() => actions.move(habit.id, -1)}>Move up<//>
      <${Button} small icon="arrow-down" disabled=${index < 0 || index >= count - 1} onClick=${() => actions.move(habit.id, 1)}>Move down<//>
      <${Button} small icon="archive" onClick=${() => actions.archive(habit.id, !habit.archived)}>${habit.archived ? 'Restore from archive' : 'Archive'}<//>
      <${Button} small icon="trash-2" variant="danger" onClick=${() => actions.remove(habit.id)}>Delete<//>
      <div class="spacer"></div><${SaveState} status=${saver.status} />
    </div>
    <${Roots} ctx=${ctx} item=${docRef('habits', habit.id)} />
  </section>`;
}

function Habits({ ctx }) {
  const [docs, col] = useCollection(ctx, 'habits');
  const [openId, setOpenId] = useState(ctx.args?.id || null);
  const [showArchived, setShowArchived] = useState(false);
  const [weekOffset, setWeekOffset] = useState(0);
  const [name, setName] = useState('');
  const [today, setToday] = useState(M.iso());
  const [, setTick] = useState(0);
  const [drag, setDrag] = useState(null);
  const saver = useAutosave(ctx, () => {}, 500);
  const pending = useRef(new Map()); // ticks not yet confirmed by the server
  const chain = useRef(Promise.resolve());
  const nameInput = useRef();

  const daysOf = (h) => pending.current.get(h.id) || h.days || {};
  const all = [...(docs || [])].sort(byOrder);
  const habits = all.filter((h) => !!h.archived === showArchived);
  const current = docs?.find((h) => h.id === openId) || null;
  const start = M.addDays(M.weekStart(today), weekOffset * 7);
  const week = Array.from({ length: 7 }, (_, i) => M.addDays(start, i));

  useEffect(() => { const t = setInterval(() => setToday(M.iso()), 15000); return () => clearInterval(t); }, []);
  useEffect(() => ctx.onArgs((a) => { if (a?.id) { setOpenId(a.id); setShowArchived(false); } }), []);
  useEffect(() => {
    if (!docs) return;
    const t = setTimeout(() => syncReminders(ctx, docs, daysOf, today).catch(() => {}), 500);
    return () => clearTimeout(t);
  }, [docs, today]);
  // The window may close before that timer fires: once the last edits are saved, match the reminders again.
  useEffect(() => () => {
    saver.flush().then(() => chain.current).then(async () => syncReminders(ctx, await col.list(), (h) => h.days || {}, M.iso())).catch(() => {});
  }, []);

  const select = (id) => { saver.flush(); setOpenId(id); ctx.remember(id ? { id } : {}); };
  // Each tick is applied at once and written in order, so quick clicks never undo each other.
  const toggle = (h, day) => {
    const days = { ...daysOf(h) };
    if (days[day]) delete days[day]; else days[day] = true;
    pending.current.set(h.id, days);
    setTick((n) => n + 1);
    chain.current = chain.current.then(async () => {
      try { await col.update(h.id, { days }); } catch (e) { ctx.toast('Could not save: ' + e.message); }
      if (pending.current.get(h.id) === days) pending.current.delete(h.id);
      setTick((n) => n + 1);
    });
  };
  const add = async (e) => {
    e?.preventDefault();
    const text = name.trim();
    if (!text) return nameInput.current?.focus();
    setName('');
    setShowArchived(false);
    await col.create({ name: text, color: M.COLORS[all.length % M.COLORS.length][1], days: {}, target: 7, archived: false, reminder: '', order: all.length ? Math.max(...all.map((h) => h.order ?? 0)) + 1 : 0 });
  };
  /** Moves a habit to `index` among the habits now shown. */
  const place = async (id, index) => {
    const list = habits.filter((h) => h.id !== id);
    list.splice(index, 0, habits.find((h) => h.id === id));
    await Promise.all(list.map((h, i) => (h.order !== i ? col.update(h.id, { order: i }) : null)));
  };
  const move = (id, by) => place(id, habits.findIndex((h) => h.id === id) + by);
  const archive = async (id, archived) => {
    await saver.flush();
    const h = await col.update(id, { archived });
    if (openId === id) select(null);
    ctx.toast(`${archived ? 'Archived' : 'Restored'} “${h.name}”`, { action: 'Undo', onAction: () => col.update(id, { archived: !archived }) });
  };
  const remove = async (id) => {
    await saver.flush();
    await chain.current;
    const doc = await col.remove(id);
    if (openId === id) select(null);
    ctx.toast(`Deleted “${doc.name}” and its history`, { action: 'Undo', onAction: () => col.create(doc) });
  };
  const rowMenu = (e, h, i) => ctx.contextMenu(e, [
    { label: 'Details', icon: 'activity', onClick: () => select(h.id) },
    { label: 'Move up', icon: 'arrow-up', disabled: i === 0, onClick: () => move(h.id, -1) },
    { label: 'Move down', icon: 'arrow-down', disabled: i === habits.length - 1, onClick: () => move(h.id, 1) },
    { label: h.archived ? 'Restore' : 'Archive', icon: 'archive', onClick: () => archive(h.id, !h.archived) },
    'separator',
    { label: 'Delete', icon: 'trash-2', danger: true, onClick: () => remove(h.id) },
  ]);

  const exportCSV = () => {
    if (!all.length) return ctx.toast('There are no habits to export yet.');
    const cell = (v) => (/[",\n]|^[=+\-@]/.test(v) ? `"${(/^[=+\-@]/.test(v) ? "'" : '') + v.replace(/"/g, '""')}"` : v);
    const lines = all.flatMap((h) => Object.keys(daysOf(h)).map((d) => [d, h.name || 'Unnamed'])).sort((a, b) => a[0].localeCompare(b[0]) || a[1].localeCompare(b[1]));
    downloadBlob('habits.csv', ['date,habit', ...lines.map(([d, n]) => `${d},${cell(n)}`)].join('\r\n') + '\r\n', 'text/csv');
  };
  const openWeek = (d) => setWeekOffset(Math.round(M.diffDays(M.weekStart(today), M.weekStart(d)) / 7));
  const doneToday = habits.filter((h) => daysOf(h)[today]).length;
  const range = `${fmtDay(week[0], { day: 'numeric', month: 'short' })} to ${fmtDay(week[6], { day: 'numeric', month: 'short', year: 'numeric' })}`;

  return html`<div class="app habits">
    <div class="toolbar">
      <form class="row habits-add" onSubmit=${add}>
        <input ref=${nameInput} class="input" aria-label="New habit" placeholder="New habit, e.g. Read 20 pages" maxlength="80" value=${name} onInput=${(e) => setName(e.target.value)} />
        <${Button} icon="plus" variant="primary" onClick=${add}>Add<//>
      </form>
      <div class="spacer"></div>
      <${Button} icon="download" variant="ghost" onClick=${exportCSV}>Export CSV<//>
      <${Segmented} options=${[{ value: false, label: 'Active' }, { value: true, label: `Archived (${all.filter((h) => h.archived).length})` }]} value=${showArchived} onChange=${(v) => { setShowArchived(v); select(null); }} />
    </div>
    <div class="app-main habits-main">
      <div class="habits-weekbar">
        <${IconButton} icon="chevron-left" title="Previous week" onClick=${() => setWeekOffset(weekOffset - 1)} />
        <${IconButton} icon="chevron-right" title="Next week" disabled=${weekOffset >= 0} onClick=${() => setWeekOffset(weekOffset + 1)} />
        <strong>${weekOffset === 0 ? 'This week' : weekOffset === -1 ? 'Last week' : 'Week of'}</strong><span class="muted">${range}</span>
        ${weekOffset !== 0 && html`<${Button} small onClick=${() => setWeekOffset(0)}>Back to this week<//>`}
        <div class="spacer"></div>
        ${habits.length > 0 && !showArchived && html`<span class="chip">${doneToday} of ${habits.length} done today</span>`}
      </div>
      ${habits.length > 0 && html`<div class="habits-grid" role="table" aria-label="Week of habits">
        <div class="habits-row habits-header" role="row">
          <span class="habits-namecell muted small">Habit</span>
          <span class="habits-days">${week.map((d) => html`<span key=${d} class=${cls('habits-dayhead', d === today && 'today')}>${fmtDay(d, { weekday: 'short' })}<b>${Number(d.slice(8))}</b></span>`)}</span>
          <span class="habits-num muted small">Streak</span><span class="habits-num muted small">Best</span>
          <span class="habits-num muted small">Week</span><span class="habits-num muted small" title="Share of the target met in the last 30 days">30 days</span>
        </div>
        ${habits.map((h, i) => {
          const days = daysOf(h);
          const s = M.streakOf(h, days, today);
          const n = M.weekCount(days, start);
          const target = h.target || 7;
          return html`<div key=${h.id} role="row" class=${cls('habits-row', h.id === openId && 'active', drag === h.id && 'dragging')} data-habit=${h.id} draggable="true"
            onDragStart=${(e) => { setDrag(h.id); e.dataTransfer.setData('text/x-habit', h.id); e.dataTransfer.effectAllowed = 'move'; }}
            onDragEnd=${() => setDrag(null)} onDragOver=${(e) => drag && e.preventDefault()}
            onDrop=${(e) => { e.preventDefault(); if (drag && drag !== h.id) place(drag, i); setDrag(null); }} onContextMenu=${(e) => rowMenu(e, h, i)}>
            <button type="button" class="habits-namecell" onClick=${() => select(h.id === openId ? null : h.id)} title="Show details (drag to reorder)"
              onKeyDown=${(e) => { if (e.key === 'Delete') { e.preventDefault(); remove(h.id); } }}>
              <span class="habits-dot" style=${`background:${colorOf(h)}`}></span>
              <span class="col habits-namecol"><span class="ellipsis habits-title">${h.name || 'Unnamed'}</span>
                <span class="muted small">${target === 7 ? 'Every day' : `${target}× a week`}${h.reminder ? ` · ${h.reminder}` : ''}</span></span>
            </button>
            <span class="habits-days">${week.map((d) => html`<button type="button" key=${d} class=${cls('habits-tick', days[d] && 'on', d === today && 'today')} disabled=${d > today}
              style=${days[d] ? `background:${colorOf(h)};border-color:${colorOf(h)}` : ''} aria-pressed=${!!days[d]}
              aria-label=${`${h.name} on ${d}`} onClick=${() => toggle(h, d)}>${days[d] && html`<${Icon} name="check" size=${16} />`}</button>`)}</span>
            <span class="habits-num" data-stat="streak" title=${`${M.units(s.now, s.unit)} in a row`}>${s.now > 0 && html`<${Icon} name="flame" size=${13} />`} ${s.now}<small> ${s.unit === 'day' ? 'd' : 'wk'}</small></span>
            <span class="habits-num" data-stat="best">${s.best}<small> ${s.unit === 'day' ? 'd' : 'wk'}</small></span>
            <span class=${cls('habits-num', n >= target && 'met')} data-stat="week">${n}/${target}</span>
            <span class="habits-num" data-stat="rate">${M.completion(h, days, today)}%</span>
          </div>`;
        })}
      </div>`}
      ${docs && !habits.length && (showArchived
        ? html`<${EmptyState} icon="archive" title="Nothing archived" hint="Archived habits keep their history and wait here." />`
        : html`<${EmptyState} icon="sprout" title="No habits yet" hint="Name something you want to do regularly and press Add." />`)}
      ${!current && !showArchived && habits.length > 0 && html`<${Overall} habits=${habits} daysOf=${daysOf} today=${today} openWeek=${openWeek} />`}
      ${current && html`<${Detail} key=${current.id} ctx=${ctx} col=${col} habit=${current} days=${daysOf(current)} today=${today} saver=${saver} toggle=${toggle}
        index=${habits.findIndex((h) => h.id === current.id)} count=${habits.length} actions=${{ select, move, archive, remove }} />`}
    </div>
  </div>`;
}

export default function mount(el, ctx) {
  if (!document.getElementById('css-habits')) document.head.append(Object.assign(document.createElement('link'), { id: 'css-habits', rel: 'stylesheet', href: '/apps/habits/style.css' }));
  render(html`<${Habits} ctx=${ctx} />`, el);
  return () => render(null, el);
}
