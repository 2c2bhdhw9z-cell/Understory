import { HttpError, id } from './util.js';

const DEFAULT_SETTINGS = { theme: 'dark', accent: 'moss', wallpaper: 'forest', garden: true, sounds: true, clock24: true };
// Far outside these, stepping a repeating reminder forward would freeze the server for everyone.
const MIN_TIME = Date.UTC(1900, 0, 1);
const MAX_TIME = Date.UTC(9999, 0, 1);

/** app and args only say what to open; anything bigger than that is dropped. */
const target = (app, args) => ({
  app: typeof app === 'string' && /^[a-z0-9_-]{1,48}$/i.test(app) ? app : null,
  args: args && typeof args === 'object' && JSON.stringify(args).length <= 4096 ? args : null,
});

/** Settings, per-app preferences, notifications, reminders and the activity log. */
export class System {
  constructor(store, events, auth) {
    this.store = store;
    this.events = events;
    this.auth = auth;
  }

  settings(uid) { return { ...DEFAULT_SETTINGS, ...this.store.read(`u/${uid}/settings.json`, {}) }; }

  setSettings(uid, patch, meta = {}) {
    if (!patch || typeof patch !== 'object' || Array.isArray(patch)) throw new HttpError(400, 'Expected an object.');
    const next = { ...this.store.read(`u/${uid}/settings.json`, {}), ...patch };
    this.store.write(`u/${uid}/settings.json`, next);
    this.events.emit(uid, 'settings', { settings: this.settings(uid) }, meta);
    return this.settings(uid);
  }

  prefsFile(uid, app) {
    if (!/^[a-z0-9_-]{1,48}$/i.test(app)) throw new HttpError(400, 'Bad app id.');
    return `u/${uid}/prefs/${app}.json`;
  }
  prefs(uid, app) { return this.store.read(this.prefsFile(uid, app), {}); }
  setPrefs(uid, app, value) {
    this.store.write(this.prefsFile(uid, app), value ?? {});
    return value;
  }

  notifications(uid) { return this.store.read(`u/${uid}/notifications.json`, []); }
  saveNotifications(uid, list) {
    this.store.write(`u/${uid}/notifications.json`, list.slice(0, 200));
    this.events.emit(uid, 'notifications', {});
  }

  notify(uid, { title, body = '', app = null, args = null }) {
    if (!title) throw new HttpError(400, 'A notification needs a title.');
    const n = { id: id(), title: String(title).slice(0, 140), body: String(body).slice(0, 600), ...target(app, args), createdAt: Date.now(), read: false };
    this.saveNotifications(uid, [n, ...this.notifications(uid)]);
    this.events.emit(uid, 'notify', { notification: n });
    return n;
  }

  markRead(uid, nid) {
    this.saveNotifications(uid, this.notifications(uid).map((n) => (!nid || n.id === nid ? { ...n, read: true } : n)));
  }

  removeNotification(uid, nid) {
    this.saveNotifications(uid, nid ? this.notifications(uid).filter((n) => n.id !== nid) : []);
  }

  reminders(uid) { return this.store.read(`u/${uid}/reminders.json`, {}); }

  setReminder(uid, rid, r) {
    if (!/^[\w.:-]{1,100}$/.test(rid) || rid === '__proto__') throw new HttpError(400, 'Bad reminder id.');
    const at = Number(r?.at);
    if (!Number.isFinite(at) || at < MIN_TIME || at > MAX_TIME) throw new HttpError(400, 'A reminder needs a time.');
    const repeat = ['daily', 'weekly', 'monthly', 'yearly'].includes(r.repeat) ? r.repeat : null;
    const item = { id: rid, at, repeat, title: String(r.title || 'Reminder').slice(0, 140), body: String(r.body || '').slice(0, 600), ...target(r.app, r.args) };
    this.reminders(uid)[rid] = item;
    this.store.write(`u/${uid}/reminders.json`, this.reminders(uid));
    return item;
  }

  removeReminder(uid, rid) {
    delete this.reminders(uid)[rid];
    this.store.write(`u/${uid}/reminders.json`, this.reminders(uid));
  }

  static advance(at, repeat) {
    const d = new Date(at);
    if (repeat === 'daily') d.setDate(d.getDate() + 1);
    else if (repeat === 'weekly') d.setDate(d.getDate() + 7);
    else if (repeat === 'monthly') d.setMonth(d.getMonth() + 1);
    else d.setFullYear(d.getFullYear() + 1);
    return d.getTime();
  }

  tick(now = Date.now()) {
    for (const uid of Object.keys(this.auth.users())) {
      for (const r of Object.values(this.reminders(uid))) {
        if (r.at > now) continue;
        // One person's broken reminder must never hold up anyone else's.
        try {
          this.notify(uid, r);
          if (r.repeat) {
            let next = Math.max(r.at, MIN_TIME);
            while (next <= now) next = System.advance(next, r.repeat);
            this.setReminder(uid, r.id, { ...r, at: next });
          } else this.removeReminder(uid, r.id);
        } catch (e) {
          console.error(e);
          this.removeReminder(uid, r.id);
        }
      }
    }
  }

  activity(uid) { return this.store.read(`u/${uid}/activity.json`, []); }

  /** Newest first. Repeated edits of one item within 10 minutes collapse into one entry. */
  log(uid, entry) {
    const list = this.activity(uid);
    const t = Date.now();
    const prev = list.findIndex((e) => e.ref === entry.ref && e.action === entry.action && t - e.at < 600_000);
    if (prev >= 0) list.splice(prev, 1);
    list.unshift({ at: t, ...entry });
    if (list.length > 2000) list.length = 2000;
    this.store.write(`u/${uid}/activity.json`, list);
  }
}
