import fs from 'node:fs';
import path from 'node:path';

/** JSON + binary persistence under one data directory, with a write-through cache and atomic writes. */
export class Store {
  constructor(root) {
    this.root = path.resolve(root);
    this.cache = new Map();
    this.wiped = [];
    fs.mkdirSync(this.root, { recursive: true });
  }

  isWiped(rel) { return this.wiped.some((dir) => rel.startsWith(dir)); }

  /** Deletes a folder for good (a deleted account): cached values go too, and late writes into it are ignored. */
  wipe(rel) {
    this.wiped.push(rel + '/');
    for (const key of [...this.cache.keys()]) if (key.startsWith(rel + '/')) this.cache.delete(key);
    fs.rmSync(this.file(rel), { recursive: true, force: true });
  }

  file(rel) {
    const p = path.resolve(this.root, rel);
    if (!p.startsWith(this.root + path.sep)) throw new Error('Path escapes the data directory: ' + rel);
    return p;
  }

  read(rel, fallback) {
    if (this.cache.has(rel)) return this.cache.get(rel);
    let value;
    try {
      value = JSON.parse(fs.readFileSync(this.file(rel), 'utf8'));
    } catch (e) {
      if (e.code !== 'ENOENT') {
        console.error('Unreadable data file, keeping a copy:', rel, e.message);
        try { fs.copyFileSync(this.file(rel), this.file(rel) + '.corrupt'); } catch {}
      }
      value = typeof fallback === 'function' ? fallback() : JSON.parse(JSON.stringify(fallback));
    }
    this.cache.set(rel, value);
    return value;
  }

  write(rel, value) {
    this.cache.set(rel, value);
    this.writeBin(rel, JSON.stringify(value));
  }

  writeBin(rel, data) {
    if (this.isWiped(rel)) return;
    const p = this.file(rel);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    const tmp = `${p}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, data);
    fs.renameSync(tmp, p);
  }

  readBin(rel) {
    try { return fs.readFileSync(this.file(rel)); } catch (e) {
      if (e.code === 'ENOENT') return Buffer.alloc(0);
      throw e;
    }
  }

  remove(rel) {
    this.cache.delete(rel);
    fs.rmSync(this.file(rel), { recursive: true, force: true });
  }

  list(rel) {
    try { return fs.readdirSync(this.file(rel)); } catch { return []; }
  }
}
