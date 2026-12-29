/** The desktop: top bar, dock, launcher, search palette, notifications, shortcuts, session restore. */
import { html, render, useState, useEffect, useRef, useMemo, Icon, IconButton, Button, fmt, cls } from '@os/ui';
import { api, connectEvents } from './api.js';
import { bus } from './bus.js';
import { apps } from './apps.js';
import { createWindowManager } from './wm.js';
import { contextMenu, toast } from './dialogs.js';
import { settings, session, loadPrefs, prefsFor } from './state.js';
import { mountWallpaper } from './wallpaper.js';
import { showLock } from './auth-ui.js';
import { Palette } from './palette.js';

const DEFAULT_PINS = ['files', 'notes', 'tasks', 'calendar', 'sheets', 'terminal', 'sketch', 'settings'];

export async function startShell(root) {
  await Promise.all([settings.load(), loadPrefs('shell'), apps.load()]);
  const prefs = prefsFor('shell');

  root.innerHTML = `<div class="desktop">
    <div class="wallpaper"></div>
    <div class="desktop-surface"></div>
    <div class="windows"></div>
    <div class="chrome"></div>
  </div>`;
  const desktop = root.querySelector('.desktop');
  const layer = root.querySelector('.windows');
  const wm = createWindowManager(layer);
  apps.use(wm);
  mountWallpaper(root.querySelector('.wallpaper'), { user: session.user, surface: root.querySelector('.desktop-surface') });
  connectEvents();

  let locked = false;
  const lock = async () => {
    if (locked) return;
    locked = true;
    desktop.classList.add('hidden');
    await api.post('/api/auth/lock').catch(() => {});
    showLock(root, session.user, { onUnlock: () => { locked = false; desktop.classList.remove('hidden'); connectIfNeeded(); } });
  };
  const connectIfNeeded = () => bus.emit('unlocked');
  const logout = async () => {
    desktop.classList.add('hidden');
    await api.post('/api/auth/logout').catch(() => {});
    location.reload();
  };
  bus.on('auth:locked', lock);
  bus.on('session-locked', lock);
  bus.on('session-ended', () => location.reload());
  bus.on('auth:required', () => location.reload());
  bus.on('shell:lock', lock);
  bus.on('shell:logout', logout);
  bus.on('notify', (ev) => {
    const n = ev.notification;
    toast(n.body, { title: n.title, action: n.app ? 'Open' : undefined, onAction: () => apps.open(n.app, n.args || {}), duration: 6000 });
  });

  render(html`<${Chrome} wm=${wm} prefs=${prefs} lock=${lock} logout=${logout} />`, root.querySelector('.chrome'));

  layer.addEventListener('contextmenu', (e) => { if (e.target === layer) desktopMenu(e); });
  root.querySelector('.desktop-surface').addEventListener('contextmenu', desktopMenu);
  function desktopMenu(e) {
    contextMenu(e, [
      { label: 'Search everything', icon: 'search', hint: 'Ctrl+K', onClick: () => bus.emit('shell:palette') },
      { label: 'All apps', icon: 'grid-2x2', onClick: () => bus.emit('shell:launcher') },
      { label: 'Show desktop', icon: 'monitor', hint: 'Alt+D', onClick: () => wm.minimizeAll() },
      'separator',
      { label: 'Change appearance', icon: 'sun', onClick: () => apps.open('settings', { section: 'appearance' }) },
      { label: 'Lock screen', icon: 'lock', onClick: lock },
    ]);
  }

  addEventListener('keydown', (e) => {
    if (locked) return;
    const mod = e.ctrlKey || e.metaKey;
    const key = e.key.toLowerCase();
    if (mod && key === 'k') { e.preventDefault(); bus.emit('shell:palette'); }
    else if (mod && key === 's') e.preventDefault();
    else if (e.altKey && !mod) {
      const win = wm.top();
      const code = e.code;
      if (code === 'KeyL') lock();
      else if (code === 'KeyA') bus.emit('shell:launcher');
      else if (code === 'KeyD') wm.minimizeAll();
      else if (code === 'Backquote') wm.cycle();
      else if (code === 'KeyW' && win) wm.close(win);
      else if (code === 'KeyM' && win) wm.minimize(win);
      else if (code === 'ArrowUp' && win) wm.toggleMaximize(win);
      else if (code === 'ArrowLeft' && win) wm.snap(win, 'left');
      else if (code === 'ArrowRight' && win) wm.snap(win, 'right');
      else if (code === 'ArrowDown' && win) wm.snap(win, null);
      else return;
      e.preventDefault();
    }
  });
  // Dropping a file outside an app must not navigate away from the OS.
  addEventListener('dragover', (e) => e.preventDefault());
  addEventListener('drop', (e) => e.preventDefault());

  await restoreSession(wm, prefs);
}

/** Open windows come back after a reload, where the person left them. */
async function restoreSession(wm, prefs) {
  const saved = prefs.get('windows', []);
  for (const w of saved) {
    if (!apps.get(w.appId)) continue;
    await apps.open(w.appId, w.args || {}, { rect: w.rect, maximized: w.maximized, snapped: w.snapped });
    if (w.minimized) wm.minimize(wm.all().at(-1));
  }
  let timer;
  const save = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      const running = new Map(apps.running().map((r) => [r.windowId, r]));
      prefs.set('windows', wm.all().sort((a, b) => a.z - b.z).map((w) => ({
        appId: w.appId, args: running.get(w.id)?.args || {}, rect: w.rect, maximized: w.maximized, snapped: w.snapped, minimized: w.minimized,
      })));
    }, 300);
  };
  wm.onChange(save);
  bus.on('session:changed', save);
}

function useNow(ms = 10_000) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), ms); return () => clearInterval(t); }, [ms]);
  return now;
}

function useWindows(wm) {
  const [, force] = useState(0);
  useEffect(() => wm.onChange(() => force((n) => n + 1)), []);
  return wm.all();
}

function Chrome({ wm, prefs, lock, logout }) {
  const [panel, setPanel] = useState(null); // 'launcher' | 'palette' | 'notifications'
  const [manifests, setManifests] = useState(apps.list());
  useEffect(() => bus.on('apps', () => setManifests(apps.list())), []);
  useEffect(() => bus.on('shell:palette', () => setPanel((p) => (p === 'palette' ? null : 'palette'))), []);
  useEffect(() => bus.on('shell:launcher', () => setPanel((p) => (p === 'launcher' ? null : 'launcher'))), []);
  return html`
    <${TopBar} wm=${wm} panel=${panel} setPanel=${setPanel} lock=${lock} logout=${logout} />
    <${Dock} wm=${wm} prefs=${prefs} manifests=${manifests} setPanel=${setPanel} />
    ${panel === 'launcher' && html`<${Launcher} manifests=${manifests} close=${() => setPanel(null)} />`}
    ${panel === 'palette' && html`<${Palette} close=${() => setPanel(null)} />`}
  `;
}

function TopBar({ wm, panel, setPanel, lock, logout }) {
  const now = useNow(5000);
  const windows = useWindows(wm);
  const [notes, setNotes] = useState([]);
  const load = () => api.get('/api/notifications').then(setNotes).catch(() => {});
  useEffect(() => { load(); const a = bus.on('notifications', load); const b = bus.on('unlocked', load); return () => { a(); b(); }; }, []);
  const unread = notes.filter((n) => !n.read).length;
  const focused = windows.find((w) => w.el.classList.contains('focused'));
  const user = session.user;
  const menu = (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    contextMenu({ x: r.left, y: r.bottom + 4 }, [
      { label: 'All apps', icon: 'grid-2x2', hint: 'Alt+A', onClick: () => setPanel('launcher') },
      { label: 'Search everything', icon: 'search', hint: 'Ctrl+K', onClick: () => setPanel('palette') },
      { label: 'Show desktop', icon: 'monitor', hint: 'Alt+D', onClick: () => wm.minimizeAll() },
      'separator',
      { label: 'Settings', icon: 'settings', onClick: () => apps.open('settings') },
      { label: settings.get('theme') === 'light' ? 'Dusk theme' : 'Mist theme', icon: settings.get('theme') === 'light' ? 'moon' : 'sun', onClick: () => settings.set('theme', settings.get('theme') === 'light' ? 'dark' : 'light') },
      { label: 'Lock screen', icon: 'lock', hint: 'Alt+L', onClick: lock },
      { label: 'Sign out', icon: 'log-out', onClick: logout },
    ]);
  };
  return html`<header class="topbar">
    <button class="topbar-brand" onClick=${menu}><img src="/favicon.svg" alt="" width="18" height="18" /> Understory</button>
    <span class="topbar-app ellipsis">${focused ? focused.title : ''}</span>
    <button class="topbar-clock" title="Open calendar" onClick=${() => apps.get('calendar') && apps.open('calendar')}>${fmt.shortDate(now)}  ·  ${fmt.time(now)}</button>
    <div class="spacer"></div>
    <button class="topbar-search" onClick=${() => setPanel('palette')}><${Icon} name="search" size=${13} /> Search <kbd>Ctrl K</kbd></button>
    <span class="topbar-bell">
      <${IconButton} icon="bell" title=${`Notifications${unread ? `, ${unread} unread` : ''}`} size=${16} active=${panel === 'notifications'} onClick=${() => setPanel(panel === 'notifications' ? null : 'notifications')} />
      ${unread > 0 && html`<span class="badge">${unread}</span>`}
    </span>
    <button class="avatar" style=${`background:${user.color}`} title=${user.displayName} aria-label="Account menu" onClick=${menu}>${user.displayName[0].toUpperCase()}</button>
    ${panel === 'notifications' && html`<${Notifications} notes=${notes} close=${() => setPanel(null)} />`}
  </header>`;
}

function Notifications({ notes, close }) {
  const ref = useRef();
  useEffect(() => {
    const onDown = (e) => { if (!ref.current.contains(e.target) && !e.target.closest('.topbar-bell')) close(); };
    const onKey = (e) => e.key === 'Escape' && close();
    addEventListener('pointerdown', onDown, true);
    addEventListener('keydown', onKey);
    return () => { removeEventListener('pointerdown', onDown, true); removeEventListener('keydown', onKey); };
  }, []);
  const open = async (n) => {
    await api.post('/api/notifications/read', { id: n.id });
    if (n.app && apps.get(n.app)) { apps.open(n.app, n.args || {}); close(); }
  };
  return html`<aside class="notif-panel" ref=${ref} aria-label="Notifications">
    <div class="row"><h3 class="grow">Notifications</h3>
      <${Button} small onClick=${() => api.post('/api/notifications/read')} disabled=${!notes.some((n) => !n.read)}>Mark all read<//>
      <${Button} small onClick=${() => api.del('/api/notifications')} disabled=${!notes.length}>Clear all<//></div>
    <div class="notif-list">
      ${!notes.length && html`<p class="muted">Nothing new. Reminders and messages appear here.</p>`}
      ${notes.map((n) => html`<div class=${cls('notif', !n.read && 'unread')} key=${n.id}>
        <button class="notif-main" onClick=${() => open(n)}><strong>${n.title}</strong><span>${n.body}</span><small class="muted">${fmt.ago(n.createdAt)}</small></button>
        <${IconButton} icon="x" title="Remove notification" size=${13} onClick=${() => api.del(`/api/notifications/${n.id}`)} />
      </div>`)}
    </div>
  </aside>`;
}

function Dock({ wm, prefs, manifests, setPanel }) {
  const windows = useWindows(wm);
  const [pins, setPins] = useState(() => prefs.get('pins', DEFAULT_PINS));
  const savePins = (next) => { setPins(next); prefs.set('pins', next); };
  const dragged = useRef(null);
  const shown = useMemo(() => {
    const ids = pins.filter((id) => manifests.some((m) => m.id === id));
    for (const w of windows) if (!ids.includes(w.appId)) ids.push(w.appId);
    return ids.map((id) => manifests.find((m) => m.id === id)).filter(Boolean);
  }, [pins, manifests, windows.map((w) => w.appId).join()]);
  const click = (app) => {
    const mine = windows.filter((w) => w.appId === app.id);
    if (!mine.length) return apps.open(app.id);
    const top = wm.top();
    const win = mine.sort((a, b) => b.z - a.z)[0];
    if (top === win && win.el.classList.contains('focused')) wm.minimize(win);
    else wm.focus(win);
  };
  const menu = (e, app) => contextMenu(e, [
    { label: 'Open', icon: 'external-link', onClick: () => apps.open(app.id) },
    pins.includes(app.id)
      ? { label: 'Remove from dock', icon: 'pin-off', onClick: () => savePins(pins.filter((p) => p !== app.id)) }
      : { label: 'Keep in dock', icon: 'pin', onClick: () => savePins([...pins, app.id]) },
    ...(windows.some((w) => w.appId === app.id) ? [{ label: 'Close window', icon: 'x', onClick: () => windows.filter((w) => w.appId === app.id).forEach(wm.close) }] : []),
  ]);
  const drop = (target) => {
    const id = dragged.current;
    dragged.current = null;
    if (!id || id === target) return;
    const order = shown.map((a) => a.id).filter((x) => x !== id);
    order.splice(order.indexOf(target) + (pins.indexOf(id) >= 0 && pins.indexOf(id) < pins.indexOf(target) ? 1 : 0), 0, id);
    savePins(order.filter((x) => x === id || pins.includes(x)));
  };
  return html`<nav class="dock" aria-label="Dock">
    ${shown.map((app) => html`<button key=${app.id} class=${cls('dock-item', windows.some((w) => w.appId === app.id) && 'running')} title=${app.name} aria-label=${app.name}
      draggable="true" onDragStart=${(e) => { dragged.current = app.id; e.dataTransfer.effectAllowed = 'move'; }} onDragOver=${(e) => e.preventDefault()} onDrop=${(e) => { e.preventDefault(); drop(app.id); }}
      onClick=${() => click(app)} onContextMenu=${(e) => menu(e, app)}>
      <img src=${apps.iconUrl(app)} alt="" draggable="false" /></button>`)}
    <span class="dock-sep"></span>
    <button class="dock-item all" title="All apps (Alt+A)" aria-label="All apps" onClick=${() => setPanel('launcher')}><${Icon} name="grid-2x2" size=${22} /></button>
  </nav>`;
}

function Launcher({ manifests, close }) {
  const [q, setQ] = useState('');
  const [index, setIndex] = useState(0);
  const ref = useRef();
  useEffect(() => ref.current.focus(), []);
  const list = manifests.filter((a) => !a.hidden && (a.name + ' ' + (a.description || '') + ' ' + (a.category || '')).toLowerCase().includes(q.toLowerCase()));
  const open = (app) => { close(); apps.open(app.id); };
  const onKey = (e) => {
    const cols = Math.max(1, Math.round(document.querySelector('.launcher-grid').clientWidth / 128));
    const move = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: cols, ArrowUp: -cols }[e.key];
    if (e.key === 'Escape') close();
    else if (e.key === 'Enter' && list[index]) open(list[index]);
    else if (move) setIndex(Math.max(0, Math.min(list.length - 1, index + move)));
    else return;
    e.preventDefault();
    e.stopPropagation();
  };
  return html`<div class="launcher" onPointerDown=${(e) => (e.target.classList.contains('launcher') || e.target.classList.contains('launcher-grid')) && close()}>
    <input ref=${ref} class="input launcher-filter" placeholder="Filter apps…" aria-label="Filter apps" value=${q} onInput=${(e) => { setQ(e.target.value); setIndex(0); }} onKeyDown=${onKey} />
    <div class="launcher-grid">
      ${list.map((app, i) => html`<button key=${app.id} class=${cls('launcher-app', i === index && 'active')} title=${app.description} onClick=${() => open(app)} onKeyDown=${onKey}>
        <img src=${apps.iconUrl(app)} alt="" /><span>${app.name}</span></button>`)}
      ${!list.length && html`<p class="muted">No app matches “${q}”.</p>`}
    </div>
  </div>`;
}
