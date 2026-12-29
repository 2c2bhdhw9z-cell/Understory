/**
 * Security: another user, a signed-out client and a locked client try every endpoint, hostile files and names are
 * rendered, and nothing of one person's stays in the browser or on screen for the next.
 */
import { mkdtempSync, rmSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer, withOS, until, sleep, assert } from '../harness.mjs';
import { zip, unzip } from '../../server/lib/zip.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SECRET = 'ADA-SECRET-7781';

const freePort = () => new Promise((resolve) => {
  const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); });
});

/** Every route the server declares, read from its source so a new one cannot slip past this test. */
function declaredRoutes() {
  const files = ['server/index.js', 'server/lib/links.js', ...readdirSync(path.join(root, 'server/modules')).map((f) => `server/modules/${f}`)];
  return files.flatMap((f) => [...readFileSync(path.join(root, f), 'utf8').matchAll(/\broute\('(GET|POST|PUT|PATCH|DELETE)', '([^']+)'/g)]
    .map((m) => ({ method: m[1], path: m[2] }))).filter((r) => !r.path.startsWith('/api/x/')); // the doc comment's example
}
const PUBLIC = new Set(['GET /api/health', 'POST /api/auth/register', 'POST /api/auth/login']);
const WHILE_LOCKED = new Set(['POST /api/auth/logout', 'GET /api/auth/me', 'POST /api/auth/lock', 'POST /api/auth/unlock']);

async function apiTests() {
  const dataDir = mkdtempSync(path.join(tmpdir(), 'security-api-'));
  const port = await freePort();
  let server = await startServer({ dataDir, port });
  const base = `http://127.0.0.1:${port}`;

  /** One "browser": its own cookie jar. */
  function browser() {
    let cookie = '';
    const call = async (method, url, body, { raw, headers = {}, bare = false } = {}) => {
      const res = await fetch(base + url, {
        method,
        headers: { ...(!bare && { 'X-Understory': '1' }), ...(cookie && { Cookie: cookie }), ...headers },
        body: raw ?? (body === undefined ? undefined : JSON.stringify(body)),
      });
      const set = res.headers.get('set-cookie');
      if (set) cookie = set.split(';')[0];
      if (url.startsWith('/api/events') && res.ok) return { status: res.status, stream: res };
      const bytes = Buffer.from(await res.arrayBuffer());
      let data = bytes.toString('utf8');
      try { data = JSON.parse(data); } catch {}
      return { status: res.status, data, bytes, headers: res.headers };
    };
    call.cookie = () => cookie;
    return call;
  }

  /** Collects what an event stream receives. */
  function listen(call) {
    const abort = new AbortController();
    const seen = { text: '' };
    fetch(`${base}/api/events?client=t`, { headers: { Cookie: call.cookie() }, signal: abort.signal }).then(async (res) => {
      for await (const chunk of res.body) seen.text += Buffer.from(chunk).toString('utf8');
    }).catch(() => {});
    seen.stop = () => abort.abort();
    return seen;
  }

  try {
    const ada = browser();
    const bob = browser();
    const adaUser = (await ada('POST', '/api/auth/register', { username: 'ada', password: 'secret1' })).data.user;
    await bob('POST', '/api/auth/register', { username: 'bob', password: 'secret2' });

    const bobStream = listen(bob);
    const adaStream = listen(ada);
    await sleep(200);

    // Ada's data, one of everything.
    const note = (await ada('POST', '/api/db/notes', { title: `${SECRET} plan`, body: SECRET })).data;
    await ada('PUT', `/api/fs/write?path=/Documents/${SECRET}.txt`, undefined, { raw: `${SECRET} v1` });
    const file = (await ada('PUT', `/api/fs/write?path=/Documents/${SECRET}.txt&snapshot=1`, undefined, { raw: `${SECRET} v2` })).data;
    const version = (await ada('GET', `/api/fs/versions?path=${encodeURIComponent(file.path)}`)).data[0].v;
    await ada('PUT', '/api/fs/write?path=/Documents/gone.txt', undefined, { raw: SECRET });
    const trashed = (await ada('POST', '/api/fs/trash', { path: '/Documents/gone.txt' })).data;
    const link = (await ada('POST', '/api/links', { a: `doc:notes:${note.id}`, b: `file:${file.id}` })).data;
    await ada('PUT', '/api/reminders/r1', { at: Date.now() + 3600_000, title: SECRET });
    const notice = (await ada('POST', '/api/notifications', { title: SECRET })).data;
    await ada('PUT', '/api/prefs/forage', { searches: [SECRET] });
    const session = (await ada('GET', '/api/account/sessions')).data[0];
    await until(() => adaStream.text.includes(SECRET), 'ada hears her own events');

    // A second user, with every id and path Ada has, gets none of it.
    const attempts = [
      ['GET', `/api/db/notes/${note.id}`], ['PATCH', `/api/db/notes/${note.id}`, { title: 'x' }], ['DELETE', `/api/db/notes/${note.id}`],
      ['GET', `/api/fs/stat?path=${encodeURIComponent(file.path)}`], ['GET', `/api/fs/stat?id=${file.id}`],
      ['GET', `/api/fs/raw?path=${encodeURIComponent(file.path)}`], ['GET', `/api/fs/raw?path=/../${adaUser.id}/fs.json`],
      ['GET', `/api/fs/versions?path=${encodeURIComponent(file.path)}`], ['GET', `/api/fs/version?path=${encodeURIComponent(file.path)}&v=${version}`],
      ['POST', '/api/fs/version/restore', { path: file.path, v: version }], ['POST', '/api/fs/restore', { id: trashed.id }],
      ['POST', '/api/fs/purge', { id: trashed.id }], ['POST', '/api/fs/copy', { from: file.path, to: '/mine.txt' }],
      ['POST', '/api/links', { a: `doc:notes:${note.id}`, b: `file:${file.id}` }],
      ['DELETE', `/api/account/sessions/${session.id}`],
    ];
    for (const [method, url, body] of attempts) {
      const res = await bob(method, url, body);
      assert.ok([400, 404].includes(res.status), `bob ${method} ${url} → ${res.status}`);
      assert.ok(!JSON.stringify(res.data).includes(`${SECRET} v`), `bob ${method} ${url} leaks`);
    }
    await bob('DELETE', `/api/links/${link.id}`);
    await bob('DELETE', `/api/notifications/${notice.id}`);
    await bob('DELETE', '/api/reminders/r1');
    for (const url of ['/api/db/notes', '/api/fs/all', '/api/fs/trash', `/api/search?q=${SECRET}`, '/api/links', `/api/links?ref=doc:notes:${note.id}`,
      '/api/activity', '/api/notifications', '/api/reminders', '/api/prefs/forage', '/api/account/sessions', '/api/account/storage', '/api/settings']) {
      const res = await bob('GET', url);
      assert.equal(res.status, 200, url);
      assert.ok(!JSON.stringify(res.data).includes(SECRET), `bob sees ada in ${url}`);
    }
    const bobZip = (await bob('GET', '/api/account/export')).bytes;
    assert.ok(unzip(bobZip).every((e) => !e.name.includes(SECRET) && !e.data.toString('utf8').includes(SECRET)), 'bob export holds ada data');
    assert.ok(!bobStream.text.includes(SECRET) && !bobStream.text.includes(note.id), 'bob hears ada events');
    assert.equal((await ada('GET', '/api/links')).data.links.length, 1, 'bob cannot unlink');
    assert.equal((await ada('GET', '/api/notifications')).data.filter((n) => n.id === notice.id).length, 1);
    assert.equal((await ada('GET', '/api/reminders')).data.length, 1);
    // Mail drafts, attachments and direct messages belong to their owners alone.
    const carol = browser();
    const carolUser = (await carol('POST', '/api/auth/register', { username: 'carol', password: 'secret4' })).data.user;
    const draft = (await ada('POST', '/api/mail/drafts', { subject: SECRET, body: SECRET })).data;
    const att = (await ada('POST', `/api/mail/drafts/${draft.id}/attach`, { path: file.path })).data.attachments[0];
    const dm = (await ada('POST', '/api/chat/dm', { userId: carolUser.id })).data;
    const said = (await ada('POST', `/api/chat/rooms/${dm.id}/messages`, { text: SECRET })).data;
    const room = `/api/chat/rooms/${dm.id}`;
    for (const [method, url, body] of [
      ['PUT', `/api/mail/drafts/${draft.id}`, { body: 'x' }], ['POST', `/api/mail/drafts/${draft.id}/send`, { to: ['bob'] }],
      ['POST', `/api/mail/drafts/${draft.id}/attach`, { path: '/Documents' }], ['DELETE', `/api/mail/drafts/${draft.id}/attach/${att.id}`],
      ['POST', '/api/mail/drafts', { forwardOf: draft.id }], ['PATCH', `/api/mail/${draft.id}`, { read: true }], ['DELETE', `/api/mail/${draft.id}`],
      ['GET', `/api/mail/${draft.id}/att/${att.id}`], ['POST', `/api/mail/${draft.id}/att/${att.id}/save`, {}],
      ['GET', `${room}/messages`], ['POST', `${room}/messages`, { text: 'x' }], ['PATCH', `${room}/messages/${said.id}`, { text: 'x' }],
      ['DELETE', `${room}/messages/${said.id}`], ['POST', `${room}/messages/${said.id}/react`, { emoji: '\u{1F33F}' }],
      ['POST', `${room}/follow`, { follow: true }], ['POST', `${room}/typing`, {}], ['POST', `${room}/read`, {}], ['POST', '/api/chat/viewing', { room: dm.id }], ['DELETE', room],
    ]) {
      const res = await bob(method, url, body);
      assert.equal(res.status, 404, `bob ${method} ${url}`);
    }
    for (const url of ['/api/mail', '/api/chat', `/api/chat/search?q=${SECRET}`, '/api/notifications']) {
      assert.ok(!JSON.stringify((await bob('GET', url)).data).includes(SECRET), `bob sees ada in ${url}`);
    }
    await sleep(200);
    assert.ok(!bobStream.text.includes(SECRET) && !bobStream.text.includes(dm.id), 'bob hears the direct message');
    bobStream.stop();

    // Signed out: everything but health, register and sign-in says 401.
    const nobody = browser();
    const routes = declaredRoutes();
    assert.ok(routes.length > 50, `found ${routes.length} routes`);
    const url = (r) => r.path.replace(':c', 'notes').replace(':id', note.id).replace(':app', 'forage');
    for (const r of routes) {
      if (PUBLIC.has(`${r.method} ${r.path}`)) continue;
      const res = await nobody(r.method, url(r), r.method === 'GET' ? undefined : {});
      assert.equal(res.status, 401, `signed out: ${r.method} ${r.path}`);
    }

    // Cross-site requests cannot add the header, so nothing can be changed without it.
    for (const r of routes.filter((x) => x.method !== 'GET')) {
      assert.equal((await ada(r.method, url(r), {}, { bare: true })).status, 403, `no header: ${r.method} ${r.path}`);
    }

    // Locked: only unlock, lock, sign out and "who am I" answer, and the open event stream goes quiet.
    await ada('POST', '/api/auth/lock', {});
    for (const r of routes) {
      if (PUBLIC.has(`${r.method} ${r.path}`) || WHILE_LOCKED.has(`${r.method} ${r.path}`)) continue;
      const res = await ada(r.method, url(r), r.method === 'GET' ? undefined : {});
      assert.equal(res.status, 423, `locked: ${r.method} ${r.path}`);
    }
    const me = await ada('GET', '/api/auth/me');
    assert.equal(me.data.locked, true);
    assert.ok(!JSON.stringify(me.data).includes(SECRET));
    const before = adaStream.text.length;
    const ada2 = browser();
    await ada2('POST', '/api/auth/login', { username: 'ada', password: 'secret1' });
    await ada2('POST', '/api/db/notes', { title: `${SECRET} while locked` });
    await sleep(300);
    assert.ok(!adaStream.text.slice(before).includes('while locked'), 'locked session hears events');
    adaStream.stop();
    assert.equal((await ada('POST', '/api/auth/unlock', { password: 'secret1' })).status, 200);

    // A page that names another person than the cookie is refused.
    assert.equal((await bob('GET', '/api/db/notes', undefined, { headers: { 'X-Understory-User': adaUser.id } })).status, 401);
    assert.equal((await bob('POST', '/api/db/notes', { title: 'x' }, { headers: { 'X-Understory-User': adaUser.id } })).status, 401);
    assert.equal((await bob('GET', `/api/events?user=${adaUser.id}`)).status, 401);

    // Stored HTML and SVG are served sandboxed, so their scripts never run as the OS.
    for (const [name, body] of [['x.html', '<script>parent.pwned=1</script>'], ['x.svg', '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>']]) {
      await ada('PUT', `/api/fs/write?path=/${name}`, undefined, { raw: body });
      const res = await ada('GET', `/api/fs/raw?path=/${name}`);
      assert.match(res.headers.get('content-security-policy'), /^sandbox;/);
      assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    }

    // Object.prototype is not a document, a file or a link end; odd bodies are refused, not crashes.
    for (const id of ['__proto__', 'constructor', 'toString']) {
      assert.equal((await ada('GET', `/api/fs/stat?id=${id}`)).status, 404, id);
      assert.equal((await ada('GET', `/api/db/notes/${id}`)).status, 404, id);
      assert.equal((await ada('POST', '/api/links', { a: `file:${id}`, b: `file:${file.id}` })).status, 400, id);
      assert.equal((await ada('POST', '/api/fs/purge', { id })).status, 404, id);
    }
    assert.equal((await ada('POST', '/api/db/notes', { id: '__proto__' })).status, 400);
    assert.equal((await ada('PUT', '/api/reminders/__proto__', { at: Date.now() })).status, 400);
    for (const [method, url2] of [['POST', '/api/auth/login'], ['POST', '/api/auth/unlock'], ['POST', '/api/fs/mkdir'], ['POST', '/api/db/notes']]) {
      assert.equal((await ada(method, url2, null)).status, 400, `null body ${url2}`);
    }
    assert.equal((await ada('GET', '/..%2f..%2fserver/index.js')).status, 404);

    // Huge and hostile inputs.
    const deep = '/d'.repeat(5000);
    assert.equal((await ada('POST', '/api/fs/mkdir', { path: deep })).status, 400);
    assert.equal((await ada('PUT', `/api/fs/write?path=${'/d'.repeat(60)}/f.txt`, undefined, { raw: 'x' })).status, 400);
    assert.equal((await ada('POST', '/api/db/notes', undefined, { raw: `{"body":"${'x'.repeat(9 * 1024 * 1024)}"}` })).status, 413);
    const big = (await ada('POST', '/api/notifications', { title: 'big', args: { x: 'y'.repeat(100_000) }, app: { a: 1 } })).data;
    assert.deepEqual([big.app, big.args], [null, null]);

    // A reminder far in the past must not freeze the server or block other people's reminders.
    for (const at of [-1e300, -8.6e15, 1e300]) assert.equal((await ada('PUT', '/api/reminders/bad', { at, repeat: 'daily' })).status, 400, String(at));
    await bob('PUT', '/api/reminders/due', { at: Date.now() - 1000, title: 'bob is due' });
    await until(async () => (await bob('GET', '/api/notifications')).data.some((n) => n.title === 'bob is due'), 'bob reminder fires');

    // A zip that tries to climb out of the user's own space stays inside it.
    const marker = { format: 'understory-export', version: 1, files: [] };
    const hostile = zip([
      { name: 'understory-export.json', data: Buffer.from(JSON.stringify(marker)) },
      { name: 'files/../../../users.json', data: Buffer.from('{}') },
      { name: 'files/a/../../escape.txt', data: Buffer.from('x') },
      { name: `files/${'d/'.repeat(3000)}f.txt`, data: Buffer.from('x') },
      { name: 'collections/../../sessions.json', data: Buffer.from('[]') },
      { name: 'collections/__proto__.json', data: Buffer.from('[{"id":"constructor","title":"c"},{"id":"__proto__"}]') },
      { name: 'prefs/../../users.json', data: Buffer.from('{}') },
    ]);
    const imported = await bob('POST', '/api/account/import', undefined, { raw: hostile });
    assert.equal(imported.status, 200, JSON.stringify(imported.data));
    assert.ok(imported.data.invalid >= 3, JSON.stringify(imported.data));
    assert.equal((await ada('GET', '/api/auth/me')).status, 200, 'accounts untouched');
    assert.deepEqual(readdirSync(dataDir).filter((f) => f !== 'shared').sort(), ['sessions.json', 'u', 'users.json']); // shared/ is chat's

    // The demo is open to anyone, so one visitor cannot shut out, rename or wipe what others share through it.
    const cred = { username: 'demo', password: 'understory' };
    const visitor = browser();
    const other = browser();
    await visitor('POST', '/api/auth/register', cred);
    await other('POST', '/api/auth/login', cred);
    for (const [method, url2, body] of [
      ['POST', '/api/account/password', { current: 'understory', password: 'mine now' }],
      ['POST', '/api/account/delete', { password: 'understory', confirm: 'demo' }],
      ['PATCH', '/api/account/profile', { displayName: 'Your Bank' }],
      ['POST', '/api/account/sessions/end-others', {}],
      ['DELETE', `/api/account/sessions/${(await other('GET', '/api/account/sessions')).data[0].id}`],
    ]) assert.equal((await visitor(method, url2, body)).status, 403, `demo ${method} ${url2}`);
    assert.equal((await visitor('GET', '/api/account/sessions')).data.length, 1, 'demo sees other visitors');
    assert.equal((await visitor('DELETE', '/api/chat/rooms/demo-willow-brook')).status, 403);
    const shared = (await visitor('POST', '/api/chat/rooms', { name: 'meet' })).data;
    await bob('POST', `/api/chat/rooms/${shared.id}/messages`, { text: 'bob was here' });
    assert.equal((await visitor('DELETE', `/api/chat/rooms/${shared.id}`)).status, 403, 'demo wipes bob');
    for (let i = 0; i < 12; i++) {
      await nobody('POST', '/api/auth/login', { username: 'demo', password: 'no' });
      await visitor('POST', '/api/auth/unlock', { password: 'no' });
    }
    assert.equal((await other('POST', '/api/auth/login', cred)).status, 200, 'demo button blocked by wrong guesses');
    await other('POST', '/api/auth/lock', {});
    assert.equal((await other('POST', '/api/auth/unlock', { password: 'understory' })).status, 200);

    assert.equal((await nobody('POST', '/api/auth/register', { username: 'Understory', password: 'mine' })).status, 409, 'system mail name');

    // Other sites cannot frame the desktop.
    assert.match((await nobody('GET', '/')).headers.get('content-security-policy'), /frame-ancestors 'self'/);

    // A token left unused past the cookie's lifetime stops working on the server, not only in the browser.
    server.kill();
    await sleep(200);
    const sessionsFile = path.join(dataDir, 'sessions.json');
    const sessions = JSON.parse(readFileSync(sessionsFile, 'utf8'));
    for (const s of Object.values(sessions)) if (s.userId === adaUser.id) s.lastSeen -= 31 * 86_400_000;
    writeFileSync(sessionsFile, JSON.stringify(sessions));
    server = await startServer({ dataDir, port });
    assert.equal((await ada('GET', '/api/db/notes')).status, 401, 'idle session');
    assert.equal((await ada('POST', '/api/auth/login', { username: 'ada', password: 'secret1' })).status, 200);

    // Wrong sign-ins cannot use up somebody else's unlock attempts.
    for (let i = 0; i < 12; i++) await nobody('POST', '/api/auth/login', { username: `unlock:${adaUser.id}`, password: 'no' });
    await ada('POST', '/api/auth/lock', {});
    assert.equal((await ada('POST', '/api/auth/unlock', { password: 'secret1' })).status, 200);
  } finally {
    server.kill();
    rmSync(dataDir, { recursive: true, force: true });
  }
}

async function browserTests() {
  await withOS(async (os) => {
    const { page } = os;
    const stale = await os.newPage({ context: page.context() }); // an old sign-in tab left open
    await stale.goto(os.base);
    await stale.getByRole('button', { name: 'Create an account' }).waitFor();
    await os.register('ada');

    // Hostile Markdown keeps no styles, forms, borrowed classes or ways to leave the page.
    const hostile = [
      '<style>body{display:none}</style>', '<div class="gate lock-screen" style="position:fixed;inset:0">Locked</div>',
      '<form action="https://evil.example"><input type="password"><button>Unlock</button></form>',
      '<map name="m"><area href="https://evil.example"></map>', '<svg><a xlink:href="https://evil.example"><text>go</text></a></svg>',
      '<img src=x onerror="window.pwned=1">', '<a href="javascript:window.pwned=1">a</a>', '<iframe src="/"></iframe>',
      '', '```js', 'x', '```', '', '- [x] done', '', '[[Target]] #tag',
    ].join('\n');
    const [shared, notes] = await page.evaluate(async (text) => [
      (await import('/core/ui.js')).markdown(text),
      (await import('/apps/notes/render.js')).renderPreview(text),
    ], hostile);
    for (const [name, html] of [['shared', shared], ['notes', notes]]) {
      assert.doesNotMatch(html, /<style|<form|<button|<area[^>]*href|<iframe|onerror|javascript:|gate|style=|xlink:href/i, name);
      assert.match(html, /language-js/, name);
      assert.match(html, /type="checkbox"/, name);
    }
    const written = await page.evaluate(async () => {
      const box = document.createElement('div');
      box.append((await import('/apps/writer/doc.js')).sanitize('<ul class="checklist"><li class="gate">x</li></ul>'));
      return box.innerHTML;
    });
    assert.equal(written, '<ul class="checklist"><li>x</li></ul>', 'an app with its own allow-list is left alone');
    assert.match(notes, /notes-wiki/);
    assert.match(notes, /notes-tag/);

    // Hostile names and titles are text everywhere.
    const evil = '<img src=x onerror=window.pwned=1>';
    await os.api('POST', '/api/db/notes', { title: `${evil} ${SECRET}`, body: evil });
    await os.api('PUT', `/api/fs/write?path=${encodeURIComponent(`/Documents/${evil}.md`)}`, evil);
    await os.api('POST', '/api/notifications', { title: `${evil} ${SECRET}`, body: evil });
    await page.locator('.toast').filter({ hasText: SECRET }).first().waitFor();
    await page.locator('.garden-plant').first().focus();
    await page.getByRole('button', { name: /^Notifications/ }).click();
    await page.locator('.notif').filter({ hasText: SECRET }).first().waitFor();
    await page.keyboard.press('Escape');
    await page.keyboard.press('Control+k');
    await page.getByLabel('Search everything').fill('onerror');
    await page.locator('.palette-item').filter({ hasText: SECRET }).first().waitFor();
    await page.keyboard.press('Escape');
    const files = await os.open('files', { path: '/Documents' });
    await files.getByText(`${evil}.md`).first().click();
    await sleep(500);
    assert.equal(await page.evaluate(() => window.pwned), undefined);
    assert.equal(await page.locator('img[src="x"]').count(), await page.locator('.files-markdown img[src="x"]').count(), 'only the sanitised preview holds it');

    // Files other people can send (a deck, an SVG) stay inert: no markup from a slide field, no SVG on an OS-origin address.
    const deck = await page.evaluate(async () => (await import('/apps/slides/model.js')).parseDeck(JSON.stringify({ slides: [{ transition: '"><script>x</scr' + 'ipt>' }] })).slides[0].transition);
    assert.equal(deck, '');
    await os.api('PUT', '/api/fs/write?path=/Pictures/bad.svg', '<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"><script>alert(1)</script></svg>');
    const thumb = await page.evaluate(async () => {
      const { fs } = await import('/core/data.js');
      return (await import('/apps/files/lib/thumbs.js')).loadThumb({ fs }, await fs.stat('/Pictures/bad.svg'));
    });
    assert.match(thumb, /^data:image\/svg/);

    // Code a person runs (Code previews, Terminal js) lives in a sandboxed frame, which cannot read the account.
    const reach = await page.evaluate(() => new Promise((resolve) => {
      const frame = document.createElement('iframe');
      frame.setAttribute('sandbox', 'allow-scripts allow-forms');
      addEventListener('message', (e) => { if (e.source === frame.contentWindow) { frame.remove(); resolve(e.data); } });
      frame.srcdoc = `<script>(async () => {
        const out = [];
        for (const init of [{ credentials: 'include' }, { method: 'POST', credentials: 'include', headers: { 'X-Understory': '1' }, body: '{}' }]) {
          try { const r = await fetch('${location.origin}/api/db/notes', init); out.push('read ' + r.status + ' ' + (await r.text())); } catch { out.push('blocked'); }
        }
        try { out.push(parent.document.title); } catch { out.push('blocked'); }
        parent.postMessage(out, '*');
      })()</scr` + `ipt>`;
      document.body.append(frame);
    }));
    assert.deepEqual(reach, ['blocked', 'blocked', 'blocked']);
    for (let i = os.errors.length - 1; i >= 0; i--) if (os.errors[i].includes("origin 'null'")) os.errors.splice(i, 1); // the refusals themselves

    // Nothing of the user's is kept in the browser apart from the HttpOnly session cookie.
    const kept = await page.evaluate(async () => [localStorage.length, sessionStorage.length, (await indexedDB.databases()).length, (await caches.keys()).length, document.cookie]);
    assert.deepEqual(kept, [0, 0, 0, 0, '']);

    // The lock screen shows nothing of the desktop, not even a message that was up.
    await os.api('POST', '/api/notifications', { title: `${SECRET} toast` });
    await page.locator('.toast').filter({ hasText: `${SECRET} toast` }).waitFor();
    await page.evaluate((title) => { navigator.mediaSession.metadata = new MediaMetadata({ title }); }, SECRET);
    await page.keyboard.press('Alt+l');
    await page.getByRole('button', { name: 'Unlock' }).waitFor();
    assert.ok(!(await page.locator('body').innerText()).includes(SECRET), 'lock screen leaks');
    assert.equal(await page.evaluate(() => navigator.mediaSession.metadata), null, 'system media controls still name a song');
    await page.reload();
    await page.getByRole('button', { name: 'Unlock' }).waitFor();
    assert.ok(!(await page.content()).includes(SECRET), 'locked reload leaks');
    await page.getByLabel('Password').fill('secret1');
    await page.getByRole('button', { name: 'Unlock' }).click();
    await page.locator('.dock').waitFor();

    // A live stream the server refused while locked is opened again after unlock, so later locks still arrive.
    const second = await os.newPage({ context: page.context() });
    let streams = 0;
    await second.route('**/api/events*', (route) => (streams++ ? route.continue() : route.fulfill({ status: 423, contentType: 'application/json', body: '{}' })));
    await second.goto(os.base);
    await second.locator('.dock').waitFor();
    await until(() => streams === 1, 'the stream is refused once');
    await sleep(2000);
    assert.equal(streams, 1, 'the browser does not retry by itself');
    await second.evaluate(async () => (await import('/core/bus.js')).bus.emit('unlocked'));
    await until(() => streams === 2, 'the stream is opened again');
    await second.close();

    // A tab whose reload is held up by a "leave page?" prompt (unsaved text) must still drop the desktop.
    const held = await os.newPage({ context: page.context() });
    await held.goto(os.base);
    await held.locator('.dock').waitFor();
    await held.locator('.wallpaper').click({ position: { x: 5, y: 300 }, force: true });
    await held.evaluate(async () => {
      addEventListener('beforeunload', (e) => e.preventDefault());
      (await import('/core/dialogs.js')).toast('ADA-SECRET-7781 held', { duration: 60_000 });
    });
    let prompted = false;
    held.on('dialog', (d) => { prompted = true; d.dismiss().catch(() => {}); }); // every time, or Playwright accepts the next one

    // Someone else signs in from the old tab: Ada's desktop goes away instead of carrying on as them.
    await stale.getByRole('button', { name: 'Create an account' }).click();
    await stale.getByLabel('Username').fill('eve');
    await stale.getByLabel('Password').fill('secret3');
    await stale.getByRole('button', { name: 'Create account', exact: true }).click();
    await stale.locator('.dock').waitFor();
    await until(async () => !(await page.content()).includes(SECRET), 'the first tab drops Ada');
    await until(() => prompted, 'the held tab asks before leaving');
    await sleep(500);
    assert.equal(await held.locator('.desktop').isVisible(), false, 'held tab still shows the desktop');
    assert.ok(!(await held.locator('body').innerText()).includes(SECRET), 'held tab still shows a message');
    await held.close();
    assert.equal((await os.api('GET', '/api/db/notes', undefined, stale)).data.length, 0, 'eve has no notes');

    // The shared demo refuses to be renamed, re-passworded or deleted, and lists only the visitor's own session.
    const elsewhere = await os.newPage();
    const demo = await os.newPage();
    for (const p of [elsewhere, demo]) {
      await p.goto(os.base);
      await p.getByRole('button', { name: 'Explore with the demo account' }).click();
      await p.locator('.dock').waitFor();
    }
    await demo.evaluate(async () => (await import('/core/apps.js')).apps.open('settings', { section: 'account' }));
    await demo.getByRole('list', { name: 'Sessions' }).getByRole('listitem').waitFor();
    assert.equal(await demo.getByRole('list', { name: 'Sessions' }).getByRole('listitem').count(), 1);
    await demo.getByLabel('Display name').fill('Your Bank');
    await demo.getByRole('button', { name: 'Save name' }).click();
    await demo.getByText('The shared demo account keeps its name.').waitFor();
    await demo.getByRole('button', { name: 'Delete account…' }).click();
    const dialog = demo.locator('.modal');
    await dialog.getByLabel('Password').fill('understory');
    await dialog.getByRole('textbox', { name: /to confirm/ }).fill('demo');
    await dialog.getByRole('button', { name: 'Delete my account' }).click();
    await dialog.getByText('The shared demo account cannot be deleted.').waitFor();
    for (let i = os.errors.length - 1; i >= 0; i--) if (/status of 403/.test(os.errors[i])) os.errors.splice(i, 1);
    await elsewhere.close();
    await demo.close();

    // Sign out leaves nothing behind, also after Back.
    await os.logout(stale);
    await stale.goBack().catch(() => {});
    await sleep(300);
    assert.ok(!(await stale.content()).includes(SECRET));
  });
}

await apiTests();
console.log('api ok');
await browserTests();
console.log('security.test ok');
