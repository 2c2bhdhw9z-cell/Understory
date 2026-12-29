/** Rings: your activity as the cross-section of a tree, with a timeline, statistics and "on this day". */
import { html, render, useState, useEffect, useMemo, useRef, Button, IconButton, Icon, Segmented, SearchBox, EmptyState, usePref, fmt, cls } from '@os/ui';
import { loadData, itemsOn, streaks, onThisDay, addDays, longDay, parseDay, colorOf } from './model.js';
import { drawTrunk, annulus, ringAt, poster } from './draw.js';
import { isTouch } from '/core/device.js';

const RANGES = { week: 7, month: 30, quarter: 91 };
const appIcon = (app) => `/apps/${app}/icon.svg`;
const count = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const shortDay = (key) => parseDay(key).toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' });

function Item({ item, data, onOpen, onMenu, time = true }) {
  const state = item.exists ? item.action : item.inTrash ? 'in the Trash' : `${item.action}, since deleted`;
  return html`<button type="button" class=${cls('rings-item', !item.exists && 'gone')} title=${item.exists ? `Open ${item.title}` : item.inTrash ? `${item.title} is in the Trash` : `${item.title} no longer exists`}
    onClick=${() => onOpen(item)} onContextMenu=${(e) => onMenu?.(e, item)}>
    <span class="rings-dot" style=${`background:${colorOf(item.app)}`}></span>
    <img src=${appIcon(item.app)} alt="" />
    <span class="grow"><span class="rings-title ellipsis">${item.title}</span>
      <span class="muted small ellipsis">${data.appNames[item.app] || item.app} · ${state}</span></span>
    ${time && item.timed && html`<span class="muted small">${fmt.time(item.at)}</span>`}
  </button>`;
}

function Trunk({ days, seed, theme, only, selected, onSelect, onMenu }) {
  const [grown, setGrown] = useState(null); // rings shown while the growth is replayed
  const { markup, bounds, shape } = useMemo(() => drawTrunk({ days, seed, theme, only, upto: grown ?? days.length }), [days, seed, theme, only, grown]);
  const [hover, setHover] = useState(null);
  useEffect(() => {
    if (grown === null) return undefined;
    // About four seconds for any range; the finished tree takes over at the end.
    const t = setTimeout(() => setGrown(grown >= days.length ? null : grown + 1), grown >= days.length ? 500 : Math.max(40, 4000 / days.length));
    return () => clearTimeout(t);
  }, [grown, days.length]);
  const stage = useRef();
  const locate = (e) => {
    if (grown !== null) return -1;
    const svg = e.currentTarget;
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.getScreenCTM().inverse());
    return ringAt(shape, bounds, p.x, p.y);
  };
  const move = (e) => {
    if (e.pointerType === 'touch') return; // a tap opens the day; a swipe scrolls
    const i = locate(e);
    if (i < 0) return setHover(null);
    const box = stage.current.getBoundingClientRect();
    const x = e.clientX - box.left;
    const y = e.clientY - box.top;
    setHover({ i, x: Math.max(4, Math.min(x > box.width / 2 ? x - 244 : x + 16, box.width - 232)), y: Math.max(4, Math.min(y + 16, box.height - 190)) });
  };
  const key = (e) => {
    const step = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key];
    if (!step && e.key !== 'Enter') return;
    e.preventDefault();
    const now = days.findIndex((d) => d.day === selected);
    const next = now < 0 ? days.length - 1 : Math.max(0, Math.min(days.length - 1, now + (step || 0)));
    onSelect(days[next].day);
  };
  const outline = (i, strong) => i >= 0 && html`<path d=${annulus(shape, bounds[i], bounds[i + 1])} fill-rule="evenodd" class=${strong ? 'rings-sel' : 'rings-hover'} />`;
  const h = hover && days[hover.i];
  return html`<div class="rings-stage" ref=${stage}>
    <svg viewBox="0 0 600 600" class="rings-svg" tabindex="0" role="img" aria-label=${`Tree rings for the last ${days.length} days. Arrow keys choose a day.`}
      onPointerMove=${move} onPointerLeave=${() => setHover(null)} onKeyDown=${key}
      onClick=${(e) => { const i = locate(e); if (i >= 0) { setHover(null); onSelect(days[i].day); } }}
      onContextMenu=${(e) => { const i = locate(e); setHover(null); onMenu(e, i >= 0 ? days[i].day : null, () => setGrown(1)); }}>
      <g dangerouslySetInnerHTML=${{ __html: markup }}></g>
      ${outline(days.findIndex((d) => d.day === selected), true)}
      ${hover && outline(hover.i, false)}
    </svg>
    ${h && html`<div class="rings-tip" style=${`left:${hover.x}px;top:${hover.y}px`}>
      <strong>${shortDay(h.day)}</strong>
      <div class="muted small">${h.items.length ? count(h.items.length, 'item') : 'A quiet day: nothing recorded'}</div>
      ${h.items.slice(0, 5).map((it) => html`<div class="rings-tip-row" key=${it.ref}><span class="rings-dot" style=${`background:${colorOf(it.app)}`}></span><span class="ellipsis">${it.title}</span></div>`)}
      ${h.items.length > 5 && html`<div class="muted small">and ${h.items.length - 5} more</div>`}
      <div class="muted small">Click to open the day</div>
    </div>`}
    <div class="rings-foot">
      <${Button} small icon=${grown === null ? 'play' : 'square'} title="Watch the tree grow, one day at a time" onClick=${() => { setHover(null); setGrown(grown === null ? 1 : null); }}>${grown === null ? 'Replay growth' : 'Stop'}<//>
      <div class="rings-caption muted small" aria-live="off">${grown === null
        ? `Centre: ${shortDay(days[0].day)} · bark: today · a wider ring is a busier day${isTouch() ? ' · tap a ring' : ''}`
        : `${shortDay(days[Math.min(grown, days.length) - 1].day)} · ${count(days[Math.min(grown, days.length) - 1].items.length, 'item')}`}</div>
    </div>
  </div>`;
}

function DayPanel({ data, day, today, onDay, onClose, onOpen, onMenu }) {
  const items = itemsOn(data, day);
  return html`<div class="rings-day">
    <div class="row">
      <${IconButton} icon="chevron-left" title="Previous day" onClick=${() => onDay(addDays(day, -1))} />
      <h3 class="grow">${day === today ? 'Today' : shortDay(day)}</h3>
      <${IconButton} icon="chevron-right" title="Next day" disabled=${day >= today} onClick=${() => onDay(addDays(day, 1))} />
      <${IconButton} icon="x" title="Close day" onClick=${onClose} />
    </div>
    <div class="muted small">${longDay(day)} · ${count(items.length, 'item')}</div>
    <div class="rings-list">${items.map((it) => html`<${Item} key=${it.ref} item=${it} data=${data} onOpen=${onOpen} onMenu=${onMenu} />`)}</div>
    ${!items.length && html`<p class="muted">Nothing was recorded on this day.</p>`}
  </div>`;
}

function Bars({ days, onDay }) {
  const weekly = days.length > 31;
  const bars = [];
  if (weekly) {
    for (let end = days.length; end > 0; end -= 7) {
      const week = days.slice(Math.max(0, end - 7), end);
      bars.unshift({ day: week.at(-1).day, value: week.reduce((s, d) => s + d.items.length, 0), label: `Week to ${shortDay(week.at(-1).day)}` });
    }
  } else for (const d of days) bars.push({ day: d.day, value: d.items.length, label: shortDay(d.day) });
  const max = Math.max(1, ...bars.map((b) => b.value));
  return html`<div><div class="side-title">${weekly ? 'Per week' : 'Per day'} · highest ${max === 1 && !bars.some((b) => b.value) ? 0 : max}</div>
    <div class="rings-bars">${bars.map((b) => html`<button type="button" key=${b.day} title=${`${b.label}: ${count(b.value, 'item')}`} aria-label=${`${b.label}: ${count(b.value, 'item')}`} onClick=${() => onDay(b.day)}>
      <span style=${`height:${b.value ? Math.max(8, (b.value / max) * 100) : 2}%`}></span></button>`)}</div></div>`;
}

/** Which weekdays and hours things usually happen, over everything on record. */
function Rhythm({ data }) {
  const week = Array(7).fill(0); // Monday first
  const hours = Array(24).fill(0);
  for (const [day, items] of data.days) {
    week[(parseDay(day).getDay() + 6) % 7] += items.length;
    for (const it of items) if (it.timed) hours[new Date(it.at).getHours()]++;
  }
  const names = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
  const topDay = week.indexOf(Math.max(...week));
  const topHour = hours.indexOf(Math.max(...hours));
  const hourName = (h) => fmt.time(new Date(2000, 0, 1, h).getTime());
  // The counts behind the bars show on hover; a finger taps a bar to read them.
  const [picked, setPicked] = useState('');
  const tell = (text) => (isTouch() ? () => setPicked(text) : undefined);
  return html`<div class="rings-rhythm"><div class="side-title">Your rhythm</div>
    <div class="muted small">Busiest on ${names[topDay]}s${hours[topHour] ? `, around ${hourName(topHour)}` : ''}.</div>
    <div class="rings-week">${week.map((v, i) => html`<div key=${i} title=${`${names[i]}s: ${count(v, 'item')}`} onClick=${tell(`${names[i]}s: ${count(v, 'item')}`)}>
      <span class="bar"><span style=${`height:${v ? Math.max(8, (v / week[topDay]) * 100) : 2}%`}></span></span><span class="muted">${names[i].slice(0, 2)}</span></div>`)}</div>
    <div class="rings-hours" aria-label="Activity by hour of the day">${hours.map((v, h) => html`<span key=${h} title=${`${hourName(h)}: ${count(v, 'item')}`}
      style=${v ? `background:color-mix(in srgb, var(--accent-line) ${Math.round(25 + (75 * v) / hours[topHour])}%, var(--surface-3))` : ''} onClick=${tell(`${hourName(h)}: ${count(v, 'item')}`)}></span>`)}</div>
    <div class="rings-hours-scale muted"><span>${hourName(0)}</span><span>${hourName(12)}</span><span>${hourName(23)}</span></div>
    ${picked && html`<div class="small" role="status">${picked}</div>`}
  </div>`;
}

function Stats({ data, days, today, legend, only, setOnly, onDay, onOpen, onMenu }) {
  const s = streaks(data, today);
  const total = days.reduce((a, d) => a + d.items.length, 0);
  const active = days.filter((d) => d.items.length).length;
  const sevenFrom = (back) => Array.from({ length: 7 }, (_, i) => itemsOn(data, addDays(today, -back - i)).length).reduce((a, b) => a + b, 0);
  const week = sevenFrom(0);
  const before = sevenFrom(7);
  const change = week === before ? 'the same as' : `${Math.abs(week - before)} ${week > before ? 'more' : 'fewer'} than`;
  const best = days.reduce((a, d) => (d.items.length > (a?.items.length || 0) ? d : a), null);
  const memories = onThisDay(data, today);
  const tile = (value, label) => html`<div class="rings-tile"><strong>${value}</strong><span class="muted small">${label}</span></div>`;
  return html`<div class="rings-stats">
    <div class="rings-tiles">
      ${tile(itemsOn(data, today).length, 'today')}
      ${tile(week, 'last 7 days')}
      ${tile(s.current, `day streak`)}
      ${tile(s.longest, 'longest streak')}
      ${tile((total / Math.max(1, active)).toFixed(1), 'per active day')}
      ${tile(`${active}/${days.length}`, 'active days')}
    </div>
    <div class="muted small">This week: ${count(week, 'item')}, ${change} the 7 days before (${before}).</div>
    ${best && html`<button type="button" class="rings-best" onClick=${() => onDay(best.day)}><${Icon} name="flame" size=${14} /> Busiest: ${shortDay(best.day)}, ${count(best.items.length, 'item')}</button>`}
    <${Bars} days=${days} onDay=${onDay} />
    <div><div class="side-title">Apps in this range</div>
      <div class="rings-legend">${legend.map(([app, name, n]) => html`<button type="button" key=${app} class=${cls('rings-key', only === app && 'active')} aria-pressed=${only === app}
        title=${only === app ? 'Show every app' : `Highlight ${name} on the trunk`} onClick=${() => setOnly(only === app ? null : app)}>
        <span class="rings-dot" style=${`background:${colorOf(app)}`}></span>${name} <span class="muted">${n}</span></button>`)}
        ${!legend.length && html`<span class="muted small">Nothing in this range yet.</span>`}</div></div>
    <${Rhythm} data=${data} />
    <div><div class="side-title">On this day</div>
      ${memories.map((m) => html`<div class="rings-memory" key=${m.label}>
        <button type="button" class="rings-best" onClick=${() => onDay(m.day)}>${m.label} · ${shortDay(m.day)}</button>
        ${m.items.slice(0, 4).map((it) => html`<${Item} key=${it.ref} item=${it} data=${data} onOpen=${onOpen} onMenu=${onMenu} time=${false} />`)}
      </div>`)}
      ${!memories.length && html`<p class="muted small">Nothing from this date a week, a month or a year ago yet. It will appear here as your tree grows.</p>`}</div>
  </div>`;
}

function Timeline({ data, apps, onOpen, onMenu, query, only, setOnly, limit, setLimit }) {
  const needle = query.trim().toLowerCase();
  const all = [...data.days.keys()].sort().reverse().flatMap((d) => data.days.get(d));
  const shown = all.filter((it) => (!only || it.app === only) && (!needle || `${it.title} ${data.appNames[it.app] || it.app} ${it.action}`.toLowerCase().includes(needle)));
  const groups = [];
  for (const it of shown.slice(0, limit)) {
    if (groups.at(-1)?.day !== it.day) groups.push({ day: it.day, items: [] });
    groups.at(-1).items.push(it);
  }
  return html`<div class="rings-timeline">
    <div class="rings-filters">
      <button type="button" class=${cls('rings-key', !only && 'active')} aria-pressed=${!only} onClick=${() => setOnly(null)}>All apps <span class="muted">${all.length}</span></button>
      ${apps.map(([app, name, n]) => html`<button type="button" key=${app} class=${cls('rings-key', only === app && 'active')} aria-pressed=${only === app} onClick=${() => setOnly(only === app ? null : app)}>
        <span class="rings-dot" style=${`background:${colorOf(app)}`}></span>${name} <span class="muted">${n}</span></button>`)}
    </div>
    ${groups.map((g) => html`<section key=${g.day}>
      <h4>${longDay(g.day)}</h4>
      ${g.items.map((it) => html`<${Item} key=${it.ref} item=${it} data=${data} onOpen=${onOpen} onMenu=${onMenu} />`)}
    </section>`)}
    ${!shown.length && html`<p class="muted pad">Nothing matches.</p>`}
    ${shown.length > limit && html`<div class="pad"><${Button} onClick=${() => setLimit(limit + 200)}>Show ${Math.min(200, shown.length - limit)} more<//></div>`}
  </div>`;
}

const legendOf = (items, names) => {
  const by = new Map();
  for (const it of items) by.set(it.app, (by.get(it.app) || 0) + 1);
  return [...by].sort((a, b) => b[1] - a[1]).map(([app, n]) => [app, names[app] || app, n]);
};

async function toPng(svg, width, height) {
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const canvas = Object.assign(document.createElement('canvas'), { width: width * 2, height: height * 2 });
    canvas.getContext('2d').drawImage(img, 0, 0, width * 2, height * 2);
    return await new Promise((done, fail) => canvas.toBlob((b) => (b ? done(b) : fail(new Error('The picture could not be made.'))), 'image/png'));
  } finally {
    URL.revokeObjectURL(url);
  }
}

function App({ ctx }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [view, setView] = usePref(ctx, 'view', 'trunk');
  const [range, setRange] = usePref(ctx, 'range', 'month');
  const [selected, setSelected] = useState(null);
  const [only, setOnly] = useState(null);
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(200);
  const [, setTick] = useState(0);
  const [saving, setSaving] = useState(false);
  const theme = document.documentElement.dataset.theme || 'dark';
  const today = fmt.iso();

  useEffect(() => {
    let alive = true;
    let timer = null;
    const load = () => loadData(ctx).then((d) => { if (alive) { setData(d); setError(''); } }).catch((e) => alive && setError(e.message));
    const later = () => { clearTimeout(timer); timer = setTimeout(load, 700); };
    load();
    const names = ctx.apps().flatMap((a) => (a.collections || []).map((c) => c.name));
    const offs = [...names.map((n) => ctx.on(`db:${n}`, later)), ctx.on('fs', later), ctx.on('unlocked', later), ctx.on('settings:changed', () => setTick((t) => t + 1))];
    // Also covers midnight, and changes this page was not told about.
    const every = setInterval(() => { setTick((t) => t + 1); load(); }, 60_000);
    return () => { alive = false; clearTimeout(timer); clearInterval(every); offs.forEach((off) => off()); };
  }, []);
  useEffect(() => ctx.shortcut('escape', () => { if (!selected) return false; setSelected(null); }), [selected]);
  // In a narrow window the day list sits under the trunk: bring it up when a day is first opened.
  const body = useRef();
  const wasOpen = useRef(false);
  useEffect(() => {
    const el = body.current;
    if (selected && !wasOpen.current && el && getComputedStyle(el).flexDirection === 'column') {
      const side = el.querySelector('.rings-side');
      el.scrollTo({ top: el.scrollTop + side.getBoundingClientRect().top - el.getBoundingClientRect().top - 120, behavior: 'smooth' });
    }
    wasOpen.current = !!selected;
  }, [selected]);

  const n = RANGES[range] || 30;
  const days = useMemo(() => (data ? Array.from({ length: n }, (_, i) => { const day = addDays(today, i - n + 1); return { day, items: itemsOn(data, day) }; }) : []), [data, n, today]);

  if (!data) return html`<div class="app"><${EmptyState} icon=${error ? 'alert-triangle' : 'sprout'} title=${error ? 'Rings could not load' : 'Counting rings…'} hint=${error} /></div>`;

  const onOpen = (it) => {
    if (it.inTrash) return ctx.toast(`“${it.title}” is in the Trash.`, { action: 'Show Trash', onAction: () => ctx.openApp('files', { view: 'trash' }) });
    if (!it.exists) return ctx.toast(`“${it.title}” has been deleted.`);
    if (it.path) return ctx.openPath(it.path, { isDir: it.isDir });
    return ctx.openApp(it.app, { id: it.id, collection: it.collection });
  };

  if (!data.days.size) {
    return html`<div class="app"><${EmptyState} icon="sprout" title="No rings yet" hint="Your tree grows a ring for every day you make or change something. Start with a note and it appears here.">
      <${Button} variant="primary" icon="plus" onClick=${async () => {
        const note = await ctx.db('notes').create({ title: '', body: '', pinned: false, trashed: false, trashedAt: null, history: [] });
        ctx.openApp('notes', { id: note.id, collection: 'notes' });
      }}>Write a first note<//><//></div>`;
  }

  const legend = legendOf(days.flatMap((d) => d.items), data.appNames);
  const allApps = legendOf([...data.days.values()].flat(), data.appNames);

  const itemMenu = (e, it) => ctx.contextMenu(e, [
    { label: 'Open', icon: 'file-text', disabled: !it.exists, onClick: () => onOpen(it) },
    it.path && { label: 'Show in Files', icon: 'folder', onClick: () => ctx.openApp('files', { path: ctx.paths.dirname(it.path), select: it.path }) },
    it.day && { label: `Go to ${shortDay(it.day)} on the trunk`, icon: 'history', onClick: () => goTo(it.day) },
    { label: `Show only ${data.appNames[it.app] || it.app} in the timeline`, icon: 'list', onClick: () => { setOnly(it.app); setQuery(''); setView('timeline'); } },
  ].filter(Boolean));

  // A day older than the chosen range widens the range so that its ring is there to be seen.
  function goTo(day) {
    setView('trunk');
    const age = Math.round((parseDay(today) - parseDay(day)) / 86_400_000);
    if (age >= n && age < RANGES.quarter) setRange(age < RANGES.month ? 'month' : 'quarter');
    setSelected(day);
  }

  const trunkMenu = (e, day, replay) => ctx.contextMenu(e, [
    day && { label: `Open ${shortDay(day)}`, icon: 'history', onClick: () => setSelected(day) },
    { label: 'Replay growth', icon: 'play', onClick: replay },
    'separator',
    { label: 'Save as PNG', icon: 'image', onClick: () => save('png') },
    { label: 'Save as SVG', icon: 'download', onClick: () => save('svg') },
  ].filter(Boolean));

  async function save(kind) {
    setSaving(true);
    try {
      const { svg, width, height } = poster({
        days, seed: ctx.user.id, theme, legend,
        title: `${ctx.user.displayName || ctx.user.username}'s rings`,
        subtitle: `${longDay(days[0].day)} to ${longDay(today)}`,
      });
      await ctx.fs.mkdir('/Pictures');
      let path = `/Pictures/Rings ${today} ${range}.${kind}`;
      for (let i = 2; await ctx.fs.exists(path); i++) path = `/Pictures/Rings ${today} ${range} (${i}).${kind}`;
      await ctx.fs.write(path, kind === 'svg' ? svg : await toPng(svg, width, height));
      ctx.toast(`Saved ${path}`, { action: 'Show in Files', onAction: () => ctx.openApp('files', { path: '/Pictures', select: path }) });
    } catch (e) {
      ctx.toast(`Could not save the picture: ${e.message}`);
    } finally {
      setSaving(false);
    }
  }

  return html`<div class="app rings-app">
    <div class="toolbar">
      <${Segmented} options=${[{ value: 'trunk', label: 'Trunk', icon: 'sprout' }, { value: 'timeline', label: 'Timeline', icon: 'list' }]} value=${view} onChange=${setView} />
      ${view === 'trunk' && html`<${Segmented} options=${[{ value: 'week', label: 'Week' }, { value: 'month', label: 'Month' }, { value: 'quarter', label: 'Quarter' }]} value=${range} onChange=${setRange} />`}
      <div class="spacer"></div>
      ${view === 'trunk'
        ? html`<${Button} small icon="image" disabled=${saving} title="Save this picture to your Pictures folder" onClick=${() => save('png')}>Save PNG<//>
            <${Button} small icon="download" disabled=${saving} title="Save this picture to your Pictures folder" onClick=${() => save('svg')}>Save SVG<//>`
        : html`<${SearchBox} value=${query} onInput=${(v) => { setQuery(v); setLimit(200); }} placeholder="Search activity" />`}
    </div>
    ${view === 'trunk'
      ? html`<div class="rings-body" ref=${body}>
          <${Trunk} key=${range} days=${days} seed=${ctx.user.id} theme=${theme} only=${legend.some(([a]) => a === only) ? only : null} selected=${selected} onSelect=${setSelected} onMenu=${trunkMenu} />
          <aside class="rings-side">${selected
            ? html`<${DayPanel} data=${data} day=${selected} today=${today} onDay=${setSelected} onClose=${() => setSelected(null)} onOpen=${onOpen} onMenu=${itemMenu} />`
            : html`<${Stats} data=${data} days=${days} today=${today} legend=${legend} only=${only} setOnly=${setOnly} onDay=${goTo} onOpen=${onOpen} onMenu=${itemMenu} />`}</aside>
        </div>`
      : html`<div class="app-main"><${Timeline} data=${data} apps=${allApps} onOpen=${onOpen} onMenu=${itemMenu} query=${query} only=${only} setOnly=${setOnly} limit=${limit} setLimit=${setLimit} /></div>`}
  </div>`;
}

export default function mount(el, ctx) {
  if (!document.getElementById('css-rings')) document.head.append(Object.assign(document.createElement('link'), { id: 'css-rings', rel: 'stylesheet', href: '/apps/rings/style.css' }));
  render(html`<${App} ctx=${ctx} />`, el);
  return () => render(null, el);
}
