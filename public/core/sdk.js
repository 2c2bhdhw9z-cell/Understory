/** The context object every app receives. Documented in docs/SDK.md. */
import { api } from './api.js';
import { bus } from './bus.js';
import { collection, fs, paths } from './data.js';
import { toast, confirm, alert, prompt, modal, contextMenu, filePicker } from './dialogs.js';
import { apps } from './apps.js';
import { settings, prefsFor, session } from './state.js';

export function createContext({ app, win, wm, args }) {
  const disposers = new Set();
  const argListeners = new Set();
  const track = (off) => { disposers.add(off); return () => { disposers.delete(off); off(); }; };
  const shortcuts = new Map();

  const comboOf = (e) => [
    (e.ctrlKey || e.metaKey) && 'ctrl', e.altKey && 'alt', e.shiftKey && 'shift',
    e.key === ' ' ? 'space' : e.key.toLowerCase(),
  ].filter(Boolean).join('+');

  const onKey = (e) => {
    const fn = shortcuts.get(comboOf(e));
    if (fn && fn(e) !== false) { e.preventDefault(); e.stopPropagation(); }
  };
  win.el.addEventListener('keydown', onKey);

  const ctx = {
    appId: app.id,
    manifest: app,
    args,
    user: session.user,
    fs: { ...fs, subscribe: (fn) => track(fs.subscribe(fn)) },
    paths,
    api,
    db(name) {
      const c = collection(name, win.id);
      return { ...c, subscribe: (fn) => track(c.subscribe(fn)) };
    },
    prefs: prefsFor(app.id),
    settings,
    toast,
    confirm,
    alert,
    prompt,
    modal,
    contextMenu,
    pickFile: (opts) => filePicker({ ...opts, mode: 'open' }),
    saveFile: (opts) => filePicker({ ...opts, mode: 'save' }),
    pickFolder: (opts) => filePicker({ ...opts, mode: 'folder' }),
    openApp: (id, a) => apps.open(id, a),
    openPath: (p, o) => apps.openPath(p, o),
    openersFor: (p) => apps.openersFor(p),
    apps: () => apps.list(),
    setTitle: (t) => wm.setTitle(win, t ? `${t} · ${app.name}` : app.name),
    /** Args that reopen this window in the same place after a reload, e.g. {path}. */
    remember: (a) => apps.setArgs(win.id, a),
    onArgs: (fn) => { argListeners.add(fn); return () => argListeners.delete(fn); },
    /** Server or shell events: 'db:<collection>', 'fs', 'settings', 'notify', ... */
    on: (topic, fn) => track(bus.on(topic, fn)),
    emit: (topic, data) => bus.emit(topic, data),
    /** ctx.shortcut('ctrl+s', fn) works while this window has focus. Return false from fn to let the key through. */
    shortcut: (combo, fn) => { shortcuts.set(combo.toLowerCase(), fn); return () => shortcuts.delete(combo.toLowerCase()); },
    notify: (title, body, extra = {}) => api.post('/api/notifications', { title, body, app: app.id, ...extra }),
    reminders: {
      list: () => api.get('/api/reminders'),
      set: (id, r) => api.put(`/api/reminders/${encodeURIComponent(id)}`, { app: app.id, ...r }),
      remove: (id) => api.del(`/api/reminders/${encodeURIComponent(id)}`),
    },
    window: {
      el: win.el,
      id: win.id,
      close: () => wm.close(win),
      focus: () => wm.focus(win),
      maximize: () => wm.toggleMaximize(win),
      isFocused: () => win.el.classList.contains('focused'),
    },
    /** fn runs before the window closes; return false to keep it open. */
    onClose: (fn) => { win.closeGuards.add(fn); return () => win.closeGuards.delete(fn); },
    /** fn runs after the window is gone: stop timers, audio, listeners. */
    onDispose: (fn) => { disposers.add(fn); },
    _deliver(a) { ctx.args = a; for (const fn of argListeners) fn(a); },
    _dispose() {
      win.el.removeEventListener('keydown', onKey);
      for (const off of disposers) { try { off(); } catch (e) { console.error(e); } }
      disposers.clear();
    },
  };
  return ctx;
}
