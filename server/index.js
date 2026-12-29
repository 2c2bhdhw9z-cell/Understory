import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { HttpError, readBody, mimeFor, tooDeep } from './lib/util.js';
import { Store } from './lib/store.js';
import { Auth } from './lib/auth.js';
import { VFS } from './lib/vfs.js';
import { DB } from './lib/db.js';
import { Events } from './lib/events.js';
import { System } from './lib/system.js';
import { readManifests } from './lib/manifests.js';
import { search } from './lib/search.js';
import { registerLinks } from './lib/links.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const publicDir = path.join(root, 'public');
const PORT = Number(process.env.PORT) || 8080;
const store = new Store(process.env.DATA_DIR || path.join(root, 'data'));
const auth = new Auth(store);
const events = new Events(auth);
const system = new System(store, events, auth);
const startedAt = Date.now();

const titleOf = (collection, doc) => {
  for (const app of readManifests(publicDir)) {
    const c = (app.collections || []).find((x) => x.name === collection);
    if (c) return { app: app.id, title: String(doc[c.title || 'title'] || '(untitled)').slice(0, 80) };
  }
  return null;
};

const vfs = new VFS(store, (uid, action, file) => {
  events.emit(uid, 'fs', { action, file });
  if (file?.path && action !== 'purge') system.log(uid, { action, ref: `file:${file.id}`, title: file.name, app: 'files' });
});

const db = new DB(store, (uid, change, meta = {}) => {
  events.emit(uid, 'db', { ...change, origin: meta.clientId || null }, { exceptClient: meta.clientId });
  const info = change.doc && titleOf(change.collection, change.doc);
  if (info) system.log(uid, { action: change.action, ref: `doc:${change.collection}:${change.id}`, ...info });
});

// ---------------------------------------------------------------- router

const routes = [];
/** route('GET', '/api/x/:id', async (ctx) => value, { public, allowLocked }) */
function route(method, pattern, handler, opts = {}) {
  const keys = [];
  const re = new RegExp('^' + pattern.replace(/:(\w+)/g, (_, k) => (keys.push(k), '([^/]+)')) + '$');
  routes.push({ method, re, keys, handler, opts });
}

// ---------------------------------------------------------------- auth

route('GET', '/api/health', () => ({ ok: true, name: 'Understory', uptime: Math.round((Date.now() - startedAt) / 1000), users: Object.keys(auth.users()).length }), { public: true });

const hooks = { register: [], deleteUser: [] };

/** The browser's cookie is about to be replaced, so its old session ends; pages still showing someone else reload. */
function replaceSession(c, user) {
  const old = auth.fromRequest(c.req);
  if (old) {
    if (old.user.id !== user.id) events.emitSession(old.key, 'session-ended');
    events.dropSession(old.key);
    auth.endSession(old.key);
  }
  auth.startSession(user, c.req, c.res);
}

route('POST', '/api/auth/register', async (c) => {
  const user = auth.register(await c.json());
  replaceSession(c, user);
  system.notify(user.id, { title: 'Welcome to Understory', body: 'Press Ctrl+K to search everything. Your work is saved on the server as you go.' });
  for (const fn of hooks.register) { try { await fn(user); } catch (e) { console.error(e); } }
  return { user: auth.public(user), locked: false };
}, { public: true });

route('POST', '/api/auth/login', async (c) => {
  const user = auth.login(await c.json());
  replaceSession(c, user);
  return { user: auth.public(user), locked: false };
}, { public: true });

route('POST', '/api/auth/logout', (c) => {
  events.emitSession(c.key, 'session-ended');
  events.dropSession(c.key);
  auth.endSession(c.key, c.res);
  return { ok: true };
}, { allowLocked: true });

route('GET', '/api/auth/me', (c) => {
  const { theme, accent, clock24 } = system.settings(c.user.id); // lets the lock screen match the desktop
  return { user: auth.public(c.user), locked: !!c.session.locked, settings: { theme, accent, clock24 } };
}, { allowLocked: true });
route('POST', '/api/auth/lock', (c) => {
  auth.setLocked(c.key, true);
  events.emitSession(c.key, 'session-locked');
  return { locked: true };
}, { allowLocked: true });
route('POST', '/api/auth/unlock', async (c) => {
  const { password } = await c.json();
  if (!auth.attempt('unlock:' + c.user.id, c.user.username, () => auth.checkPassword(c.user, password))) throw new HttpError(403, 'Wrong password.');
  auth.setLocked(c.key, false);
  return { locked: false };
}, { allowLocked: true });

route('GET', '/api/users', () => {
  const online = events.online();
  return Object.values(auth.users()).map((u) => ({ ...auth.public(u), online: online.has(u.id) }));
});

// ---------------------------------------------------------------- apps and search

route('GET', '/api/apps', () => readManifests(publicDir));
route('GET', '/api/search', (c) => search({ uid: c.user.id, q: c.query.get('q') || '', vfs, db, manifests: readManifests(publicDir) }));

// ---------------------------------------------------------------- collections

route('GET', '/api/db/:c', (c) => db.list(c.user.id, c.params.c));
route('POST', '/api/db/:c', async (c) => db.create(c.user.id, c.params.c, await c.json(), c.meta));
route('GET', '/api/db/:c/:id', (c) => db.get(c.user.id, c.params.c, c.params.id));
route('PATCH', '/api/db/:c/:id', async (c) => db.update(c.user.id, c.params.c, c.params.id, await c.json(), c.meta));
route('PUT', '/api/db/:c/:id', async (c) => db.update(c.user.id, c.params.c, c.params.id, await c.json(), c.meta, { replace: true }));
route('DELETE', '/api/db/:c/:id', (c) => db.remove(c.user.id, c.params.c, c.params.id, c.meta));

// ---------------------------------------------------------------- files

const q = (c, k = 'path') => c.query.get(k) || '/';

function sendBytes(c, node, data, download) {
  const headers = {
    'Content-Type': node.mime || mimeFor(node.name),
    'Content-Length': data.length,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Cross-Origin-Resource-Policy': 'same-origin',
    // Stored files never run scripts in the OS origin.
    'Content-Security-Policy': "sandbox; default-src 'none'; img-src data: 'self'; media-src 'self'; style-src 'unsafe-inline'",
  };
  if (download) headers['Content-Disposition'] = `attachment; filename*=UTF-8''${encodeURIComponent(node.name)}`;
  // Range support lets audio and video seek.
  const range = /^bytes=(\d*)-(\d*)$/.exec(c.req.headers.range || '');
  if (range && data.length) {
    const start = range[1] ? Number(range[1]) : Math.max(0, data.length - Number(range[2]));
    const end = range[1] && range[2] ? Math.min(Number(range[2]), data.length - 1) : data.length - 1;
    if (start <= end) {
      c.res.writeHead(206, { ...headers, 'Content-Length': end - start + 1, 'Content-Range': `bytes ${start}-${end}/${data.length}`, 'Accept-Ranges': 'bytes' });
      return void c.res.end(data.subarray(start, end + 1));
    }
  }
  c.res.writeHead(200, { ...headers, 'Accept-Ranges': 'bytes' });
  c.res.end(data);
}

route('GET', '/api/fs/list', (c) => vfs.list(c.user.id, q(c)));
route('GET', '/api/fs/all', (c) => vfs.all(c.user.id));
route('GET', '/api/fs/stat', (c) => {
  const id = c.query.get('id');
  const node = id ? vfs.byId(c.user.id, id) : vfs.must(c.user.id, q(c));
  if (!node || vfs.isTrashed(c.user.id, node)) throw new HttpError(404, 'Not found.');
  return vfs.info(c.user.id, node);
});
route('GET', '/api/fs/raw', (c) => {
  const { node, data } = vfs.read(c.user.id, q(c));
  sendBytes(c, node, data, c.query.get('download') === '1');
});
route('PUT', '/api/fs/write', async (c) => vfs.write(c.user.id, q(c), await readBody(c.req), {
  overwrite: c.query.get('overwrite') !== '0', snapshot: c.query.get('snapshot') === '1',
}));
route('POST', '/api/fs/mkdir', async (c) => { const b = await c.json(); return vfs.mkdir(c.user.id, b.path, { recursive: true, exclusive: !!b.exclusive }); });
route('POST', '/api/fs/move', async (c) => { const b = await c.json(); return vfs.move(c.user.id, b.from, b.to); });
route('POST', '/api/fs/copy', async (c) => { const b = await c.json(); return vfs.copy(c.user.id, b.from, b.to); });
route('POST', '/api/fs/trash', async (c) => vfs.trash(c.user.id, (await c.json()).path));
route('GET', '/api/fs/trash', (c) => vfs.listTrash(c.user.id));
route('POST', '/api/fs/restore', async (c) => vfs.restore(c.user.id, (await c.json()).id));
route('POST', '/api/fs/purge', async (c) => (vfs.purge(c.user.id, (await c.json()).id), { ok: true }));
route('POST', '/api/fs/empty-trash', (c) => (vfs.emptyTrash(c.user.id), { ok: true }));
route('POST', '/api/fs/star', async (c) => { const b = await c.json(); return vfs.star(c.user.id, b.path, b.starred); });
route('GET', '/api/fs/versions', (c) => vfs.versions(c.user.id, q(c)));
route('GET', '/api/fs/version', (c) => {
  const { node, data } = vfs.versionData(c.user.id, q(c), c.query.get('v'));
  sendBytes(c, node, data);
});
route('POST', '/api/fs/version/restore', async (c) => { const b = await c.json(); return vfs.restoreVersion(c.user.id, b.path, b.v); });
route('GET', '/api/fs/usage', (c) => vfs.usage(c.user.id));

// ---------------------------------------------------------------- system

route('GET', '/api/settings', (c) => system.settings(c.user.id));
route('PATCH', '/api/settings', async (c) => system.setSettings(c.user.id, await c.json(), { exceptClient: c.meta.clientId }));
route('GET', '/api/prefs/:app', (c) => system.prefs(c.user.id, c.params.app));
route('PUT', '/api/prefs/:app', async (c) => system.setPrefs(c.user.id, c.params.app, await c.json()));
route('GET', '/api/notifications', (c) => system.notifications(c.user.id));
route('POST', '/api/notifications', async (c) => system.notify(c.user.id, await c.json()));
route('POST', '/api/notifications/read', async (c) => (system.markRead(c.user.id, (await c.json()).id), { ok: true }));
route('DELETE', '/api/notifications', (c) => (system.removeNotification(c.user.id), { ok: true }));
route('DELETE', '/api/notifications/:id', (c) => (system.removeNotification(c.user.id, c.params.id), { ok: true }));
route('GET', '/api/reminders', (c) => Object.values(system.reminders(c.user.id)));
route('PUT', '/api/reminders/:id', async (c) => system.setReminder(c.user.id, c.params.id, await c.json()));
route('DELETE', '/api/reminders/:id', (c) => (system.removeReminder(c.user.id, c.params.id), { ok: true }));
route('GET', '/api/activity', (c) => system.activity(c.user.id));
route('GET', '/api/events', (c) => {
  events.connect({ userId: c.user.id, sessionKey: c.key, clientId: c.query.get('client') }, c.req, c.res);
});

// ---------------------------------------------------------------- feature modules

const kernel = { route, store, auth, vfs, db, events, system, hooks, sendBytes, HttpError, readBody, publicDir };
registerLinks(kernel);
const moduleDir = path.join(root, 'server', 'modules');
for (const file of fs.existsSync(moduleDir) ? fs.readdirSync(moduleDir).filter((f) => f.endsWith('.js')).sort() : []) {
  try {
    const mod = await import(pathToFileURL(path.join(moduleDir, file)));
    await mod.default(kernel);
  } catch (e) {
    console.error(`Server module ${file} failed to load:`, e);
  }
}

// ---------------------------------------------------------------- http

async function api(req, res, url) {
  const match = routes.map((r) => ({ r, m: r.method === req.method && r.re.exec(url.pathname) })).find((x) => x.m);
  if (!match) throw new HttpError(404, 'No such endpoint.');
  const { r, m } = match;
  // Browsers cannot add this header cross-origin without a preflight, which is never granted.
  if (req.method !== 'GET' && req.headers['x-understory'] !== '1') throw new HttpError(403, 'Missing X-Understory header.');
  const ctx = {
    req, res, query: url.searchParams,
    params: Object.fromEntries(r.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])])),
    meta: { clientId: req.headers['x-client-id'] || null },
    async json() {
      const body = await readBody(req, 8 * 1024 * 1024);
      if (!body.length) return {};
      let value;
      try { value = JSON.parse(body.toString('utf8')); } catch { throw new HttpError(400, 'Invalid JSON.'); }
      if (!value || typeof value !== 'object') throw new HttpError(400, 'Expected a JSON object.');
      if (tooDeep(value)) throw new HttpError(400, 'That is nested too deeply.');
      return value;
    },
  };
  if (!r.opts.public) {
    const found = auth.fromRequest(req);
    if (!found) throw new HttpError(401, 'Sign in first.');
    // A page names the person it is showing. If the cookie now belongs to someone else, it must not read or write.
    const shown = req.headers['x-understory-user'] || url.searchParams.get('user');
    if (shown && shown !== found.user.id) throw new HttpError(401, 'Someone else is signed in here now.');
    Object.assign(ctx, found);
    if (found.session.locked && !r.opts.allowLocked) throw new HttpError(423, 'The screen is locked.');
  }
  const result = await r.handler(ctx);
  if (result !== undefined && !res.headersSent) {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Cross-Origin-Resource-Policy': 'same-origin' });
    res.end(JSON.stringify(result));
  }
}

function serveStatic(res, pathname) {
  let file = path.join(publicDir, path.normalize(decodeURIComponent(pathname)));
  if (!file.startsWith(publicDir)) throw new HttpError(403, 'Forbidden.');
  if (pathname === '/') file = path.join(publicDir, 'index.html');
  let data;
  try { data = fs.readFileSync(file); } catch { throw new HttpError(404, 'Not found.'); }
  res.writeHead(200, {
    'Content-Type': mimeFor(file), 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "frame-ancestors 'self'", // no other site may put the desktop in a frame and steer clicks
  });
  res.end(data);
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname.startsWith('/api/')) await api(req, res, url);
    else serveStatic(res, url.pathname);
  } catch (e) {
    // A mangled address, or a field like {"toString": 1} where text belongs, is the sender's mistake.
    const garbled = e instanceof URIError || e.code === 'ERR_INVALID_URL' || /to primitive value/.test(e.message);
    const status = e instanceof HttpError ? e.status : garbled ? 400 : 500;
    if (status === 500) console.error(e);
    if (res.headersSent) return res.end();
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ error: status === 500 ? 'Something went wrong on the server.' : garbled ? 'That request was not understood.' : e.message }));
  }
});

setInterval(() => { try { system.tick(); } catch (e) { console.error(e); } }, 1000).unref();
server.on('error', (e) => {
  console.error(e.code === 'EADDRINUSE' ? `Port ${PORT} is already in use. Start on another one: PORT=${PORT + 1} ./start.sh` : e);
  process.exit(1);
});
server.listen(PORT, '127.0.0.1', () => console.log(`Understory is running at http://127.0.0.1:${PORT}/`));
