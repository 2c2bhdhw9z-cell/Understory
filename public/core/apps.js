/** App registry and launching. Apps are loaded on demand, so a broken app only breaks its own window. */
import { escapeHtml, iconSvg } from '@os/ui';
import { api } from './api.js';
import { bus } from './bus.js';
import { paths } from './data.js';
import { toast } from './dialogs.js';
import { createContext } from './sdk.js';
import { loadPrefs } from './state.js';
import { recents } from './shell-recent.js';

let manifests = [];
let wm = null;
const running = new Map(); // window id -> { app, ctx, args }

export const apps = {
  async load() {
    manifests = await api.get('/api/apps');
    bus.emit('apps');
    return manifests;
  },
  list: () => manifests,
  get: (id) => manifests.find((a) => a.id === id),
  iconUrl: (app) => `/apps/${app.id}/${app.icon || 'icon.svg'}`,
  use(manager) { wm = manager; },
  running: () => [...running.entries()].map(([windowId, r]) => ({ windowId, appId: r.app.id, args: r.args })),

  /** Apps that declare the extension in manifest.opens. */
  openersFor(path) {
    const ext = paths.extname(path);
    return manifests.filter((a) => (a.opens || []).includes(ext)).sort((a, b) => (a.openPriority ?? 50) - (b.openPriority ?? 50));
  },

  openPath(path, { isDir = false } = {}) {
    if (isDir) return apps.open('files', { path });
    const [app] = apps.openersFor(path);
    if (app) return apps.open(app.id, { path });
    return apps.open('files', { path: paths.dirname(path), select: path });
  },

  /**
   * Opens a window, or focuses the existing one of a single-window app (switching to its clearing).
   * windowState is for session restore: { rect, maximized, snapped, minimized, clearing, background }.
   */
  async open(id, args = {}, windowState = {}) {
    const app = apps.get(id) || (await apps.load()).find((a) => a.id === id);
    if (!app) { toast(`The app “${id}” is not installed.`); return null; }
    if (!windowState.background) {
      recents.opened(app, args);
      bus.emit('apps:wanted', { appId: id }); // asked for by the person, not restored
    }
    if (app.single !== false) {
      const existing = wm.all().find((w) => w.appId === id);
      if (existing) {
        if (!windowState.background) wm.focus(existing);
        const r = running.get(existing.id);
        if (r && Object.keys(args).length) { r.args = args; r.ctx._deliver(args); }
        return existing;
      }
    }
    const size = app.window || {};
    const win = wm.open({
      appId: id, title: app.name, iconUrl: apps.iconUrl(app),
      width: size.width, height: size.height, minWidth: size.minWidth, minHeight: size.minHeight, ...windowState,
    });
    const ctx = createContext({ app, win, wm, args });
    running.set(win.id, { app, ctx, args });
    win.cleanups.add(() => { running.delete(win.id); ctx._dispose(); bus.emit('apps:closed', { appId: id }); });
    bus.emit('apps:opened', { appId: id });
    const root = document.createElement('div');
    root.className = 'app-root';
    win.body.innerHTML = '<div class="app-loading">Loading…</div>';
    try {
      await loadPrefs(id);
      const mod = await import(`/apps/${id}/${app.entry || 'app.js'}`);
      if (!running.has(win.id)) return win;
      win.body.innerHTML = '';
      win.body.append(root);
      const cleanup = await mod.default(root, ctx);
      if (typeof cleanup === 'function') {
        if (running.has(win.id)) win.cleanups.add(cleanup);
        else cleanup(); // the window was closed while the app was still starting
      }
    } catch (e) {
      console.error(e);
      win.body.innerHTML = `<div class="empty">${iconSvg('alert-triangle', 34)}<h3>${escapeHtml(app.name)} could not start</h3><div>${escapeHtml(e.message)}</div></div>`;
    }
    return win;
  },

  /** Remembers the args that should reopen a window after a reload. */
  setArgs(windowId, args) {
    const r = running.get(windowId);
    if (r) { r.args = args; bus.emit('session:changed'); }
  },
};
