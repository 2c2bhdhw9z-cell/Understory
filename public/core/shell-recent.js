/** What Forage shows while its box is empty: recent searches and recently opened things, stored per user. */
import { api } from './api.js';
import { fs } from './data.js';
import { loadPrefs, prefsFor } from './state.js';

const prefs = prefsFor('forage');
const MAX_ITEMS = 12;
const MAX_SEARCHES = 6;

function remember(item) {
  const list = [item, ...recents.items().filter((x) => x.key !== item.key)];
  prefs.set('items', list.sort((a, b) => b.at - a.at).slice(0, MAX_ITEMS));
}

export const recents = {
  load: () => loadPrefs('forage'),
  items: () => prefs.get('items', []),
  searches: () => prefs.get('searches', []),

  addSearch(query) {
    const q = query.trim();
    if (!q) return;
    prefs.set('searches', [q, ...recents.searches().filter((s) => s.toLowerCase() !== q.toLowerCase())].slice(0, MAX_SEARCHES));
  },

  clear() {
    prefs.set('items', []);
    prefs.set('searches', []);
  },

  /** Records what was opened: a file, a document, or just an app. */
  async opened(app, args = {}) {
    const at = Date.now();
    try {
      const path = args.select || args.path;
      const collection = args.collection || (app.collections?.length === 1 ? app.collections[0].name : null);
      if (typeof path === 'string' && path !== '/') {
        const file = await fs.stat(path);
        remember({ key: 'file:' + file.id, kind: 'file', id: file.id, at });
      } else if (args.id && collection) {
        remember({ key: `doc:${collection}:${args.id}`, kind: 'doc', app: app.id, collection, id: args.id, at });
      } else remember({ key: 'app:' + app.id, kind: 'app', app: app.id, at });
    } catch {
      // The target does not exist (yet); nothing worth remembering.
    }
  },

  /** The recent items that still exist, newest first, with their current names. */
  async resolve(findApp) {
    const items = recents.items();
    const wanted = [...new Set(items.filter((i) => i.kind === 'doc').map((i) => i.collection))];
    const [files, ...lists] = await Promise.all([
      items.some((i) => i.kind === 'file') ? fs.all() : [],
      ...wanted.map((c) => api.get(`/api/db/${encodeURIComponent(c)}`)),
    ]);
    return items.map((item) => {
      if (item.kind === 'app') {
        const app = findApp(item.app);
        return app && !app.hidden ? { ...item, appInfo: app, title: app.name } : null;
      }
      if (item.kind === 'file') {
        const file = files.find((f) => f.id === item.id);
        return file ? { ...item, file, title: file.name } : null;
      }
      const app = findApp(item.app);
      const doc = lists[wanted.indexOf(item.collection)]?.find((d) => d.id === item.id);
      const spec = app?.collections?.find((c) => c.name === item.collection);
      if (!app || !doc || doc.trashed) return null;
      return { ...item, appInfo: app, label: spec?.label || app.name, title: String(doc[spec?.title || 'title'] || '') || '(untitled)' };
    }).filter(Boolean);
  },
};
