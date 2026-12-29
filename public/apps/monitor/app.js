/** Monitor: what the server, your storage and your desktop are doing right now. */
import { html, render, useState, useEffect, useRef, Button, IconButton, Icon, fmt, cls } from '@os/ui';
import { LatencyChart, StorageChart, SAMPLES } from './charts.js';

const pad = (n) => String(n).padStart(2, '0');
const duration = (ms) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  const d = Math.floor(s / 86400);
  return `${d ? `${d}d ` : ''}${pad(Math.floor(s / 3600) % 24)}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}`;
};
const DOC_VERB = { create: 'added', update: 'changed', delete: 'deleted' };
const FILE_VERB = { create: 'saved', update: 'changed', move: 'moved', delete: 'moved to Trash', trash: 'moved to Trash', restore: 'restored', purge: 'deleted for good' };
const ACTIVITY_VERB = { create: 'Made', update: 'Edited', delete: 'Removed', move: 'Moved', trash: 'Trashed', restore: 'Restored' };

function browserFacts() {
  const ua = navigator.userAgent;
  const found = [[/Edg\/(\d+)/, 'Edge'], [/OPR\/(\d+)/, 'Opera'], [/Firefox\/(\d+)/, 'Firefox'], [/Chrome\/(\d+)/, 'Chrome'], [/Version\/(\d+).*Safari/, 'Safari']]
    .map(([re, name]) => [ua.match(re), name]).find(([m]) => m);
  const os = [[/Windows/, 'Windows'], [/Android/, 'Android'], [/iPhone|iPad/, 'iOS'], [/Mac OS X/, 'macOS'], [/CrOS/, 'ChromeOS'], [/Linux/, 'Linux']].find(([re]) => re.test(ua));
  return [
    ['Browser', found ? `${found[1]} ${found[0][1]}` : 'Unknown'],
    ['System', os ? os[1] : navigator.platform || 'Unknown'],
    ['Screen', `${screen.width} × ${screen.height}, ${screen.colorDepth}-bit`],
    ['Window', `${innerWidth} × ${innerHeight}`],
    ['Pixel ratio', `${Math.round(devicePixelRatio * 100) / 100}×`],
    ['Language', navigator.language],
    ['Time zone', Intl.DateTimeFormat().resolvedOptions().timeZone],
    ['Processor threads', navigator.hardwareConcurrency || 'Not reported'],
    navigator.deviceMemory && ['Device memory', `about ${navigator.deviceMemory} GB`],
    navigator.connection?.effectiveType && ['Connection', navigator.connection.effectiveType],
    ['Touch screen', navigator.maxTouchPoints > 0 ? 'Yes' : 'No'],
    ['Network', navigator.onLine ? 'Online' : 'Offline'],
  ].filter(Boolean);
}

const windowIds = new WeakMap();
let nextId = 1;

const Card = ({ title, icon, extra, children, wide }) => html`<section class=${cls('monitor-card', wide && 'wide')} aria-label=${title}>
  <header><${Icon} name=${icon} size=${15} /><h3 class="grow">${title}</h3>${extra}</header>${children}</section>`;

const Facts = ({ rows }) => html`<dl class="monitor-facts">${rows.map(([k, v]) => html`<div key=${k}><dt>${k}</dt><dd>${v}</dd></div>`)}</dl>`;

function App({ ctx }) {
  const [stats, setStats] = useState(null);
  const [recent, setRecent] = useState([]);
  const [big, setBig] = useState([]);
  const [reminders, setReminders] = useState([]);
  const opened = useRef(Date.now());
  const [samples, setSamples] = useState([]);
  const [events, setEvents] = useState([]);
  const [frozen, setFrozen] = useState(null); // { list, upto }: the log as it was when "Pause" was pressed
  const [error, setError] = useState('');
  const [, setTick] = useState(0);
  const offset = useRef(0); // server clock minus this computer's clock
  const serial = useRef(0);
  const apps = ctx.apps();
  const clockAt = (t) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: ctx.settings.get('clock24', true) ? 'h23' : 'h12' });
  const appName = (id) => apps.find((a) => a.id === id)?.name || id;

  useEffect(() => {
    let alive = true;
    let soon = null;
    const locked = () => document.body.classList.contains('locked');
    const refresh = async () => {
      if (locked()) return;
      try {
        const sent = Date.now();
        const next = await ctx.api.get('/api/monitor/stats');
        const got = Date.now();
        const [log, files, waiting] = await Promise.all([ctx.api.get('/api/activity'), ctx.fs.all(), ctx.api.get('/api/reminders')]);
        if (!alive) return;
        offset.current = next.now - (sent + got) / 2;
        setBig(files.filter((f) => f.type === 'file').sort((a, b) => b.size - a.size).slice(0, 5));
        setReminders(waiting.sort((a, b) => a.at - b.at));
        setStats(next);
        setRecent([...log].sort((a, b) => b.at - a.at).slice(0, 12));
        setError('');
      } catch (e) {
        if (alive && e.status !== 423) setError(`Could not reach the server: ${e.message}`);
      }
    };
    const ping = async () => {
      const t = performance.now();
      let ms = null;
      try {
        const res = await fetch('/api/health', { cache: 'no-store' });
        if (res.ok) { await res.json(); ms = Math.max(1, Math.round(performance.now() - t)); }
      } catch {}
      if (alive) setSamples((s) => [...s.slice(-(SAMPLES - 1)), { at: Date.now(), ms }]);
    };
    const note = (icon, text) => {
      if (!alive) return;
      setEvents((list) => [{ id: ++serial.current, at: Date.now(), icon, text }, ...list].slice(0, 200));
      clearTimeout(soon);
      soon = setTimeout(refresh, 400);
    };

    const offs = [];
    for (const app of apps) {
      for (const c of app.collections || []) {
        offs.push(ctx.on(`db:${c.name}`, (ev) => note('pencil', `${app.name} ${DOC_VERB[ev.action] || ev.action} “${String(ev.doc?.[c.title || 'title'] || 'untitled').slice(0, 60)}”`)));
      }
    }
    offs.push(
      ctx.on('fs', (ev) => note('file-text', `Files ${FILE_VERB[ev.action] || ev.action} ${ev.file?.name ? `“${ev.file.name}”` : 'something'}`)),
      ctx.on('apps:opened', (ev) => note('plus', `${appName(ev.appId)} window opened`)),
      ctx.on('apps:closed', (ev) => note('x', `${appName(ev.appId)} window closed`)),
      ctx.on('notify', (ev) => note('bell', `Notification: ${ev.notification?.title || ''}`)),
      ctx.on('settings:changed', () => note('settings', 'Settings changed')),
      ctx.on('links', () => note('waypoints', 'Links between items changed')),
      ctx.on('chat', (ev) => ev.kind !== 'read' && note('message-circle', 'Chat activity')),
      ctx.on('mail', () => note('mail', 'Mailbox updated')),
      ctx.on('unlocked', () => note('lock', 'Screen unlocked')),
    );
    const network = () => note('globe', navigator.onLine ? 'The browser is back online' : 'The browser went offline');
    const visibility = () => note('eye', document.hidden ? 'This tab was hidden' : 'This tab is visible again');
    addEventListener('online', network);
    addEventListener('offline', network);
    document.addEventListener('visibilitychange', visibility);
    const resized = () => setTick((t) => t + 1);
    addEventListener('resize', resized);

    // The window list follows the desktop at once: watch each window's state and the windows coming and going.
    const layer = ctx.window.el.parentElement;
    const states = new MutationObserver(() => setTick((t) => t + 1));
    const watch = () => {
      states.disconnect();
      for (const el of layer.querySelectorAll(':scope > .window')) states.observe(el, { attributes: true, attributeFilter: ['class', 'aria-label'] });
    };
    const arrivals = new MutationObserver(() => { watch(); setTick((t) => t + 1); });
    arrivals.observe(layer, { childList: true });
    watch();

    refresh();
    ping();
    const timers = [setInterval(() => setTick((t) => t + 1), 1000), setInterval(ping, 2000), setInterval(refresh, 5000)];
    return () => {
      alive = false;
      clearTimeout(soon);
      timers.forEach(clearInterval);
      states.disconnect();
      arrivals.disconnect();
      offs.forEach((off) => off());
      removeEventListener('online', network);
      removeEventListener('offline', network);
      removeEventListener('resize', resized);
      document.removeEventListener('visibilitychange', visibility);
    };
  }, []);

  // Read straight from the desktop, so the list is right whatever opened or closed a window.
  const windows = [...document.querySelectorAll('.window')].map((el) => {
    if (!windowIds.has(el)) windowIds.set(el, nextId++);
    return {
      el, key: windowIds.get(el), app: el.dataset.app, title: el.querySelector('.win-title')?.textContent || appName(el.dataset.app),
      self: el === ctx.window.el, minimized: el.classList.contains('hidden'), away: el.classList.contains('elsewhere'), focused: el.classList.contains('focused'),
    };
  }).sort((a, b) => a.key - b.key);

  // The window manager offers no handle to apps, so these press the same buttons a person would.
  const focus = (w) => w.el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
  const close = (w) => w.el.querySelector('[data-act="close"]')?.click();

  const openRecent = async (e) => {
    const [kind, first, ...rest] = e.ref.split(':');
    try {
      if (kind === 'doc') {
        await ctx.db(first).get(rest.join(':'));
        return ctx.openApp(e.app, { id: rest.join(':'), collection: first });
      }
      const file = await ctx.fs.statId(first);
      return ctx.openPath(file.path, { isDir: file.type === 'dir' });
    } catch {
      // A file in the Trash has no path to open: say where it is rather than that it is gone.
      if (kind === 'file' && (await ctx.fs.listTrash().catch(() => [])).some((f) => f.id === first)) {
        return ctx.toast(`“${e.title}” is in the Trash.`, { action: 'Show Trash', onAction: () => ctx.openApp('files', { view: 'trash' }) });
      }
      ctx.toast(`“${e.title}” no longer exists.`);
    }
  };

  const serverNow = Date.now() + offset.current;
  const last = samples.at(-1)?.ms;
  const good = samples.map((s) => s.ms).filter((v) => v !== null);
  const drift = Math.round(offset.current / 1000);
  const driftText = Math.abs(drift) < 2 ? 'your clock agrees' : `your clock is ${Math.abs(drift)} s ${drift > 0 ? 'behind' : 'ahead'}`;
  const average = good.length ? Math.round(good.reduce((a, b) => a + b, 0) / good.length) : null;
  const facts = [...browserFacts(), ['Monitor open for', duration(Date.now() - opened.current)]];
  const minimize = (w) => w.el.querySelector('[data-act="min"]')?.click();

  const itemRows = stats ? [
    ...apps.filter((a) => a.collections?.length).map((a) => ({
      app: a.id, name: a.name,
      total: a.collections.reduce((s, c) => s + (stats.items[c.name] || 0), 0),
      detail: a.collections.map((c) => `${c.label || c.name}: ${stats.items[c.name] || 0}`).join(', '),
    })),
    { app: 'files', name: 'Files', total: stats.files, detail: `${stats.files} files in ${stats.folders} folders` },
  ].filter((r) => r.total > 0).sort((a, b) => b.total - a.total) : [];
  const most = Math.max(1, ...itemRows.map((r) => r.total));
  const serverRows = stats ? [
    ['Started', fmt.dateTime(stats.startedAt - offset.current)],
    ['Node.js', stats.server.node],
    ['Server memory', fmt.bytes(stats.server.memory)],
    ['Accounts', stats.accounts],
  ] : [];
  const log = frozen ? frozen.list : events;
  const waiting = frozen ? events.filter((e) => e.id > frozen.upto).length : 0;

  const openFile = (f) => ctx.openApp('files', { path: ctx.paths.dirname(f.path), select: f.path });

  const saveReport = async () => {
    const lines = [
      `# System report, ${fmt.date(Date.now())} ${fmt.time(Date.now())}`, '',
      '## Server', `- Uptime: ${duration(serverNow - stats.startedAt)}`, `- People online: ${stats.online} of ${stats.accounts}`, ...serverRows.map(([k, v]) => `- ${k}: ${v}`),
      `- Response time: ${average === null ? 'no answer' : `${average} ms on average over ${good.length} checks`}`, '',
      '## Your storage', ...Object.entries(stats.storage).filter(([, b]) => b).map(([k, b]) => `- ${k}: ${fmt.bytes(b)}`), '',
      '## Your items', ...itemRows.map((r) => `- ${r.name}: ${r.total}`), '',
      '## Open windows', ...windows.map((w) => `- ${w.title}`), '',
      '## This browser', ...facts.map(([k, v]) => `- ${k}: ${v}`), '',
    ];
    try {
      const base = `/Documents/System report ${fmt.iso()}`;
      let path = `${base}.md`;
      for (let i = 2; await ctx.fs.exists(path); i++) path = `${base} (${i}).md`;
      await ctx.fs.write(path, lines.join('\n'));
      ctx.toast(`Saved ${path}`, { action: 'Open', onAction: () => ctx.openPath(path) });
    } catch (e) {
      ctx.toast(`Could not save the report: ${e.message}`);
    }
  };

  const tile = (label, value, sub) => html`<div class="monitor-tile" aria-label=${label}><span class="muted small">${label}</span><strong>${value}</strong><span class="muted small">${sub}</span></div>`;

  return html`<div class="app monitor">
    <div class="toolbar">
      <span class="title">Monitor</span>
      <span class=${cls('monitor-live', (error || last === null) && 'down')}><span class="monitor-pulse"></span>${error || (last === null ? 'The server is not answering' : 'Live')}</span>
      <div class="spacer"></div>
      <${Button} small icon="download" disabled=${!stats} title="Write these figures to a file in Documents" onClick=${saveReport}>Save report<//>
    </div>
    <div class="app-main"><div class="monitor-grid">
      <div class="monitor-tiles">
        ${tile('Server uptime', stats ? duration(serverNow - stats.startedAt) : '…', 'since it last started')}
        ${tile('Server time', stats ? clockAt(serverNow) : '…', stats ? `${fmt.date(serverNow)} · ${driftText}` : '')}
        ${tile('People online', stats ? stats.online : '…', stats ? `of ${stats.accounts} account${stats.accounts === 1 ? '' : 's'}` : '')}
        ${tile('Response time', last === undefined ? '…' : last === null ? 'no answer' : `${last} ms`, average === null ? '' : `${average} ms on average`)}
      </div>

      <${Card} title="Response time, last 2 minutes" icon="activity" wide>
        <${LatencyChart} samples=${samples} label=${clockAt} />
        <div class="muted small">One check every 2 seconds. ${good.length} answered${samples.length > good.length ? `, ${samples.length - good.length} lost` : ''}${good.length ? ` · fastest ${Math.min(...good)} ms · slowest ${Math.max(...good)} ms` : ''}</div>
      <//>

      <${Card} title="Open windows" icon="layers" extra=${html`<span class="chip">${windows.length}</span>`}>
        <ul class="monitor-windows">${windows.map((w) => html`<li key=${w.key}>
          <img src=${`/apps/${w.app}/icon.svg`} alt="" />
          <span class="grow"><span class="ellipsis">${w.title}</span><span class="muted small">${w.self ? 'this window' : w.minimized ? 'minimized' : w.away ? 'on another clearing' : w.focused ? 'in front' : 'open'}</span></span>
          <${Button} small disabled=${w.self} aria-label=${`Focus ${w.title}`} onClick=${() => focus(w)}>Focus<//>
          <${IconButton} icon="minus" title=${`Minimize ${w.title}`} disabled=${w.minimized} onClick=${() => minimize(w)} />
          <${Button} small variant="ghost" aria-label=${`Close ${w.title}`} onClick=${() => close(w)}>Close<//>
        </li>`)}</ul>
      <//>

      <${Card} title="Your storage" icon="hard-drive">
        ${stats ? html`<${StorageChart} storage=${stats.storage} />` : html`<p class="muted">Measuring…</p>`}
        ${big.length > 0 && html`<div class="side-title">Biggest files</div>
          <ul class="monitor-big">${big.map((f) => html`<li key=${f.id}><button type="button" title=${`Show ${f.path} in Files`} onClick=${() => openFile(f)}><span class="grow ellipsis">${f.name}</span><span class="muted">${fmt.bytes(f.size)}</span></button></li>`)}</ul>`}
      <//>

      <${Card} title="Your items by app" icon="list">
        ${itemRows.map((r) => html`<button type="button" class="monitor-bar" key=${r.app} title=${`${r.detail}. Click to open ${r.name}.`} onClick=${() => ctx.openApp(r.app)}>
          <span class="name ellipsis">${r.name}</span><span class="track"><span style=${`width:${Math.max(3, (r.total / most) * 100)}%`}></span></span><span class="num">${r.total}</span></button>`)}
        ${stats && !itemRows.length && html`<p class="muted">No items yet. Notes, tasks, events and files are counted here.</p>`}
      <//>

      <${Card} title="Live events" icon="zap" extra=${html`<${Button} small variant="ghost" icon=${frozen ? 'play' : 'pause'} onClick=${() => setFrozen(frozen ? null : { list: events, upto: serial.current })}>${frozen ? 'Resume' : 'Pause'}<//>
        <${Button} small variant="ghost" onClick=${() => { setEvents([]); if (frozen) setFrozen({ list: [], upto: serial.current }); }} disabled=${!log.length}>Clear<//>`}>
        <ol class="monitor-log" aria-live="off">${log.map((e) => html`<li key=${e.id}><span class="muted mono">${clockAt(e.at)}</span><${Icon} name=${e.icon} size=${13} /><span class="grow">${e.text}</span></li>`)}</ol>
        ${!log.length && html`<p class="muted small">Nothing has happened since this window opened. Make a note or open an app and it shows up here at once.</p>`}
        ${frozen && html`<p class="muted small">Paused.${waiting ? ` ${waiting} new event${waiting === 1 ? '' : 's'} waiting.` : ''}</p>`}
      <//>

      <${Card} title="Coming up" icon="bell" extra=${html`<span class="chip">${reminders.length}</span>`}>
        <ul class="monitor-recent">${reminders.slice(0, 8).map((r) => html`<li key=${r.id}><button type="button" title=${r.app ? `Open ${appName(r.app)}` : r.title} onClick=${() => r.app && ctx.openApp(r.app, r.args || {})}>
          <img src=${r.app ? `/apps/${r.app}/icon.svg` : '/favicon.svg'} alt="" /><span class="grow"><span class="ellipsis">${r.title}</span><span class="muted small">${r.app ? appName(r.app) : 'Reminder'}${r.repeat ? ` · repeats ${r.repeat}` : ''}</span></span><span class="muted small">${fmt.dateTime(r.at)}</span></button></li>`)}</ul>
        ${!reminders.length && html`<p class="muted small">No reminders are waiting. Alarms, event and task reminders are listed here.</p>`}
      <//>

      <${Card} title="Recent activity" icon="history">
        <ul class="monitor-recent">${recent.map((e) => html`<li key=${e.ref + e.at + e.action}><button type="button" title=${`Open ${e.title}`} onClick=${() => openRecent(e)}>
          <img src=${`/apps/${e.app}/icon.svg`} alt="" /><span class="grow"><span class="ellipsis">${e.title}</span><span class="muted small">${ACTIVITY_VERB[e.action] || e.action} in ${appName(e.app)}</span></span><span class="muted small">${fmt.ago(e.at)}</span></button></li>`)}</ul>
        ${!recent.length && html`<p class="muted small">No activity recorded yet.</p>`}
      <//>

      <${Card} title="This browser and screen" icon="monitor"><${Facts} rows=${facts} /><//>
      <${Card} title="Server" icon="cpu">${stats ? html`<${Facts} rows=${serverRows} /><p class="muted small">Other people appear only as these totals.</p>` : html`<p class="muted">Asking…</p>`}<//>
    </div></div>
  </div>`;
}

export default function mount(el, ctx) {
  if (!document.getElementById('css-monitor')) document.head.append(Object.assign(document.createElement('link'), { id: 'css-monitor', rel: 'stylesheet', href: '/apps/monitor/style.css' }));
  render(html`<${App} ctx=${ctx} />`, el);
  return () => render(null, el);
}
