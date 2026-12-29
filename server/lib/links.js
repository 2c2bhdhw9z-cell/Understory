/** Roots: links between any two items. A ref is "file:<id>" or "doc:<collection>:<id>". */
import { id } from './util.js';
import { readManifests } from './manifests.js';

export function registerLinks({ route, store, vfs, db, events, publicDir, HttpError }) {
  const read = (uid) => store.read(`u/${uid}/links.json`, []);
  const save = (uid, list) => { store.write(`u/${uid}/links.json`, list); events.emit(uid, 'links', {}); };

  function resolve(uid, ref, manifests) {
    const [kind, a, b] = String(ref).split(':');
    if (kind === 'file') {
      const n = vfs.byId(uid, a);
      if (!n || vfs.isTrashed(uid, n)) return null;
      const info = vfs.info(uid, n);
      return { ref, type: 'file', app: 'files', label: info.type === 'dir' ? 'Folder' : 'File', title: info.name, path: info.path, isDir: info.type === 'dir' };
    }
    if (kind === 'doc' && /^[a-z0-9_-]{1,48}$/i.test(a)) {
      const docs = db.docs(uid, a);
      if (!Object.hasOwn(docs, b) || docs[b].trashed) return null;
      for (const app of manifests) {
        const c = (app.collections || []).find((x) => x.name === a);
        if (c) return { ref, type: 'doc', app: app.id, collection: a, id: b, label: c.label || app.name, title: String(docs[b][c.title || 'title'] || '(untitled)').slice(0, 80) };
      }
    }
    return null;
  }

  /** All links of one item (?ref=) with the other end resolved, or the whole graph. */
  route('GET', '/api/links', (c) => {
    const uid = c.user.id;
    const manifests = readManifests(publicDir);
    const ref = c.query.get('ref');
    if (ref) {
      return read(uid).filter((l) => l.a === ref || l.b === ref)
        .map((l) => { const other = resolve(uid, l.a === ref ? l.b : l.a, manifests); return other && { linkId: l.id, ...other }; })
        .filter(Boolean);
    }
    const nodes = new Map();
    const links = read(uid).filter((l) => {
      for (const end of [l.a, l.b]) if (!nodes.has(end)) nodes.set(end, resolve(uid, end, manifests));
      return nodes.get(l.a) && nodes.get(l.b);
    });
    return { links, nodes: [...nodes.values()].filter(Boolean) };
  });

  route('POST', '/api/links', async (c) => {
    const { a, b } = await c.json();
    const manifests = readManifests(publicDir);
    if (!a || !b || a === b || !resolve(c.user.id, a, manifests) || !resolve(c.user.id, b, manifests)) throw new HttpError(400, 'Both ends must be two existing items.');
    const list = read(c.user.id);
    const found = list.find((l) => (l.a === a && l.b === b) || (l.a === b && l.b === a));
    if (found) return found;
    const link = { id: id(), a, b, createdAt: Date.now() };
    save(c.user.id, [...list, link]);
    return link;
  });

  route('DELETE', '/api/links/:id', (c) => {
    save(c.user.id, read(c.user.id).filter((l) => l.id !== c.params.id));
    return { ok: true };
  });
}
