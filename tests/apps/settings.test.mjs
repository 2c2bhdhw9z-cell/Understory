/** Settings: the account endpoints (first, over plain HTTP) and then the app in a real browser. */
import { existsSync, mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import net from 'node:net';
import path from 'node:path';
import { startServer, assert } from '../harness.mjs';
import { zip, unzip } from '../../server/lib/zip.js';

const freePort = () => new Promise((resolve) => {
  const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); });
});

async function apiTests() {
  const dataDir = mkdtempSync(path.join(tmpdir(), 'settings-api-'));
  const port = await freePort();
  const server = await startServer({ dataDir, port });

  /** One "browser": its own cookie jar. */
  function browser(agent = 'Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0') {
    let cookie = '';
    return async function call(method, url, body, { raw, headers = { 'X-Understory': '1' } } = {}) {
      const res = await fetch(`http://127.0.0.1:${port}${url}`, {
        method,
        headers: { 'User-Agent': agent, ...(cookie && { Cookie: cookie }), ...headers },
        body: raw ?? (body === undefined ? undefined : JSON.stringify(body)),
      });
      const set = res.headers.get('set-cookie');
      if (set) cookie = set.split(';')[0];
      const bytes = Buffer.from(await res.arrayBuffer());
      let data = bytes;
      try { data = JSON.parse(bytes.toString('utf8')); } catch {}
      return { status: res.status, data, bytes, headers: res.headers };
    };
  }
  const register = async (call, username, password) => (await call('POST', '/api/auth/register', { username, password })).data.user;
  const filesIn = (bytes) => new Map(unzip(bytes).map((e) => [e.name, e.data.toString('utf8')]));

  try {
    const ada = browser();
    const bob = browser('Mozilla/5.0 (Windows NT 10.0) Chrome/140.0 Safari/537.36');
    const anon = browser();
    const adaUser = await register(ada, 'ada', 'adapass');
    const bobUser = await register(bob, 'bob', 'bobpass');

    await ada('PUT', '/api/fs/write?path=/Documents/secret.txt', undefined, { raw: 'ada secret text' });
    await ada('POST', '/api/db/notes', { id: 'n1', title: 'Ada diary', body: 'only for ada' });
    await ada('PUT', '/api/reminders/r1', { at: Date.now() + 3_600_000, title: 'Ada reminder' });

    // Every new endpoint needs a sign-in, and writes need the same-origin header.
    const routes = [['GET', '/api/account'], ['PATCH', '/api/account/profile'], ['POST', '/api/account/password'], ['GET', '/api/account/sessions'],
      ['DELETE', '/api/account/sessions/x'], ['POST', '/api/account/sessions/end-others'], ['POST', '/api/account/delete'],
      ['GET', '/api/account/storage'], ['GET', '/api/account/export'], ['POST', '/api/account/import']];
    for (const [method, url] of routes) {
      assert.equal((await anon(method, url)).status, 401, `${method} ${url} signed out`);
      if (method !== 'GET') assert.equal((await ada(method, url, {}, { headers: {} })).status, 403, `${method} ${url} without header`);
    }

    // Bob can never reach Ada through them.
    const bobStore = (await bob('GET', '/api/account/storage')).data;
    assert.deepEqual(bobStore.collections, []);
    const bobZip = filesIn((await bob('GET', '/api/account/export')).bytes);
    assert.ok(![...bobZip.values()].some((v) => /ada secret|only for ada|Ada reminder|Ada diary/.test(v)), 'export holds only own data');
    assert.ok(!bobZip.has('files/Documents/secret.txt'));
    const adaSessions = (await ada('GET', '/api/account/sessions')).data;
    const bobSessions = (await bob('GET', '/api/account/sessions')).data;
    assert.equal(adaSessions.length, 1);
    assert.equal(bobSessions.length, 1);
    assert.equal(adaSessions[0].device, 'Firefox on Linux');
    assert.equal(bobSessions[0].device, 'Chrome on Windows');
    assert.equal((await bob('DELETE', `/api/account/sessions/${adaSessions[0].id}`)).status, 404);
    assert.equal((await bob('POST', '/api/account/sessions/end-others')).data.signedOut, 0);
    assert.equal((await bob('POST', '/api/account/password', { current: 'adapass', password: 'taken over' })).status, 403);
    assert.equal((await bob('POST', '/api/account/delete', { password: 'adapass', confirm: 'ada' })).status, 400);
    assert.equal((await bob('POST', '/api/account/delete', { password: 'adapass', confirm: 'bob' })).status, 403);
    await bob('PATCH', '/api/account/profile', { displayName: 'Bobby', id: adaUser.id, userId: adaUser.id });
    assert.equal((await ada('GET', '/api/auth/me')).data.user.displayName, 'ada');
    assert.equal((await ada('GET', '/api/db/notes')).data.length, 1);

    // Profile validation.
    assert.equal((await ada('PATCH', '/api/account/profile', { displayName: '   ' })).status, 400);
    assert.equal((await ada('PATCH', '/api/account/profile', { displayName: 'x'.repeat(41) })).status, 400);
    assert.equal((await ada('PATCH', '/api/account/profile', { displayName: 'Ada L', color: 'red;}' })).status, 400);
    assert.equal((await ada('GET', '/api/auth/me')).data.user.displayName, 'ada', 'a rejected change changes nothing');

    // A locked screen gives nothing away.
    await ada('POST', '/api/auth/lock', {});
    for (const [method, url] of routes) assert.equal((await ada(method, url)).status, 423, `${method} ${url} locked`);
    await ada('POST', '/api/auth/unlock', { password: 'adapass' });

    // Export holds files and collections; importing it back changes nothing.
    await ada('POST', '/api/db/habits', { id: 'h1', name: 'Water plants', days: {} });
    const secret = (await ada('GET', '/api/fs/stat?path=/Documents/secret.txt')).data;
    assert.equal((await ada('POST', '/api/links', { a: 'doc:notes:n1', b: `file:${secret.id}` })).status, 200);
    const exported = (await ada('GET', '/api/account/export')).bytes;
    const inside = filesIn(exported);
    assert.equal(inside.get('files/Documents/secret.txt'), 'ada secret text');
    assert.ok(inside.has('files/Pictures/'), 'empty folders are kept');
    assert.equal(JSON.parse(inside.get('collections/notes.json'))[0].title, 'Ada diary');
    assert.ok(![...inside.values()].some((v) => /"hash"|"salt"/.test(v)), 'no password material in the export');
    const importZip = (call, data, query = '') => call('POST', `/api/account/import${query}`, undefined, { raw: data });
    let r = (await importZip(ada, exported)).data;
    assert.deepEqual([r.files.added, r.files.copied, r.items.added, r.items.copied, r.folders], [0, 0, 0, 0, 0]);
    assert.equal(r.items.same, 2);

    // Changed items are never written over: a copy appears once, however often you import.
    await ada('PATCH', '/api/db/notes/n1', { body: 'edited after the export' });
    await ada('PUT', '/api/fs/write?path=/Documents/secret.txt', undefined, { raw: 'edited file' });
    r = (await importZip(ada, exported, '?preview=1')).data;
    assert.deepEqual([r.preview, r.files.copied, r.items.copied], [true, 1, 1]);
    assert.equal((await ada('GET', '/api/db/notes')).data.length, 1, 'a preview changes nothing');
    r = (await importZip(ada, exported, '?conflicts=skip')).data;
    assert.deepEqual([r.files.skipped, r.items.skipped], [1, 1]);
    assert.equal((await ada('GET', '/api/db/notes')).data.length, 1);
    await importZip(ada, exported);
    r = (await importZip(ada, exported)).data;
    assert.deepEqual([r.files.added, r.files.copied, r.items.added, r.items.copied], [0, 0, 0, 0]);
    const notes = (await ada('GET', '/api/db/notes')).data;
    assert.equal(notes.length, 2);
    assert.equal(notes.find((n) => n.id === 'n1').body, 'edited after the export');
    assert.equal(notes.find((n) => n.id !== 'n1').title, 'Ada diary (imported)');
    assert.equal((await ada('GET', '/api/fs/raw?path=/Documents/secret.txt')).bytes.toString(), 'edited file');
    assert.equal((await ada('GET', '/api/fs/raw?path=/Documents/secret%20(imported).txt')).bytes.toString(), 'ada secret text');

    // Into a fresh account everything arrives, links included. (Bob was handed the file.)
    const eve = browser();
    await register(eve, 'eve', 'evepass');
    r = (await importZip(eve, exported, '?settings=1')).data;
    assert.deepEqual([r.files.added, r.items.added, r.reminders, r.links, r.settingsRestored], [1, 2, 1, 1, true]);
    assert.equal((await eve('GET', '/api/db/notes')).data[0].body, 'only for ada');
    assert.equal((await eve('GET', '/api/links')).data.links.length, 1);

    // Hostile and broken files.
    const hostile = zip([
      { name: 'understory-export.json', data: Buffer.from(JSON.stringify({ format: 'understory-export', version: 1 })) },
      { name: 'files/../../escaped.txt', data: Buffer.from('out') },
      { name: 'files/a/../../../escaped2.txt', data: Buffer.from('out') },
      { name: 'files/fine.txt', data: Buffer.from('fine') },
      { name: 'collections/..%2f..%2fusers.json', data: Buffer.from('[]') },
      { name: 'collections/notes.json', data: Buffer.from(JSON.stringify([{ id: '__proto__', title: 'x' }, { id: '../x' }, null, 5])) },
    ]);
    r = (await importZip(bob, hostile)).data;
    assert.equal(r.files.added, 1);
    assert.equal(r.items.added, 0);
    assert.equal(r.invalid, 6);
    assert.ok(!existsSync(path.join(dataDir, 'escaped.txt')) && !existsSync(path.join(dataDir, 'u', 'escaped.txt')));
    assert.equal((await importZip(bob, Buffer.from('not a zip at all'))).status, 400);
    assert.equal((await importZip(bob, zip([{ name: 'a.txt', data: Buffer.from('a') }]))).status, 400);
    assert.equal((await importZip(bob, exported.subarray(0, exported.length - 40))).status, 400);
    const damaged = Buffer.from(exported);
    damaged.fill(0xff, 40, 90);
    assert.equal((await importZip(bob, damaged)).status, 400);

    // Changing the password keeps this session and ends the others.
    const laptop = browser();
    await laptop('POST', '/api/auth/login', { username: 'ada', password: 'adapass' });
    const phone = browser('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Version/18.0 Mobile Safari/604.1');
    await phone('POST', '/api/auth/login', { username: 'ada', password: 'adapass' });
    let sessions = (await ada('GET', '/api/account/sessions')).data;
    assert.equal(sessions.length, 3);
    assert.equal(sessions.filter((s) => s.current).length, 1);
    assert.ok(sessions.some((s) => s.device === 'Safari on iPhone' && s.mobile));
    const phoneId = sessions.find((s) => s.mobile).id;
    assert.equal((await ada('DELETE', `/api/account/sessions/${sessions[0].id}`)).status, 400, 'not the current one');
    assert.equal((await ada('DELETE', `/api/account/sessions/${phoneId}`)).status, 200);
    assert.equal((await phone('GET', '/api/db/notes')).status, 401);
    assert.equal((await laptop('GET', '/api/db/notes')).status, 200);
    assert.equal((await ada('POST', '/api/account/password', { current: 'wrong', password: 'newpass1' })).status, 403);
    assert.equal((await ada('POST', '/api/account/password', { current: 'adapass', password: 'abc' })).status, 400);
    assert.equal((await ada('POST', '/api/account/password', { current: 'adapass', password: 'newpass1' })).data.signedOut, 1);
    assert.equal((await laptop('GET', '/api/db/notes')).status, 401);
    assert.equal((await ada('GET', '/api/db/notes')).status, 200);
    assert.equal((await anon('POST', '/api/auth/login', { username: 'ada', password: 'adapass' })).status, 401);
    assert.equal((await browser()('POST', '/api/auth/login', { username: 'ada', password: 'newpass1' })).status, 200);

    // Guessing is slowed down.
    let status = 0;
    for (let i = 0; i < 11; i++) status = (await eve('POST', '/api/account/delete', { password: 'guess' + i, confirm: 'eve' })).status;
    assert.equal(status, 429);

    // The shared demo account keeps its password, or the demo button would stop working.
    const demo = browser();
    await register(demo, 'demo', 'understory');
    assert.equal((await demo('POST', '/api/account/password', { current: 'understory', password: 'mine now' })).status, 403);

    // Deleting removes every trace of that account and nobody else's.
    await bob('PUT', '/api/fs/write?path=/Documents/bob.txt', undefined, { raw: 'bob' });
    await bob('POST', '/api/db/notes', { title: 'Bob note' });
    assert.ok(existsSync(path.join(dataDir, 'u', bobUser.id, 'db', 'notes.json')));
    assert.equal((await bob('POST', '/api/account/delete', { password: 'bobpass', confirm: 'BOB' })).status, 200);
    assert.ok(!existsSync(path.join(dataDir, 'u', bobUser.id)), 'data folder gone');
    assert.ok(!readFileSync(path.join(dataDir, 'users.json'), 'utf8').includes(bobUser.id));
    assert.ok(!readFileSync(path.join(dataDir, 'sessions.json'), 'utf8').includes(bobUser.id));
    assert.equal((await bob('GET', '/api/db/notes')).status, 401);
    assert.equal((await anon('POST', '/api/auth/login', { username: 'bob', password: 'bobpass' })).status, 401);
    assert.equal((await ada('GET', '/api/db/notes')).data.length, 2);
    await register(browser(), 'bob', 'again1');
  } catch (e) {
    console.error(server.log());
    throw e;
  } finally {
    server.kill();
    rmSync(dataDir, { recursive: true, force: true });
  }
}

await apiTests();
console.log('settings api ok');
