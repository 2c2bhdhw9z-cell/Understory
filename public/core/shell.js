/** The desktop: top bar, dock, panels (Forage, All apps, Canopy…), keyboard shortcuts and session restore. */
import { html, render, useState, useLayoutEffect, useRef, useCallback, Icon, IconButton, Button, fmt, cls } from '@os/ui';
import { api, connectEvents } from './api.js';
import { bus } from './bus.js';
import { apps } from './apps.js';
import { createWindowManager, CLEARINGS } from './wm.js';
import { contextMenu, toast } from './dialogs.js';
import { settings, session, applyTheme, loadPrefs } from './state.js';
import { mountWallpaper } from './wallpaper.js';
import { showLock } from './auth-ui.js';
import { Palette } from './palette.js';
import { Canopy } from './shell-canopy.js';
import { useNow, useOutside, useSettings, useWindows } from './shell-common.js';
import { Dock } from './shell-dock.js';
import { Launcher } from './shell-launcher.js';
import { shellPrefs } from './shell-prefs.js';
import { QuickSettings } from './shell-quick.js';
import { recents } from './shell-recent.js';
import { ShortcutSheet } from './shell-shortcuts.js';
import { sound, actedWithin } from './shell-sound.js';
import { isPhone, isTouch } from './device.js';
import { Tour, startTour } from './shell-tour.js';

/** The server's welcome message speaks of a keyboard; a finger has a magnifier. */
const words = (text) => (isTouch() ? String(text).replace('Press Ctrl+K to search everything', 'Tap the magnifier to search everything') : text);

export async function startShell(root) {
  await Promise.all([settings.load(), shellPrefs.load(), recents.load(), apps.load()]);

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
  // On a phone the open app gets the whole screen; the dock belongs to the home screen.
  wm.onChange(() => desktop.classList.toggle('app-open', wm.all().some((w) => !w.minimized && w.clearing === wm.clearing())));
  connectEvents();

  let locked = false;
  /** Takes the desktop off the screen, including what hiding it does not reach. */
  const conceal = () => {
    bus.emit('shell:close');
    bus.emit('shell:conceal'); // apps stop whatever would go on showing or saying private things
    desktop.classList.add('hidden');
    document.body.classList.add('locked'); // dialogs, menus and toasts live outside the desktop
    // So do a full-screen or floating video, and the system's media controls.
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    if (document.pictureInPictureElement) document.exitPictureInPicture().catch(() => {});
    if (navigator.mediaSession) navigator.mediaSession.metadata = null;
  };
  // Unsaved text can hold a reload up with a "leave page?" prompt, so the desktop goes first.
  const leave = () => { conceal(); location.reload(); };
  const lock = async () => {
    if (locked) return;
    locked = true;
    const typingIn = document.activeElement;
    sound('lock');
    conceal();
    await shellPrefs.flush();
    await api.post('/api/auth/lock').catch(() => {});
    showLock(root, session.user, {
      onUnlock: () => {
        locked = false;
        desktop.classList.remove('hidden');
        document.body.classList.remove('locked');
        bus.emit('unlocked');
        if (wm.top()) wm.focus(wm.top());
        // Alt+L while typing: the keyboard returns to that very field.
        if (wm.top()?.el.contains(typingIn)) typingIn.focus({ preventScroll: true });
      },
    });
  };
  const logout = async () => {
    conceal();
    await shellPrefs.flush();
    await api.post('/api/auth/logout').catch(() => {});
    location.reload();
  };
  // "Auto" theme follows the system while the page is open.
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
    if (settings.get('theme') !== 'auto') return;
    applyTheme(settings.get());
    bus.emit('settings:changed', settings.get());
  });
  bus.on('auth:locked', lock);
  bus.on('session-locked', lock);
  bus.on('session-ended', leave);
  bus.on('auth:required', leave);
  bus.on('shell:lock', lock);
  bus.on('shell:logout', logout);
  bus.on('notify', (ev) => {
    const n = ev.notification;
    // No shell chime for what you just did in the app you are using: that app gives its own feedback.
    if (!(n.app && wm.top()?.appId === n.app && actedWithin(1500))) sound('notify');
    toast(words(n.body), { title: n.title, action: n.app ? 'Open' : undefined, onAction: () => apps.open(n.app, n.args || {}), duration: 6000 });
  });

  render(html`<${Chrome} wm=${wm} lock=${lock} logout=${logout} />`, root.querySelector('.chrome'));
  // The Field Guide watches from sign-in, so Canopy, shortcuts, lock, Terminal and the like count with it closed.
  if (apps.get('guide')) loadPrefs('guide').then(() => import('/apps/guide/tracker.js')).then((t) => t.start()).catch((e) => console.warn(e.message));

  layer.addEventListener('contextmenu', (e) => { if (e.target === layer) desktopMenu(e); });
  root.querySelector('.desktop-surface').addEventListener('contextmenu', desktopMenu);
  function desktopMenu(e) {
    contextMenu(e, [
      { label: 'Search everything', icon: 'search', hint: 'Ctrl+K', onClick: () => bus.emit('shell:palette') },
      { label: 'All apps', icon: 'grid-2x2', hint: 'Alt+A', onClick: () => bus.emit('shell:launcher') },
      { label: 'Canopy view', icon: 'layers', hint: 'Alt+E', onClick: () => bus.emit('shell:canopy') },
      { label: 'Show desktop', icon: 'monitor', hint: 'Alt+D', onClick: () => wm.minimizeAll() },
      'separator',
      { label: 'Change appearance', icon: 'sun', onClick: () => (apps.get('settings') ? apps.open('settings', { section: 'appearance' }) : bus.emit('shell:quick')) },
      { label: 'Lock screen', icon: 'lock', hint: 'Alt+L', onClick: lock },
    ]);
  }

  const mac = /mac/i.test(navigator.platform);
  /** Alt shortcuts; returns false for keys the shell does not use. */
  const altShortcut = (e) => {
    const win = wm.top();
    const digit = /^(?:Digit|Numpad)([1-4])$/.exec(e.code)?.[1];
    if (digit) {
      if (!e.shiftKey) wm.switchClearing(Number(digit));
      else if (win) wm.send(win, Number(digit));
      return true;
    }
    const actions = {
      KeyA: () => bus.emit('shell:launcher'),
      KeyE: () => bus.emit('shell:canopy'),
      KeyD: () => wm.minimizeAll(),
      Backquote: () => wm.cycle(),
      KeyW: () => win && wm.close(win),
      KeyM: () => win && wm.minimize(win),
      ArrowUp: () => win && wm.toggleMaximize(win),
      ArrowDown: () => win && wm.snap(win, null),
      ArrowLeft: () => win && wm.snap(win, 'left'),
      ArrowRight: () => win && wm.snap(win, 'right'),
    };
    // On a Mac, Option+arrows moves by word in text fields.
    if (!actions[e.code] || (mac && e.code.startsWith('Arrow') && e.target.closest?.('input, textarea, [contenteditable]'))) return false;
    actions[e.code]();
    return true;
  };

  addEventListener('keydown', (e) => {
    if (locked || e.defaultPrevented) return;
    const mod = e.ctrlKey || e.metaKey;
    const key = e.key.toLowerCase();
    const dialog = !!document.querySelector('.modal-back');
    if (mod && !e.altKey && key === 'k') { e.preventDefault(); if (!dialog) bus.emit('shell:palette'); }
    else if (mod && !e.altKey && (key === '/' || key === '?')) { e.preventDefault(); if (!dialog) bus.emit('shell:shortcuts'); }
    else if (mod && !e.altKey && key === 's') e.preventDefault();
    else if (e.altKey && !mod) {
      if (e.code === 'KeyL') lock();
      else if (dialog || !altShortcut(e)) return;
      e.preventDefault();
    }
  });
  // Dropping a file outside an app must not navigate away from the OS.
  addEventListener('dragover', (e) => e.preventDefault());
  addEventListener('drop', (e) => e.preventDefault());

  const restored = restoreSession(wm, layer);
  if (!shellPrefs.get('tourSeen')) setTimeout(() => !shellPrefs.get('tourSeen') && !locked && !wm.all().length && startTour(), 500);
  await restored;
}

/** Open windows come back after a reload, where the person left them, each in its clearing. */
async function restoreSession(wm, layer) {
  // Never pull the keyboard away from something the person is already using.
  const focusTop = () => {
    const a = document.activeElement;
    if (!a || a === document.body || layer.contains(a)) wm.focusTop();
  };
  wm.setClearing(shellPrefs.get('clearing', 1));
  const loading = [];
  const singles = new Set();
  for (const w of shellPrefs.get('windows', [])) {
    const app = apps.get(w.appId);
    if (!app || singles.has(w.appId)) continue;
    if (app.single !== false) singles.add(w.appId);
    // apps.open creates the window before it first waits, so stacking order is kept while apps load side by side.
    loading.push(apps.open(w.appId, w.args || {}, {
      rect: w.rect, maximized: !!w.maximized, snapped: w.snapped || null, minimized: !!w.minimized, clearing: w.clearing || 1, background: true,
    }));
  }
  focusTop();

  let timer = null;
  const snapshot = () => {
    clearTimeout(timer);
    timer = null;
    const running = new Map(apps.running().map((r) => [r.windowId, r]));
    const before = shellPrefs.get('windows', []);
    // A phone's full-screen size must not become the window size on a computer.
    const rectOf = (w) => (isPhone() ? before.find((b) => b.appId === w.appId)?.rect : w.rect);
    shellPrefs.set('windows', wm.all().sort((a, b) => a.z - b.z).map((w) => ({
      appId: w.appId, args: running.get(w.id)?.args || {}, rect: rectOf(w), maximized: w.maximized, snapped: w.snapped, minimized: w.minimized, clearing: w.clearing,
    })));
    shellPrefs.set('clearing', wm.clearing());
  };
  const save = () => {
    clearTimeout(timer);
    timer = setTimeout(snapshot, 300);
  };
  wm.onChange(save);
  bus.on('session:changed', save);
  addEventListener('pagehide', () => {
    if (timer !== null) snapshot();
    shellPrefs.flush();
  });

  await Promise.all(loading);
  focusTop();
}

function Chrome({ wm, lock, logout }) {
  // 'launcher' | 'palette' | 'canopy' | 'shortcuts' | 'quick' | 'notifications'
  const [panel, setPanel] = useState(null);
  const [manifests, setManifests] = useState(apps.list());
  const panelNow = useRef(null);
  const returnTo = useRef(null);

  const show = useCallback((next) => {
    const was = panelNow.current;
    if (next === was) return;
    if (!was) returnTo.current = document.activeElement;
    panelNow.current = next;
    setPanel(next);
    if (next) return;
    // Put the keyboard back where it was, unless something else has taken it.
    setTimeout(() => {
      const el = returnTo.current;
      if (panelNow.current || (document.activeElement && document.activeElement !== document.body)) return;
      if (el?.isConnected && el !== document.body && !el.closest('.chrome, .hidden, .elsewhere')) el.focus({ preventScroll: true });
      else wm.focusTop();
    });
  }, []);
  const toggle = useCallback((name) => show(panelNow.current === name ? null : name), []);
  const close = useCallback(() => show(null), []);

  useLayoutEffect(() => {
    const offs = [
      bus.on('apps', () => setManifests(apps.list())),
      ...['palette', 'launcher', 'canopy', 'shortcuts'].map((name) => bus.on('shell:' + name, () => toggle(name))),
      bus.on('shell:quick', () => show('quick')),
      bus.on('shell:tour', close),
      bus.on('shell:close', close),
    ];
    const onKey = (e) => {
      if (e.key !== 'Escape' || e.defaultPrevented || !panelNow.current) return;
      e.preventDefault();
      close();
    };
    addEventListener('keydown', onKey);
    return () => { offs.forEach((off) => off()); removeEventListener('keydown', onKey); };
  }, []);

  return html`
    <${TopBar} wm=${wm} panel=${panel} show=${show} toggle=${toggle} close=${close} lock=${lock} logout=${logout} />
    <${Dock} wm=${wm} manifests=${manifests} openLauncher=${() => toggle('launcher')} />
    ${panel === 'launcher' && html`<${Launcher} manifests=${manifests} close=${close} />`}
    ${panel === 'palette' && html`<${Palette} close=${close} />`}
    ${panel === 'canopy' && html`<${Canopy} wm=${wm} close=${close} />`}
    ${panel === 'shortcuts' && html`<${ShortcutSheet} close=${close} />`}
    <${Tour} covered=${panel !== null} />
  `;
}

function TopBar({ wm, panel, show, toggle, close, lock, logout }) {
  const now = useNow(5000);
  useSettings(); // the clock follows the 12/24-hour setting
  const windows = useWindows(wm);
  const [notes, setNotes] = useState([]);
  const load = () => api.get('/api/notifications').then(setNotes).catch(() => {});
  useLayoutEffect(() => {
    load();
    const offs = [bus.on('notifications', load), bus.on('unlocked', load)];
    return () => offs.forEach((off) => off());
  }, []);
  const unread = notes.filter((n) => !n.read).length;
  const focused = windows.find((w) => w.el.classList.contains('focused'));
  const current = wm.clearing();
  const user = session.user;

  const menu = (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    const light = document.documentElement.dataset.theme === 'light';
    contextMenu({ x: r.left, y: r.bottom + 4 }, [
      { label: 'All apps', icon: 'grid-2x2', hint: 'Alt+A', onClick: () => show('launcher') },
      { label: 'Search everything', icon: 'search', hint: 'Ctrl+K', onClick: () => show('palette') },
      { label: 'Canopy view', icon: 'layers', hint: 'Alt+E', onClick: () => show('canopy') },
      { label: 'Show desktop', icon: 'monitor', hint: 'Alt+D', onClick: () => wm.minimizeAll() },
      'separator',
      { label: 'Settings', icon: 'settings', onClick: () => (apps.get('settings') ? apps.open('settings') : show('quick')) },
      { label: light ? 'Dusk theme' : 'Mist theme', icon: light ? 'moon' : 'sun', onClick: () => settings.set('theme', light ? 'dark' : 'light').catch((err) => toast(err.message)) },
      { label: isTouch() ? 'Touch moves' : 'Keyboard shortcuts', icon: 'info', hint: 'Ctrl+/', onClick: () => show('shortcuts') },
      { label: 'Welcome tour', icon: 'compass', onClick: startTour },
      'separator',
      { label: 'Lock screen', icon: 'lock', hint: 'Alt+L', onClick: lock },
      { label: 'Sign out', icon: 'log-out', onClick: logout },
    ]);
  };

  const clearingMenu = (e, n) => {
    const win = wm.top();
    contextMenu(e, [
      { label: `Go to Clearing ${n}`, icon: 'arrow-right', hint: `Alt+${n}`, disabled: n === current, onClick: () => wm.switchClearing(n) },
      { label: 'Move focused window here', icon: 'move', hint: `Alt+Shift+${n}`, disabled: !win || win.clearing === n, onClick: () => wm.send(win, n) },
    ]);
  };

  return html`<header class="topbar">
    <button type="button" class="topbar-brand" title="Understory menu" onClick=${menu}><img src="/favicon.svg" alt="" width="18" height="18" /> <span>Understory</span></button>
    <div class="clearings" role="group" aria-label="Clearings">
      ${CLEARINGS.map((n) => {
        const count = windows.filter((w) => w.clearing === n).length;
        return html`<button type="button" key=${n} class=${cls('clearing', n === current && 'active', count > 0 && 'occupied')} data-clearing=${n}
          aria-label=${`Clearing ${n}`} aria-current=${n === current ? 'true' : undefined} title=${`Clearing ${n} (Alt+${n})${count ? `, ${count} window${count > 1 ? 's' : ''}` : ''}`}
          onClick=${() => { if (panel === 'canopy') close(); wm.switchClearing(n); }} onContextMenu=${(e) => clearingMenu(e, n)}>${n}</button>`;
      })}
    </div>
    <${IconButton} class="topbar-canopy" icon="layers" title="Canopy view (Alt+E)" size=${16} active=${panel === 'canopy'} onClick=${() => toggle('canopy')} />
    <span class="topbar-app ellipsis">${focused ? focused.title : ''}</span>
    <button type="button" class="topbar-clock" title=${apps.get('calendar') ? 'Open calendar' : 'Today'} onClick=${() => (apps.get('calendar') ? apps.open('calendar')
      : toast(new Date().toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })))}><span class="topbar-date">${fmt.shortDate(now)}  ·  </span>${fmt.time(now)}</button>
    <div class="spacer"></div>
    <button type="button" class="topbar-search" aria-label="Search" title="Forage (Ctrl+K)" onClick=${() => show('palette')}><${Icon} name="search" size=${13} /> <span>Search</span> <kbd>Ctrl K</kbd></button>
    <${IconButton} class="topbar-quick" icon="sliders-horizontal" title="Quick settings" size=${16} active=${panel === 'quick'} onClick=${() => toggle('quick')} />
    <span class="topbar-bell">
      <${IconButton} icon="bell" title=${`Notifications${unread ? `, ${unread} unread` : ''}`} size=${16} active=${panel === 'notifications'} onClick=${() => toggle('notifications')} />
      ${unread > 0 && html`<span class="badge">${unread}</span>`}
    </span>
    <button type="button" class="avatar" style=${`background:${user.color}`} title=${user.displayName} aria-label="Account menu" onClick=${menu}>${user.displayName[0].toUpperCase()}</button>
    ${panel === 'notifications' && html`<${Notifications} notes=${notes} close=${close} />`}
    ${panel === 'quick' && html`<${QuickSettings} close=${close} />`}
  </header>`;
}

function Notifications({ notes, close }) {
  const ref = useRef();
  useOutside(ref, close, '.topbar-bell');
  const open = async (n) => {
    await api.post('/api/notifications/read', { id: n.id });
    if (n.app && apps.get(n.app)) { close(); apps.open(n.app, n.args || {}); }
  };
  return html`<aside class="notif-panel" ref=${ref} aria-label="Notifications">
    <div class="row"><h3 class="grow">Notifications</h3>
      <${Button} small onClick=${() => api.post('/api/notifications/read')} disabled=${!notes.some((n) => !n.read)}>Mark all read<//>
      <${Button} small onClick=${() => api.del('/api/notifications')} disabled=${!notes.length}>Clear all<//></div>
    <div class="notif-list">
      ${!notes.length && html`<p class="muted">Nothing new. Reminders and messages appear here.</p>`}
      ${notes.map((n) => html`<div class=${cls('notif', !n.read && 'unread')} key=${n.id}>
        <button type="button" class="notif-main" onClick=${() => open(n)}><strong>${n.title}</strong><span>${words(n.body)}</span><small class="muted">${fmt.ago(n.createdAt)}</small></button>
        <${IconButton} icon="x" title="Remove notification" size=${13} onClick=${() => api.del(`/api/notifications/${n.id}`)} />
      </div>`)}
    </div>
  </aside>`;
}
