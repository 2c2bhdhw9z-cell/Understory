import path from 'node:path';
import { HttpError, id, mimeFor, isTextMime } from './util.js';

const MAX_VERSIONS = 40;
const VERSION_GAP = 60_000;
const MAX_DEPTH = 40; // deeper paths only serve to stall the single-threaded server
const DEFAULT_DIRS = ['Documents', 'Pictures', 'Music', 'Projects', 'Downloads'];

/** A per-user virtual file system. Names are unique inside a folder; deleted nodes move to the 'trash' parent. */
export class VFS {
  constructor(store, onChange = () => {}) {
    this.store = store;
    this.onChange = onChange;
  }

  tree(uid) {
    return this.store.read(`u/${uid}/fs.json`, () => {
      const t = Date.now();
      const nodes = { root: { id: 'root', parent: null, name: '', type: 'dir', created: t, modified: t } };
      for (const name of DEFAULT_DIRS) {
        const nid = id();
        nodes[nid] = { id: nid, parent: 'root', name, type: 'dir', created: t, modified: t };
      }
      return { nodes };
    });
  }

  save(uid) { this.store.write(`u/${uid}/fs.json`, this.tree(uid)); }
  blob(uid, nid) { return `u/${uid}/blobs/${nid}`; }

  static normalize(p) {
    const out = [];
    for (const s of String(p || '/').split('/')) {
      if (!s || s === '.') continue;
      if (s === '..') out.pop();
      else out.push(s);
    }
    return '/' + out.join('/');
  }

  static checkName(name) {
    if (!name || name === '.' || name === '..' || name.includes('/') || name.length > 180 || /[\x00-\x1f]/.test(name)) {
      throw new HttpError(400, 'That is not a valid file name.');
    }
    return name;
  }

  static checkDepth(p) {
    if (p.split('/').length - 1 > MAX_DEPTH) throw new HttpError(400, `Folders can only be nested ${MAX_DEPTH} deep.`);
  }

  children(uid, pid) { return Object.values(this.tree(uid).nodes).filter((n) => n.parent === pid); }
  child(uid, pid, name) { return this.children(uid, pid).find((n) => n.name === name); }

  /** Children by parent id, from one pass. Use it wherever many folders are visited, instead of children() for each. */
  index(uid) {
    const map = new Map();
    for (const n of Object.values(this.tree(uid).nodes)) {
      if (!map.has(n.parent)) map.set(n.parent, []);
      map.get(n.parent).push(n);
    }
    return map;
  }

  resolve(uid, p) {
    let node = this.tree(uid).nodes.root;
    for (const seg of VFS.normalize(p).split('/').filter(Boolean)) {
      node = node.type === 'dir' ? this.child(uid, node.id, seg) : null;
      if (!node) return null;
    }
    return node;
  }

  must(uid, p) {
    const n = this.resolve(uid, p);
    if (!n) throw new HttpError(404, `Not found: ${VFS.normalize(p)}`);
    return n;
  }

  byId(uid, nid) {
    const nodes = this.tree(uid).nodes;
    return Object.hasOwn(nodes, nid) ? nodes[nid] : null; // "__proto__" and friends are not files
  }

  pathOf(uid, n) {
    const nodes = this.tree(uid).nodes;
    const parts = [];
    while (n && n.id !== 'root') {
      parts.unshift(n.name);
      n = nodes[n.parent];
    }
    return '/' + parts.join('/');
  }

  isTrashed(uid, n) {
    const nodes = this.tree(uid).nodes;
    while (n) {
      if (n.parent === 'trash') return true;
      n = nodes[n.parent];
    }
    return false;
  }

  info(uid, n, index) {
    const r = {
      id: n.id, name: n.name, type: n.type, size: n.size || 0,
      mime: n.type === 'dir' ? 'inode/directory' : mimeFor(n.name),
      created: n.created, modified: n.modified, starred: !!n.starred, path: this.pathOf(uid, n),
    };
    if (n.type === 'dir') r.items = index ? (index.get(n.id)?.length || 0) : this.children(uid, n.id).length;
    if (n.trashedAt) Object.assign(r, { trashedAt: n.trashedAt, trashedFrom: n.trashedFrom });
    return r;
  }

  uniqueName(uid, pid, name) {
    const taken = new Set(this.children(uid, pid).map((n) => n.name));
    if (!taken.has(name)) return name;
    const ext = path.extname(name);
    const base = ext ? name.slice(0, -ext.length) : name;
    for (let i = 2; ; i++) {
      const candidate = `${base} (${i})${ext}`;
      if (!taken.has(candidate)) return candidate;
    }
  }

  list(uid, p) {
    const dir = this.must(uid, p);
    if (dir.type !== 'dir') throw new HttpError(400, 'Not a folder.');
    const index = this.index(uid);
    const byName = new Intl.Collator(undefined, { numeric: true }).compare;
    return (index.get(dir.id) || [])
      .sort((a, b) => (a.type === b.type ? byName(a.name, b.name) : a.type === 'dir' ? -1 : 1))
      .map((n) => this.info(uid, n, index));
  }

  /** All non-trashed nodes, for search, pickers and the graph. */
  all(uid) {
    const index = this.index(uid);
    return Object.values(this.tree(uid).nodes).filter((n) => n.id !== 'root' && !this.isTrashed(uid, n)).map((n) => this.info(uid, n, index));
  }

  mkdir(uid, p, { recursive = false, exclusive = false } = {}) {
    VFS.checkDepth(VFS.normalize(p));
    const parts = VFS.normalize(p).split('/').filter(Boolean);
    let node = this.tree(uid).nodes.root;
    let created = null;
    parts.forEach((seg, i) => {
      let next = this.child(uid, node.id, seg);
      const last = i === parts.length - 1;
      if (next && next.type !== 'dir') throw new HttpError(409, `${seg} is a file, not a folder.`);
      if (next && last && exclusive) throw new HttpError(409, `A folder called ${seg} already exists.`);
      if (!next) {
        if (!last && !recursive) throw new HttpError(404, 'Parent folder does not exist.');
        VFS.checkName(seg);
        const t = Date.now();
        next = { id: id(), parent: node.id, name: seg, type: 'dir', created: t, modified: t };
        this.tree(uid).nodes[next.id] = next;
        created = next;
      }
      node = next;
    });
    if (created) {
      this.save(uid);
      this.onChange(uid, 'create', this.info(uid, node));
    }
    return this.info(uid, node);
  }

  write(uid, p, data, { overwrite = true, snapshot = false } = {}) {
    const norm = VFS.normalize(p);
    VFS.checkDepth(norm);
    const name = VFS.checkName(path.posix.basename(norm));
    const parentPath = path.posix.dirname(norm);
    let parent = this.resolve(uid, parentPath);
    if (!parent) parent = this.byId(uid, this.mkdir(uid, parentPath, { recursive: true }).id);
    if (parent.type !== 'dir') throw new HttpError(409, 'Parent is not a folder.');
    let node = this.child(uid, parent.id, name);
    const t = Date.now();
    let action = 'update';
    if (node) {
      if (node.type === 'dir') throw new HttpError(409, `A folder called ${name} already exists here.`);
      if (!overwrite) throw new HttpError(409, `A file called ${name} already exists here.`);
      const old = this.store.readBin(this.blob(uid, node.id));
      if (!old.equals(data)) this.snapshot(uid, node, old, snapshot);
    } else {
      node = { id: id(), parent: parent.id, name, type: 'file', created: t };
      this.tree(uid).nodes[node.id] = node;
      action = 'create';
    }
    this.store.writeBin(this.blob(uid, node.id), data);
    node.size = data.length;
    node.modified = t;
    this.save(uid);
    const info = this.info(uid, node);
    this.onChange(uid, action, info);
    return info;
  }

  /** Keeps the previous content as a version: always when forced, otherwise at most one per minute. */
  snapshot(uid, node, old, force) {
    const rel = `u/${uid}/versions/${node.id}/index.json`;
    const list = this.store.read(rel, []);
    const last = list[list.length - 1];
    if (!force && last && Date.now() - last.savedAt < VERSION_GAP) return;
    const v = id(6);
    this.store.writeBin(`u/${uid}/versions/${node.id}/${v}`, old);
    list.push({ v, savedAt: Date.now(), modified: node.modified, size: old.length });
    while (list.length > MAX_VERSIONS) this.store.remove(`u/${uid}/versions/${node.id}/${list.shift().v}`);
    this.store.write(rel, list);
  }

  versions(uid, p) {
    const n = this.must(uid, p);
    return this.store.read(`u/${uid}/versions/${n.id}/index.json`, []).slice().reverse();
  }

  versionData(uid, p, v) {
    const n = this.must(uid, p);
    if (!this.versions(uid, p).some((x) => x.v === v)) throw new HttpError(404, 'No such version.');
    return { node: this.info(uid, n), data: this.store.readBin(`u/${uid}/versions/${n.id}/${v}`) };
  }

  restoreVersion(uid, p, v) {
    const { data } = this.versionData(uid, p, v);
    return this.write(uid, p, data, { snapshot: true });
  }

  read(uid, p) {
    const n = this.must(uid, p);
    if (n.type !== 'file') throw new HttpError(400, 'That is a folder.');
    return { node: this.info(uid, n), data: this.store.readBin(this.blob(uid, n.id)) };
  }

  move(uid, from, to) {
    const n = this.must(uid, from);
    if (n.id === 'root') throw new HttpError(400, 'The root folder cannot be moved.');
    let dest = VFS.normalize(to);
    const existing = this.resolve(uid, dest);
    if (existing && existing.type === 'dir' && existing.id !== n.id) dest = VFS.normalize(`${dest}/${n.name}`);
    VFS.checkDepth(dest);
    const parent = this.must(uid, path.posix.dirname(dest));
    const name = VFS.checkName(path.posix.basename(dest));
    for (let p = parent; p; p = this.byId(uid, p.parent)) {
      if (p.id === n.id) throw new HttpError(400, 'A folder cannot be moved into itself.');
    }
    const clash = this.child(uid, parent.id, name);
    if (clash && clash.id !== n.id) throw new HttpError(409, `${name} already exists in the destination.`);
    n.parent = parent.id;
    n.name = name;
    n.modified = Date.now();
    this.save(uid);
    const info = this.info(uid, n);
    this.onChange(uid, 'move', info);
    return info;
  }

  copy(uid, from, to) {
    const src = this.must(uid, from);
    let dest = VFS.normalize(to);
    const existing = this.resolve(uid, dest);
    if (existing && existing.type === 'dir') dest = VFS.normalize(`${dest}/${src.name}`);
    VFS.checkDepth(dest);
    const parent = this.must(uid, path.posix.dirname(dest));
    for (let p = parent; p; p = this.byId(uid, p.parent)) {
      if (p.id === src.id) throw new HttpError(400, 'A folder cannot be copied into itself.');
    }
    const name = this.uniqueName(uid, parent.id, VFS.checkName(path.posix.basename(dest)));
    const index = this.index(uid); // of the originals only: the copy never lands inside them
    const clone = (node, parentId, newName) => {
      const t = Date.now();
      const copy = { id: id(), parent: parentId, name: newName, type: node.type, created: t, modified: t, size: node.size };
      this.tree(uid).nodes[copy.id] = copy;
      if (node.type === 'file') this.store.writeBin(this.blob(uid, copy.id), this.store.readBin(this.blob(uid, node.id)));
      else for (const c of index.get(node.id) || []) clone(c, copy.id, c.name);
      return copy;
    };
    const copy = clone(src, parent.id, name);
    this.save(uid);
    const info = this.info(uid, copy);
    this.onChange(uid, 'create', info);
    return info;
  }

  trash(uid, p) {
    const n = this.must(uid, p);
    if (n.id === 'root') throw new HttpError(400, 'The root folder cannot be deleted.');
    const info = this.info(uid, n);
    n.trashedFrom = path.posix.dirname(info.path);
    n.trashedAt = Date.now();
    n.parent = 'trash';
    this.save(uid);
    this.onChange(uid, 'delete', info);
    return this.info(uid, n);
  }

  listTrash(uid) {
    return this.children(uid, 'trash').sort((a, b) => b.trashedAt - a.trashedAt).map((n) => this.info(uid, n));
  }

  restore(uid, nid) {
    const n = this.byId(uid, nid);
    if (!n || n.parent !== 'trash') throw new HttpError(404, 'That item is not in the trash.');
    const parent = this.byId(uid, this.mkdir(uid, n.trashedFrom || '/', { recursive: true }).id);
    n.name = this.uniqueName(uid, parent.id, n.name);
    n.parent = parent.id;
    delete n.trashedAt;
    delete n.trashedFrom;
    this.save(uid);
    const info = this.info(uid, n);
    this.onChange(uid, 'restore', info);
    return info;
  }

  /** Removes a node, everything inside it and their stored bytes. The caller saves the tree. */
  drop(uid, node, index) {
    for (const c of index.get(node.id) || []) this.drop(uid, c, index);
    if (node.type === 'file') {
      this.store.remove(this.blob(uid, node.id));
      this.store.remove(`u/${uid}/versions/${node.id}`);
      this.store.cache.delete(`u/${uid}/versions/${node.id}/index.json`);
    }
    delete this.tree(uid).nodes[node.id];
  }

  purge(uid, nid) {
    const n = this.byId(uid, nid);
    if (!n || n.parent !== 'trash') throw new HttpError(404, 'That item is not in the trash.');
    this.drop(uid, n, this.index(uid));
    this.save(uid);
    this.onChange(uid, 'purge', { id: nid, name: n.name });
  }

  emptyTrash(uid) {
    const index = this.index(uid);
    const items = index.get('trash') || [];
    if (!items.length) return;
    for (const n of items) this.drop(uid, n, index);
    this.save(uid); // once: saving after every item made a full trash freeze the server
    for (const n of items) this.onChange(uid, 'purge', { id: n.id, name: n.name });
  }

  star(uid, p, starred) {
    const n = this.must(uid, p);
    n.starred = !!starred;
    this.save(uid);
    const info = this.info(uid, n);
    this.onChange(uid, 'update', info);
    return info;
  }

  usage(uid) {
    const out = { bytes: 0, files: 0, folders: 0, byKind: {} };
    for (const n of this.all(uid)) {
      if (n.type === 'dir') { out.folders++; continue; }
      out.files++;
      out.bytes += n.size;
      const kind = n.mime.startsWith('image/') ? 'Images' : n.mime.startsWith('audio/') ? 'Audio'
        : n.mime.startsWith('video/') ? 'Video' : isTextMime(n.mime) ? 'Text' : 'Other';
      out.byKind[kind] = (out.byKind[kind] || 0) + n.size;
    }
    return out;
  }

  search(uid, q) {
    const needle = q.toLowerCase();
    const results = [];
    for (const n of this.all(uid)) {
      let snippet = '';
      let score = n.name.toLowerCase().includes(needle) ? 3 : 0;
      if (n.type === 'file' && isTextMime(n.mime) && n.size < 400_000) {
        const text = this.store.readBin(this.blob(uid, n.id)).toString('utf8');
        const at = text.toLowerCase().indexOf(needle);
        if (at >= 0) {
          score += 1;
          snippet = text.slice(Math.max(0, at - 30), at + 60).replace(/\s+/g, ' ');
        }
      }
      if (score) results.push({ ...n, snippet, score });
    }
    return results.sort((a, b) => b.score - a.score || b.modified - a.modified).slice(0, 40);
  }
}
