// The demo account opened again on a later day: dated from today, with the visitor's changes left alone.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import net from 'node:net';
import path from 'node:path';
import { startServer, assert, sleep } from '../harness.mjs';

/** Runs the first server as if it were 40 days ago, so the seeding happens on an earlier day in another month. */
const earlier = 'const R = Date, off = 40 * 864e5; globalThis.Date = class extends R { constructor(...a) { super(...(a.length ? a : [R.now() - off])); } static now() { return R.now() - off; } };';

const dataDir = mkdtempSync(path.join(tmpdir(), 'understory-later-'));
const port = await new Promise((done) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => done(port)); }); });
let server = await startServer({ dataDir, port, env: { NODE_OPTIONS: `--import=data:text/javascript,${encodeURIComponent(earlier)}` } });
let cookie = '';
const call = async (method, url, body) => {
  const res = await fetch(`http://127.0.0.1:${port}${url}`, { method, headers: { 'X-Understory': '1', 'Content-Type': 'application/json', Cookie: cookie }, body: body && JSON.stringify(body) });
  assert.ok(res.ok, `${method} ${url} ${res.status}`);
  cookie = res.headers.get('set-cookie')?.split(';')[0] || cookie;
  return res.headers.get('content-type')?.includes('json') ? res.json() : res.text();
};
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const credentials = { username: 'demo', password: 'understory', displayName: 'Demo' };

try {
  await call('POST', '/api/auth/register', credentials);
  await call('PATCH', '/api/db/tasks/demo-t-maya', { title: 'Ring Maya, my wording', due: '2031-01-05' });
  await call('DELETE', '/api/db/tasks/demo-t-sharpen');
  await call('POST', '/api/db/notes', { id: 'mine', title: 'My own note', body: 'kept', trashed: false });
  await call('POST', '/api/fs/trash', { path: '/Pictures/Bluebell-bank.png' });
  await call('PUT', '/api/fs/write?path=/Documents/species.csv', 'mine');
  const links = (await call('GET', '/api/links')).links.length;

  server.kill();
  await sleep(300);
  server = await startServer({ dataDir, port });
  await call('POST', '/api/auth/login', credentials);

  const today = iso(new Date());
  const tasks = await call('GET', '/api/db/tasks');
  assert.ok(tasks.filter((t) => !t.done && t.due === today).length >= 2, 'tasks due today');
  assert.equal(tasks.find((t) => t.id === 'demo-t-maya').title, 'Ring Maya, my wording');
  assert.equal(tasks.find((t) => t.id === 'demo-t-maya').due, '2031-01-05');
  assert.ok(!tasks.some((t) => t.id === 'demo-t-sharpen'), 'a deleted task stays deleted');
  assert.ok((await call('GET', '/api/db/events')).some((e) => e.date === today), 'an event today');
  assert.ok((await call('GET', '/api/db/contacts')).some((c) => c.birthday.endsWith(today.slice(5))), 'a birthday today');
  assert.ok((await call('GET', '/api/db/transactions')).some((t) => t.date.startsWith(today.slice(0, 7))), 'spending this month');
  assert.equal((await call('GET', '/api/db/notes')).find((n) => n.id === 'mine').body, 'kept');
  assert.equal((await call('GET', '/api/fs/raw?path=/Documents/species.csv')).replaceAll('"', ''), 'mine');
  assert.equal((await call('GET', '/api/fs/trash')).length, 2);
  assert.equal((await call('GET', '/api/links')).links.length, links);
  assert.ok((await call('GET', '/api/activity')).some((a) => iso(new Date(a.at)) === today), 'history reaches today');
} finally {
  server.kill();
  rmSync(dataDir, { recursive: true, force: true });
}
console.log('demo on a later day: ok');
