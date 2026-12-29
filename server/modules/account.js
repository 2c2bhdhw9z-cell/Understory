/**
 * Account, storage and data export/import for the Settings app.
 * Every route needs a signed-in, unlocked session and only ever touches c.user's own data.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { zip, unzip } from '../lib/zip.js';
import { VFS } from '../lib/vfs.js';
import { DB } from '../lib/db.js';
import { id as randomId, tooDeep } from '../lib/util.js';
import { readManifests } from '../lib/manifests.js';

// All light enough for the dark initial the shell draws on top.
const AVATAR_COLORS = ['#7fb069', '#e8a33d', '#c0567a', '#4e9fbf', '#cc7a52', '#8f7cc9', '#d9c36a', '#5fb3a1', '#e58f9c', '#9fb3c8'];
const MAX_IMPORT = 200 * 1024 * 1024;
const MAX_UNPACKED = 400 * 1024 * 1024;
const MARKER = 'understory-export.json';

const SETTING_CHECKS = {
  theme: (v) => ['dark', 'light', 'auto'].includes(v),
  accent: (v) => ['moss', 'amber', 'berry', 'lake', 'clay', 'violet'].includes(v),
  wallpaper: (v) => ['forest', 'rain', 'snow', 'plain'].includes(v),
  garden: (v) => typeof v === 'boolean',
  clock24: (v) => typeof v === 'boolean',
  sounds: (v) => typeof v === 'boolean',
};

export function describeDevice(agent = '') {
  const first = (table) => table.find(([re]) => re.test(agent))?.[1];
  const browser = first([[/Edg/, 'Edge'], [/OPR\//, 'Opera'], [/SamsungBrowser/, 'Samsung Internet'], [/Firefox|FxiOS/, 'Firefox'], [/Chrome|CriOS|Chromium/, 'Chrome'], [/Safari/, 'Safari']]);
  const system = first([[/iPhone/, 'iPhone'], [/iPad/, 'iPad'], [/Android/, 'Android'], [/Windows/, 'Windows'], [/CrOS/, 'ChromeOS'], [/Macintosh|Mac OS X/, 'macOS'], [/Linux/, 'Linux']]);
  if (!browser && !system) return agent.split(/[/ ]/)[0] || 'Unknown device';
  return `${browser || 'Browser'}${system ? ` on ${system}` : ''}`;
}

const parseJson = (data) => { try { const v = JSON.parse(data.toString('utf8')); return tooDeep(v) ? null : v; } catch { return null; } };
const stable = (v) => (Array.isArray(v) ? `[${v.map(stable).join(',')}]`
  : v && typeof v === 'object' ? `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${stable(v[k])}`).join(',')}}`
    : JSON.stringify(v) ?? 'null');
/** What makes two documents "the same", ignoring identity and timestamps. */
const content = ({ id, createdAt, updatedAt, ...rest }) => stable(rest);
const isName = (name) => { try { VFS.checkName(name); return true; } catch { return false; } };
const isDocId = (v) => { try { return typeof v === 'string' && !!DB.checkId(v); } catch { return false; } };

/** "/a/report.txt" → "/a/report (imported).txt", then "(imported 2)", … */
function importedName(p, n) {
  const ext = path.posix.extname(p);
  const base = path.posix.basename(p, ext).slice(0, 140); // names are capped at 180
  return path.posix.join(path.posix.dirname(p), `${base} (imported${n > 1 ? ` ${n}` : ''})${ext.slice(0, 20)}`);
}

export default function ({ route, store, auth, vfs, db, events, system, hooks, publicDir, HttpError, readBody }) {
  const { version } = JSON.parse(fs.readFileSync(path.join(publicDir, '..', 'package.json'), 'utf8'));
  const body = async (c) => (await c.json()) || {};

  // Collections no manifest declares (they stay out of search) still get a plain name in Settings > Storage.
  const unlisted = {
    'calendar-drafts': ['calendar', 'Unsaved event'], cardlog: ['cards', 'Review history'], journal_lock: ['journal', 'Lock'],
    ledger_accounts: ['ledger', 'Account'], ledger_categories: ['ledger', 'Category'], sketch_draft: ['sketch', 'Unsaved drawing'],
    sketch_pixels: ['sketch', 'Drawing layer'], tasklists: ['tasks', 'List'], 'terminal-history': ['terminal', 'Command history'],
  };
  const collectionInfo = () => {
    const apps = readManifests(publicDir);
    const hidden = Object.entries(unlisted).map(([name, [id, label]]) => [name, { label, app: id, appName: apps.find((a) => a.id === id)?.name }]);
    return new Map([...hidden, ...apps.flatMap((app) => (app.collections || [])
      .map((x) => [x.name, { label: x.label || app.name, app: app.id, appName: app.name, title: x.title || 'title' }]))]);
  };

  function checkPassword(user, password) {
    if (typeof password !== 'string' || !password) throw new HttpError(400, 'Enter your current password.');
    if (!auth.guard('account:' + user.id, () => auth.checkPassword(user, password))) throw new HttpError(403, 'Wrong password.');
  }

  /** Anyone can sign in to the demo, so nothing done there may shut out or rename it for the next visitor. */
  const isDemo = (user) => user.username.toLowerCase() === 'demo';
  const keepDemo = (user, message) => { if (isDemo(user)) throw new HttpError(403, `${message} Create your own account to try this.`); };

  function endSession(key) {
    events.emitSession(key, 'session-ended');
    events.dropSession(key);
    auth.endSession(key);
  }

  function endOthers(userId, keep) {
    const others = auth.sessionsFor(userId).filter((s) => s.key !== keep);
    for (const s of others) endSession(s.key);
    return others.length;
  }

  // -------------------------------------------------------------- profile and password

  route('GET', '/api/account', (c) => ({ user: auth.public(c.user), colors: AVATAR_COLORS, version }));

  route('PATCH', '/api/account/profile', async (c) => {
    const { displayName, color } = await body(c);
    if (displayName !== undefined) keepDemo(c.user, 'The shared demo account keeps its name.');
    const name = typeof displayName === 'string' ? displayName.trim() : '';
    if (displayName !== undefined && (!name || name.length > 40 || /[\x00-\x1f]/.test(name))) throw new HttpError(400, 'Display name: 1 to 40 characters.');
    if (color !== undefined && !AVATAR_COLORS.includes(color)) throw new HttpError(400, 'Pick one of the avatar colours.');
    if (name) c.user.displayName = name;
    if (color) c.user.color = color;
    auth.saveUsers();
    events.emit(c.user.id, 'account', { user: auth.public(c.user) });
    return { user: auth.public(c.user) };
  });

  route('POST', '/api/account/password', async (c) => {
    const { current, password } = await body(c);
    // The demo button on the sign-in screen needs this password to stay as it is.
    keepDemo(c.user, 'The shared demo account keeps its password.');
    if (typeof password !== 'string' || password.length < 4 || password.length > 200) throw new HttpError(400, 'The new password needs 4 to 200 characters.');
    checkPassword(c.user, current);
    if (password === current) throw new HttpError(400, 'The new password is the same as the current one.');
    auth.setPassword(c.user, password);
    return { ok: true, signedOut: endOthers(c.user.id, c.key) };
  });

  // -------------------------------------------------------------- sessions

  route('GET', '/api/account/sessions', (c) => {
    const connected = new Set([...events.clients].map((x) => x.sessionKey));
    // The demo's other sessions are other visitors: none of their business.
    return auth.sessionsFor(c.user.id).filter((s) => !isDemo(c.user) || s.key === c.key).map((s) => ({
      id: s.sid,
      current: s.key === c.key,
      active: s.key === c.key || connected.has(s.key),
      locked: !!s.locked,
      device: describeDevice(s.agent),
      mobile: /iPhone|iPad|Android|Mobi/.test(s.agent),
      createdAt: s.createdAt,
      lastSeen: s.lastSeen,
    })).sort((a, b) => b.current - a.current || b.lastSeen - a.lastSeen);
  });

  route('DELETE', '/api/account/sessions/:id', (c) => {
    keepDemo(c.user, 'Demo visitors cannot sign each other out.');
    const found = auth.sessionsFor(c.user.id).find((s) => s.sid === c.params.id);
    if (!found) throw new HttpError(404, 'No such session.');
    if (found.key === c.key) throw new HttpError(400, 'That is this session. Use Sign out instead.');
    endSession(found.key);
    return { ok: true };
  });

  route('POST', '/api/account/sessions/end-others', (c) => {
    keepDemo(c.user, 'Demo visitors cannot sign each other out.');
    return { ok: true, signedOut: endOthers(c.user.id, c.key) };
  });

  // -------------------------------------------------------------- delete account

  route('POST', '/api/account/delete', async (c) => {
    keepDemo(c.user, 'The shared demo account cannot be deleted.');
    const { password, confirm } = await body(c);
    const user = c.user;
    if (typeof confirm !== 'string' || confirm.trim().toLowerCase() !== user.username.toLowerCase()) throw new HttpError(400, 'Type your username to confirm.');
    checkPassword(user, password);
    endOthers(user.id, c.key);
    events.emitSession(c.key, 'session-ended');
    events.dropSession(c.key);
    auth.endSession(c.key, c.res);
    auth.removeUser(user.id);
    // Modules that keep anything about a user outside u/<id>/ clean it up here.
    for (const fn of hooks.deleteUser || []) { try { await fn(user); } catch (e) { console.error(e); } }
    store.wipe(`u/${user.id}`);
    return { ok: true };
  });

  // -------------------------------------------------------------- storage

  route('GET', '/api/account/storage', (c) => {
    const uid = c.user.id;
    let trashBytes = 0;
    for (const n of Object.values(vfs.tree(uid).nodes)) if (n.type === 'file' && vfs.isTrashed(uid, n)) trashBytes += n.size || 0;
    let versionBytes = 0;
    for (const nid of store.list(`u/${uid}/versions`)) versionBytes += store.read(`u/${uid}/versions/${nid}/index.json`, []).reduce((sum, v) => sum + v.size, 0);
    const known = collectionInfo();
    const collections = db.names(uid).map((name) => {
      const docs = db.list(uid, name);
      const trashed = docs.filter((d) => d.trashed).length;
      const { label = name, app = null, appName = null } = known.get(name) || {};
      return { name, label, app, appName, count: docs.length - trashed, trashed, bytes: docs.length ? Buffer.byteLength(JSON.stringify(docs)) : 0 };
    }).filter((x) => x.count || x.trashed).sort((a, b) => b.bytes - a.bytes);
    return { trash: { items: vfs.listTrash(uid).length, bytes: trashBytes }, versions: { bytes: versionBytes }, collections };
  });

  // -------------------------------------------------------------- export

  route('GET', '/api/account/export', (c) => {
    const uid = c.user.id;
    const now = Date.now();
    const json = (name, value) => ({ name, data: Buffer.from(JSON.stringify(value, null, 2)), modified: now });
    const items = vfs.all(uid).sort((a, b) => a.path.localeCompare(b.path));
    // Some unzip tools read "\\" as a folder separator, which would let a name climb out of the chosen folder.
    const safe = (p) => p.replaceAll('\\', '_');
    const entries = items.map((f) => (f.type === 'dir'
      ? { name: `files${safe(f.path)}/`, modified: f.modified }
      : { name: `files${safe(f.path)}`, data: store.readBin(vfs.blob(uid, f.id)), modified: f.modified }));
    const collections = {};
    for (const name of db.names(uid)) {
      const docs = db.list(uid, name);
      collections[name] = docs.length;
      entries.push(json(`collections/${name}.json`, docs));
    }
    for (const file of store.list(`u/${uid}/prefs`)) {
      if (file.endsWith('.json')) entries.push(json(`prefs/${file}`, store.read(`u/${uid}/prefs/${file}`, {})));
    }
    // Mail and Chat keep their own data; each module hands over this person's part (hooks.export).
    for (const part of hooks.export || []) entries.push(...part(c.user).map((e) => ({ modified: now, ...e, name: safe(e.name) })));
    entries.push(
      json('settings.json', system.settings(uid)),
      json('reminders.json', system.reminders(uid)),
      json('links.json', store.read(`u/${uid}/links.json`, [])),
      json('notifications.json', system.notifications(uid)),
      { name: 'README.txt', modified: now, data: Buffer.from('Your Understory data.\n\nfiles/        your files and folders (the trash is not included)\ncollections/  notes, tasks, events and other app items, one JSON file per kind\nmail/         your letters (letters.json) and their attachments\nchat/         your direct messages and what you wrote in rooms\n\nBring it back with Settings > Your data > Import. Import does not bring mail or chat back.\n') },
    );
    entries.unshift(json(MARKER, {
      format: 'understory-export',
      version: 1,
      appVersion: version,
      exportedAt: new Date(now).toISOString(),
      account: { username: c.user.username, displayName: c.user.displayName },
      files: items.map(({ path: p, id, type, created, modified, starred }) => ({ path: p, id, type, created, modified, starred })),
      collections,
    }));
    let data;
    try { data = zip(entries); } catch (e) { throw new HttpError(413, e.message); }
    c.res.writeHead(200, {
      'Content-Type': 'application/zip',
      'Content-Length': data.length,
      'Content-Disposition': `attachment; filename="understory-${c.user.username}.zip"`,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    });
    c.res.end(data);
  });

  // -------------------------------------------------------------- import

  function readExport(buffer) {
    let entries;
    try { entries = unzip(buffer, { maxTotal: MAX_UNPACKED }); } catch (e) { throw new HttpError(400, e.message); }
    // Accept the export even if someone unpacked it and zipped the folder again.
    const marker = entries.find((e) => /^([^/]+\/)?understory-export\.json$/.test(e.name));
    const manifest = marker && parseJson(marker.data);
    if (manifest?.format !== 'understory-export') throw new HttpError(400, 'That zip is not an Understory export.');
    const prefix = marker.name.slice(0, -MARKER.length);
    const inside = new Map(entries.filter((e) => e.name.startsWith(prefix)).map((e) => [e.name.slice(prefix.length), e.data]));
    return { manifest, inside };
  }

  /** Adds missing files and folders. Returns a map from the export's file ids to ids here. */
  function mergeFiles(uid, { manifest, inside }, { apply, conflicts }, out) {
    const meta = new Map((Array.isArray(manifest.files) ? manifest.files : []).map((f) => [f?.path, f]));
    const dirs = new Set();
    const files = new Map();
    for (const [name, data] of inside) {
      if (!name.startsWith('files/') || name.endsWith('/.DS_Store')) continue;
      const parts = name.slice(6).split('/').filter(Boolean);
      if (!parts.length) continue;
      if (parts.length > 40 || !parts.every(isName)) { out.invalid++; continue; }
      for (let i = 1; i < parts.length; i++) dirs.add('/' + parts.slice(0, i).join('/'));
      if (name.endsWith('/')) dirs.add('/' + parts.join('/'));
      else files.set('/' + parts.join('/'), data);
    }
    const moved = new Map(); // folder in the export → folder here, when a file is in the way
    const place = (p) => {
      const dir = path.posix.dirname(p);
      return path.posix.join(moved.get(dir) ?? (dir === '/' ? '/' : place(dir)), path.posix.basename(p));
    };
    const ids = new Map();
    const remember = (p, node) => { if (node && meta.get(p)?.id) ids.set(String(meta.get(p).id), node.id); };
    const restore = (p, node) => {
      const m = meta.get(p);
      if (!m || !node) return;
      for (const key of ['created', 'modified']) if (Number.isFinite(m[key])) node[key] = m[key];
      if (m.starred === true) node.starred = true;
    };

    for (const dir of [...dirs].sort((a, b) => a.split('/').length - b.split('/').length)) {
      let target = place(dir);
      let node = vfs.resolve(uid, target);
      for (let n = 1; node && node.type !== 'dir'; n++) {
        target = importedName(place(dir), n);
        node = vfs.resolve(uid, target);
        if (!node || node.type === 'dir') moved.set(dir, target);
      }
      if (!node) {
        out.folders++;
        if (apply) {
          vfs.mkdir(uid, target, { recursive: true });
          node = vfs.resolve(uid, target);
          restore(dir, node);
        }
      }
      remember(dir, node);
    }

    const same = (node, data) => node.type === 'file' && store.readBin(vfs.blob(uid, node.id)).equals(data);
    for (const [p, data] of files) {
      const wanted = place(p);
      let target = wanted;
      let node = vfs.resolve(uid, target);
      let kind = !node ? 'added' : same(node, data) ? 'same' : conflicts === 'skip' ? 'skipped' : 'copied';
      if (kind === 'copied') {
        for (let n = 1; ; n++) {
          target = importedName(wanted, n);
          node = vfs.resolve(uid, target);
          if (!node) break;
          if (same(node, data)) { kind = 'same'; break; }
        }
      }
      out.files[kind]++;
      if (apply && (kind === 'added' || kind === 'copied')) {
        vfs.write(uid, target, data, { overwrite: false });
        node = vfs.resolve(uid, target);
        restore(p, node);
      }
      remember(p, node);
    }
    if (apply) vfs.save(uid);
    return ids;
  }

  /** Adds missing documents. A document that differs from yours is added as a copy, never written over it. */
  function mergeItems(uid, { inside }, { apply, conflicts }, out) {
    const known = collectionInfo();
    const ids = new Map(); // "collection:id in the export" → id here
    for (const [name, data] of inside) {
      const collection = /^collections\/([a-z0-9_-]{1,48})\.json$/i.exec(name)?.[1];
      if (!collection) continue;
      const list = parseJson(data);
      if (!Array.isArray(list)) { out.invalid++; continue; }
      const docs = db.docs(uid, collection);
      const added = [];
      for (const doc of list) {
        if (!doc || typeof doc !== 'object' || !isDocId(doc.id)) { out.invalid++; continue; }
        let docId = doc.id;
        let incoming = doc;
        const mine = Object.hasOwn(docs, docId) ? docs[docId] : null;
        let kind = !mine ? 'added' : content(mine) === content(doc) ? 'same' : conflicts === 'skip' ? 'skipped' : 'copied';
        if (kind === 'copied') {
          // The copy's id comes from its content, so importing the same file twice adds nothing.
          docId = `${doc.id.slice(0, 60)}-imp${crypto.createHash('sha256').update(content(doc)).digest('hex').slice(0, 12)}`;
          if (Object.hasOwn(docs, docId)) kind = 'same';
          const field = known.get(collection)?.title;
          if ((field === 'title' || field === 'name') && typeof doc[field] === 'string') incoming = { ...doc, [field]: `${doc[field]} (imported)` };
        }
        out.items[kind]++;
        ids.set(`${collection}:${doc.id}`, docId);
        if (apply && (kind === 'added' || kind === 'copied')) {
          const stamp = (v) => (Number.isFinite(v) ? v : Date.now());
          docs[docId] = { ...incoming, id: docId, createdAt: stamp(doc.createdAt), updatedAt: stamp(doc.updatedAt) };
          added.push(docs[docId]);
        }
      }
      if (added.length) {
        db.save(uid, collection);
        for (const doc of added) events.emit(uid, 'db', { collection, action: 'create', id: doc.id, doc, origin: null });
      }
    }
    return ids;
  }

  function mergeReminders(uid, { inside }, { apply }, out) {
    const source = parseJson(inside.get('reminders.json') || '');
    if (!source || typeof source !== 'object') return;
    const mine = system.reminders(uid);
    for (const [rid, r] of Object.entries(source)) {
      if (!/^[\w.:-]{1,100}$/.test(rid) || rid === '__proto__' || Object.hasOwn(mine, rid)) continue;
      const at = Number(r?.at);
      // A one-off reminder whose time has passed would fire the moment it arrived.
      if (!Number.isFinite(at) || at < Date.UTC(1900, 0, 1) || at >= Date.UTC(9999, 0, 1) || (at <= Date.now() && !r.repeat)) continue;
      out.reminders++;
      if (apply) system.setReminder(uid, rid, r);
    }
  }

  function mergeLinks(uid, { inside }, fileIds, docIds, out) {
    const source = parseJson(inside.get('links.json') || '');
    if (!Array.isArray(source)) return;
    const rel = `u/${uid}/links.json`;
    const list = store.read(rel, []);
    const here = (ref) => {
      const [kind, a, b] = String(ref).split(':');
      if (kind === 'file') return fileIds.has(a) ? `file:${fileIds.get(a)}` : null;
      return kind === 'doc' && docIds.has(`${a}:${b}`) ? `doc:${a}:${docIds.get(`${a}:${b}`)}` : null;
    };
    const added = [];
    for (const link of source) {
      const a = here(link?.a);
      const b = here(link?.b);
      if (!a || !b || a === b || [...list, ...added].some((l) => (l.a === a && l.b === b) || (l.a === b && l.b === a))) continue;
      added.push({ id: randomId(), a, b, createdAt: Date.now() });
    }
    out.links = added.length;
    if (!added.length) return;
    store.write(rel, [...list, ...added]);
    events.emit(uid, 'links', {});
  }

  /** ?preview=1 only counts. ?conflicts=skip leaves differing items out. ?settings=1 also restores appearance. */
  route('POST', '/api/account/import', async (c) => {
    const data = await readBody(c.req, MAX_IMPORT).catch((e) => {
      throw e.status === 413 ? new HttpError(413, 'That file is larger than 200 MB.') : e;
    });
    const uid = c.user.id;
    const options = { apply: c.query.get('preview') !== '1', conflicts: c.query.get('conflicts') === 'skip' ? 'skip' : 'copy' };
    const source = readExport(data);
    const saved = parseJson(source.inside.get('settings.json') || '') || {};
    const settings = Object.fromEntries(Object.entries(SETTING_CHECKS).filter(([key, ok]) => ok(saved[key])).map(([key]) => [key, saved[key]]));
    const tally = () => ({ added: 0, copied: 0, same: 0, skipped: 0 });
    const out = {
      preview: !options.apply,
      from: { username: String(source.manifest.account?.username || ''), exportedAt: String(source.manifest.exportedAt || '') },
      folders: 0, files: tally(), items: tally(), reminders: 0, links: 0, invalid: 0,
      hasSettings: Object.keys(settings).length > 0, settingsRestored: false,
    };
    const fileIds = mergeFiles(uid, source, options, out);
    const docIds = mergeItems(uid, source, options, out);
    mergeReminders(uid, source, options, out);
    if (options.apply) {
      mergeLinks(uid, source, fileIds, docIds, out);
      if (c.query.get('settings') === '1' && out.hasSettings) {
        system.setSettings(uid, settings);
        out.settingsRestored = true;
      }
      system.log(uid, { action: 'import', ref: 'account:import', title: 'Imported an export', app: 'settings' });
    }
    return out;
  });
}
