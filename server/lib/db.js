import { HttpError, id } from './util.js';

/** Per-user JSON document collections: the storage most apps need. */
export class DB {
  constructor(store, onChange = () => {}) {
    this.store = store;
    this.onChange = onChange;
  }

  rel(uid, name) {
    if (!/^[a-z0-9_-]{1,48}$/i.test(name)) throw new HttpError(400, 'Bad collection name.');
    return `u/${uid}/db/${name}.json`;
  }

  docs(uid, name) { return this.store.read(this.rel(uid, name), {}); }
  save(uid, name) { this.store.write(this.rel(uid, name), this.docs(uid, name)); }
  names(uid) { return this.store.list(`u/${uid}/db`).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5)); }

  list(uid, name) { return Object.values(this.docs(uid, name)).sort((a, b) => a.createdAt - b.createdAt); }

  get(uid, name, docId) {
    const d = Object.hasOwn(this.docs(uid, name), docId) ? this.docs(uid, name)[docId] : null;
    if (!d) throw new HttpError(404, 'Not found.');
    return d;
  }

  static checkData(data) {
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new HttpError(400, 'Expected a JSON object.');
    return data;
  }

  static checkId(docId) {
    if (!/^[\w.-]{1,80}$/.test(docId) || docId === '__proto__') throw new HttpError(400, 'Bad document id.');
    return docId;
  }

  create(uid, name, data, meta) {
    DB.checkData(data);
    const docs = this.docs(uid, name);
    const docId = data.id ? DB.checkId(String(data.id)) : id();
    if (Object.hasOwn(docs, docId)) throw new HttpError(409, 'A document with that id already exists.');
    const t = Date.now();
    const doc = { ...data, id: docId, createdAt: t, updatedAt: t };
    docs[docId] = doc;
    this.save(uid, name);
    this.onChange(uid, { collection: name, action: 'create', id: docId, doc }, meta);
    return doc;
  }

  update(uid, name, docId, patch, meta, { replace = false } = {}) {
    DB.checkData(patch);
    DB.checkId(docId);
    const docs = this.docs(uid, name);
    const old = Object.hasOwn(docs, docId) ? docs[docId] : null;
    if (!old && !replace) throw new HttpError(404, 'Not found.');
    const t = Date.now();
    const doc = { ...(replace ? {} : old), ...patch, id: docId, createdAt: old?.createdAt || t, updatedAt: t };
    docs[docId] = doc;
    this.save(uid, name);
    this.onChange(uid, { collection: name, action: old ? 'update' : 'create', id: docId, doc }, meta);
    return doc;
  }

  remove(uid, name, docId, meta) {
    const doc = this.get(uid, name, docId);
    delete this.docs(uid, name)[docId];
    this.save(uid, name);
    this.onChange(uid, { collection: name, action: 'delete', id: docId, doc }, meta);
    return doc;
  }
}
