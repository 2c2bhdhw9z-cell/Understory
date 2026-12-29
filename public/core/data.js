import { api, request } from './api.js';
import { bus } from './bus.js';

const enc = encodeURIComponent;

/** Client for one server collection. Changes are published to every subscriber in every tab. */
export function collection(name, origin = null) {
  const base = `/api/db/${enc(name)}`;
  const publish = (action, doc) => { bus.emit('db:' + name, { collection: name, action, id: doc.id, doc, origin }); return doc; };
  return {
    list: () => api.get(base),
    get: (id) => api.get(`${base}/${enc(id)}`),
    create: async (data) => publish('create', await api.post(base, data)),
    update: async (id, patch) => publish('update', await api.patch(`${base}/${enc(id)}`, patch)),
    put: async (id, data) => publish('update', await api.put(`${base}/${enc(id)}`, data)),
    remove: async (id) => publish('delete', await api.del(`${base}/${enc(id)}`)),
    subscribe: (fn) => bus.on('db:' + name, fn),
  };
}

/** Applies a collection event to a list of documents. */
export function applyChange(docs, ev) {
  if (!docs) return docs;
  if (ev.action === 'delete') return docs.filter((d) => d.id !== ev.id);
  const i = docs.findIndex((d) => d.id === ev.id);
  if (i < 0) return [...docs, ev.doc];
  if (docs[i].updatedAt > ev.doc.updatedAt) return docs;
  const next = docs.slice();
  next[i] = ev.doc;
  return next;
}

export const paths = {
  join: (...parts) => '/' + parts.join('/').split('/').filter(Boolean).join('/'),
  dirname: (p) => '/' + p.split('/').filter(Boolean).slice(0, -1).join('/'),
  basename: (p) => p.split('/').filter(Boolean).pop() || '',
  extname: (p) => { const b = paths.basename(p); const i = b.lastIndexOf('.'); return i > 0 ? b.slice(i).toLowerCase() : ''; },
};

const rawUrl = (path, { download = false } = {}) => `/api/fs/raw?path=${enc(path)}${download ? '&download=1' : ''}`;

export const fs = {
  list: (path = '/') => api.get(`/api/fs/list?path=${enc(path)}`),
  all: () => api.get('/api/fs/all'),
  stat: (path) => api.get(`/api/fs/stat?path=${enc(path)}`),
  statId: (id) => api.get(`/api/fs/stat?id=${enc(id)}`),
  // Lists the folder instead of stat-ing the path: asking for a missing file logs a 404 in the browser console.
  exists: async (path) => {
    const clean = path.replace(/\/+$/, '');
    if (!clean) return true;
    const cut = clean.lastIndexOf('/');
    try { return (await fs.list(clean.slice(0, cut) || '/')).some((e) => e.name === clean.slice(cut + 1)); }
    catch (e) { if (e.status === 404 || e.status === 400) return false; throw e; }
  },
  url: rawUrl,
  readText: async (path) => (await request('GET', rawUrl(path))).text(),
  readBlob: async (path) => (await request('GET', rawUrl(path))).blob(),
  readBytes: async (path) => new Uint8Array(await (await request('GET', rawUrl(path))).arrayBuffer()),
  /** data: string, Blob, ArrayBuffer or typed array. Missing parent folders are created. */
  write: async (path, data, { overwrite = true, snapshot = false } = {}) =>
    (await request('PUT', `/api/fs/write?path=${enc(path)}&overwrite=${overwrite ? 1 : 0}&snapshot=${snapshot ? 1 : 0}`, { body: data })).json(),
  mkdir: (path, { exclusive = false } = {}) => api.post('/api/fs/mkdir', { path, exclusive }),
  move: (from, to) => api.post('/api/fs/move', { from, to }),
  copy: (from, to) => api.post('/api/fs/copy', { from, to }),
  trash: (path) => api.post('/api/fs/trash', { path }),
  listTrash: () => api.get('/api/fs/trash'),
  restore: (id) => api.post('/api/fs/restore', { id }),
  purge: (id) => api.post('/api/fs/purge', { id }),
  emptyTrash: () => api.post('/api/fs/empty-trash'),
  star: (path, starred) => api.post('/api/fs/star', { path, starred }),
  versions: (path) => api.get(`/api/fs/versions?path=${enc(path)}`),
  readVersion: async (path, v) => (await request('GET', `/api/fs/version?path=${enc(path)}&v=${enc(v)}`)).text(),
  restoreVersion: (path, v) => api.post('/api/fs/version/restore', { path, v }),
  usage: () => api.get('/api/fs/usage'),
  /** fn({action: 'create'|'update'|'move'|'delete'|'restore'|'purge', file}) */
  subscribe: (fn) => bus.on('fs', fn),
};
