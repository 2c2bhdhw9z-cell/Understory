/** Settings: the account endpoints (first, over plain HTTP) and then the app in a real browser. */
import { existsSync, mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import net from 'node:net';
import path from 'node:path';
import { startServer, withOS, expectText, until, sleep, assert } from '../harness.mjs';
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

// The wallpaper's canvas blur costs seconds per repaint without a GPU; the tests are about Settings, not the scenery.
const noCanvasBlur = (p) => p.addInitScript(() => Object.defineProperty(CanvasRenderingContext2D.prototype, 'filter', { set() {}, get: () => 'none' }));

async function uiTests(tmp) {
  await withOS(async (os) => {
    const { page } = os;
    await noCanvasBlur(page);
    // Count synthesised tones: the only way to "hear" the chime here.
    await page.addInitScript(() => { window.tones = 0; const start = OscillatorNode.prototype.start; OscillatorNode.prototype.start = function (...a) { window.tones++; return start.apply(this, a); }; });
    const tones = () => page.evaluate(() => window.tones);
    const newBrowser = async () => { const p = await os.newPage(); await noCanvasBlur(p); return p; };
    const clock = () => page.locator('.topbar-clock').innerText();
    const rootVar = (name) => page.evaluate((n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim(), name);
    const settings = async (p = page) => (await os.api('GET', '/api/settings', undefined, p)).data;
    const section = async (win, name) => win.getByRole('navigation', { name: 'Settings sections' }).getByRole('button', { name, exact: true }).click();
    const toast = (p, text) => p.locator('.toast', { hasText: text }).first().waitFor();
    const signedOut = (p) => p.getByRole('button', { name: 'Sign in', exact: true }).waitFor();

    await os.register('ada');

    // ---------------- appearance
    await page.locator('.dock [aria-label="Settings"]').click();
    const win = page.locator('.window[data-app="settings"]');
    await win.getByRole('radio', { name: 'Mist' }).click();
    await until(async () => (await page.locator('html').getAttribute('data-theme')) === 'light' && (await settings()).theme === 'light', 'light theme');
    for (const [name, colour] of [['Amber', '#edae49'], ['Lake', '#6cbfdc'], ['Clay', '#e29066'], ['Violet', '#ab9ae8'], ['Berry', '#e07a9d']]) {
      await win.getByRole('radio', { name }).click();
      await until(async () => (await rootVar('--accent')) === colour, `${name} accent`);
    }
    for (const name of ['Plain', 'Snow', 'Rain']) {
      await win.getByRole('radio', { name }).click();
      await until(async () => (await page.locator('.desktop .wallpaper').getAttribute('data-weather')) === name.toLowerCase(), `${name} on the desktop`);
    }
    await win.getByRole('checkbox', { name: 'Living garden' }).click();
    assert.ok(!/[AP]M/.test(await clock()), '24-hour by default');
    await win.getByRole('checkbox', { name: '24-hour clock' }).click();
    await until(async () => /[AP]M/.test(await clock()), '12-hour top bar at once', 1500);
    await win.getByRole('checkbox', { name: 'Sounds' }).click();
    await until(async () => { const s = await settings(); return s.wallpaper === 'rain' && !s.garden && !s.clock24 && !s.sounds && s.accent === 'berry'; }, 'saved');
    // The shell stores open windows shortly after a change; give it that moment.
    const windowSaved = (section) => until(async () => (await os.api('GET', '/api/prefs/shell')).data.windows?.[0]?.args?.section === section, `window saved at ${section}`);
    await windowSaved('appearance');
    await page.reload();
    await win.getByRole('radio', { name: 'Mist' }).waitFor();
    assert.ok(await win.getByRole('radio', { name: 'Mist' }).isChecked());
    assert.ok(await win.getByRole('radio', { name: 'Rain' }).isChecked());
    assert.ok(!(await win.getByRole('checkbox', { name: 'Living garden' }).isChecked()));
    assert.ok(/[AP]M/.test(await clock()), 'clock setting survives a reload');
    await os.shot('settings-appearance-mist');
    await win.getByRole('checkbox', { name: '24-hour clock' }).click();
    await until(async () => !/[AP]M/.test(await clock()), '24-hour again', 1500);
    const before = await tones();
    await win.getByRole('checkbox', { name: 'Sounds' }).click();
    await until(async () => (await tones()) >= before + 2, 'turning sounds on chimes');
    await win.getByRole('checkbox', { name: 'Living garden' }).click();
    await win.getByRole('radio', { name: 'Auto' }).click();
    await page.emulateMedia({ colorScheme: 'light' });
    await page.reload();
    await until(async () => (await page.locator('html').getAttribute('data-theme')) === 'light', 'auto follows the device');
    await page.emulateMedia({ colorScheme: 'dark' });
    await until(async () => (await page.locator('html').getAttribute('data-theme')) === 'dark', 'auto follows a change at once');
    await win.getByRole('radio', { name: 'Dusk' }).click();
    await win.getByRole('radio', { name: 'Moss' }).click();
    await win.getByRole('radio', { name: 'Forest' }).click();
    await os.shot('settings-appearance-dusk');

    // Opening at a section, from the desktop menu and with args.
    await section(win, 'About');
    await page.locator('.desktop-surface').click({ button: 'right', position: { x: 40, y: 200 } });
    await page.getByRole('menuitem', { name: 'Change appearance' }).click();
    await win.getByRole('radiogroup', { name: 'Theme' }).waitFor();
    await os.open('settings', { section: 'storage' });
    await win.getByRole('heading', { name: 'Storage' }).waitFor();
    await windowSaved('storage');
    await page.reload();
    await win.getByRole('heading', { name: 'Storage' }).waitFor();

    // ---------------- account: name and colour
    await section(win, 'Account');
    const nameBox = win.getByLabel('Display name');
    await nameBox.fill('');
    await os.type(nameBox, 'Ada Love');
    await sleep(5500); // the session list reloads meanwhile; typing must be left alone
    await nameBox.pressSequentially('lace', { delay: 60 });
    assert.equal(await nameBox.inputValue(), 'Ada Lovelace');
    await nameBox.press('Enter');
    await toast(page, 'Name saved');
    await until(async () => (await page.locator('.topbar .avatar').getAttribute('title')) === 'Ada Lovelace', 'top bar name', 1500);
    await win.getByRole('radio', { name: 'Teal' }).click();
    await until(async () => /95, 179, 161|#5fb3a1/.test(await page.locator('.topbar .avatar').getAttribute('style')), 'top bar colour', 1500);
    await windowSaved('account');
    await page.reload();
    await expectText(win.getByLabel('Display name'), 'Ada Lovelace');
    assert.ok(await win.getByRole('radio', { name: 'Teal' }).isChecked());

    // ---------------- account: sessions and password
    const laptop = await newBrowser();
    await os.login('ada', 'secret1', laptop);
    const sessions = win.getByRole('list', { name: 'Sessions' });
    await until(async () => (await sessions.getByRole('listitem').count()) === 2, 'two sessions', 8000);
    await expectText(sessions.getByRole('listitem').first(), 'This session');
    await sessions.getByRole('button', { name: 'Sign out' }).click();
    await signedOut(laptop);
    await until(async () => (await sessions.getByRole('listitem').count()) === 1, 'one session');
    await os.login('ada', 'secret1', laptop);
    const all = win.getByRole('button', { name: 'Sign out all other sessions' });
    await until(async () => !(await all.isDisabled()), 'others listed', 8000);
    await all.click();
    await page.locator('.modal').getByRole('button', { name: 'Sign out others' }).click();
    await signedOut(laptop);
    await os.login('ada', 'secret1', laptop);

    await os.type(win.getByLabel('Current password'), 'nope');
    await os.type(win.getByLabel('New password', { exact: true }), 'secret2');
    await os.type(win.getByLabel('Repeat new password'), 'secret3');
    const change = win.getByRole('button', { name: 'Change password' });
    await change.click();
    await expectText(win.getByRole('alert').filter({ hasText: 'match' }), 'do not match');
    await win.getByLabel('Repeat new password').fill('secret2');
    await change.click();
    await expectText(win.getByRole('alert').filter({ hasText: 'Wrong' }), 'Wrong password');
    assert.equal(await win.getByLabel('New password', { exact: true }).inputValue(), 'secret2', 'typed text is kept after an error');
    await win.getByLabel('Current password').fill('secret1');
    await change.click();
    await toast(page, 'Password changed. 1 other session signed out.');
    await signedOut(laptop);
    assert.equal(await win.getByLabel('Current password').inputValue(), '');
    assert.equal((await os.api('GET', '/api/auth/me')).status, 200, 'still signed in here');
    await os.shot('settings-account-dusk');
    await os.api('PATCH', '/api/settings', { theme: 'light' });
    await until(async () => (await page.locator('html').getAttribute('data-theme')) === 'light', 'light');
    await os.shot('settings-account-mist');

    // ---------------- storage
    await page.evaluate(async () => {
      const put = (p, d) => fetch('/api/fs/write?path=' + encodeURIComponent(p), { method: 'PUT', headers: { 'X-Understory': '1' }, body: d });
      await put('/Documents/plan.md', 'Grow ferns. '.repeat(400));
      await put('/Pictures/leaf.png', new Uint8Array(24000));
      await put('/Music/rain.mp3', new Uint8Array(15000));
      await put('/Downloads/seed.bin', new Uint8Array(4000));
      await put('/Documents/old.txt', 'old leaves');
    });
    await os.api('POST', '/api/db/notes', { id: 'n1', title: 'Soil', body: 'Loam and patience' });
    await os.api('POST', '/api/fs/trash', { path: '/Documents/old.txt' });
    await section(win, 'Storage');
    const legend = win.getByRole('list', { name: 'Usage by kind' });
    for (const kind of ['Documents and text', 'Images', 'Audio', 'Other files']) await legend.getByRole('listitem').filter({ hasText: kind }).waitFor();
    await expectText(win.getByRole('table', { name: 'Items in your apps' }), 'Notes');
    await win.getByText('1 item, 10 B').waitFor();
    await os.shot('settings-storage-mist');
    await win.getByRole('button', { name: 'Empty trash' }).click();
    await page.locator('.modal').getByRole('button', { name: 'Empty trash' }).click();
    await toast(page, 'Trash emptied');
    await until(async () => (await os.api('GET', '/api/fs/trash')).data.length === 0, 'trash empty');
    await until(async () => win.getByRole('button', { name: 'Empty trash' }).isDisabled(), 'button disabled');

    // ---------------- export and import
    await section(win, 'Your data');
    const [download] = await Promise.all([page.waitForEvent('download'), win.getByRole('button', { name: 'Download export (.zip)' }).click()]);
    assert.match(download.suggestedFilename(), /^understory-ada-\d{4}-\d\d-\d\d\.zip$/);
    const zipFile = path.join(tmp, 'export.zip');
    await download.saveAs(zipFile);
    const names = unzip(readFileSync(zipFile)).map((e) => e.name);
    for (const name of ['understory-export.json', 'files/Documents/plan.md', 'files/Pictures/leaf.png', 'collections/notes.json', 'settings.json']) assert.ok(names.includes(name), name);

    const choose = async (p, w, file) => {
      const [chooser] = await Promise.all([p.waitForEvent('filechooser'), w.getByRole('button', { name: 'Choose export file…' }).click()]);
      await chooser.setFiles(file);
    };
    await os.api('PATCH', '/api/db/notes/n1', { body: 'Changed after the export' });
    await choose(page, win, zipFile);
    const preview = win.getByRole('region', { name: 'Import preview' });
    await expectText(preview, 'Different from yours: 1 item');
    await os.shot('settings-data-mist');
    await preview.getByRole('button', { name: 'Import' }).click();
    const result = win.getByRole('status', { name: 'Import result' });
    await expectText(result, 'Added copies of 1 item');
    const notes = (await os.api('GET', '/api/db/notes')).data;
    assert.deepEqual(notes.map((n) => n.title).sort(), ['Soil', 'Soil (imported)']);
    await result.getByRole('button', { name: 'Done' }).click();
    await os.api('PUT', '/api/fs/write?path=/Documents/plan.md', 'rewritten since');
    await choose(page, win, zipFile);
    await expectText(preview, 'Different from yours: 1 file');
    await preview.getByRole('radio', { name: /Keep mine/ }).check();
    await preview.getByRole('button', { name: 'Import' }).click();
    await expectText(result, 'Kept your version of 1 file');
    assert.equal((await os.api('GET', '/api/fs/stat?path=/Documents/plan%20(imported).md')).status, 404);
    await result.getByRole('button', { name: 'Done' }).click();
    await choose(page, win, { name: 'holiday.zip', mimeType: 'application/zip', buffer: Buffer.from('not really a zip') });
    await expectText(win.getByRole('alert'), 'not a readable zip');

    // A second account starts empty, and can bring the file in.
    const bob = await newBrowser();
    await os.register('bob', 'bobpass', bob);
    assert.deepEqual((await os.api('GET', '/api/db/notes', undefined, bob)).data, []);
    const bobWin = await os.open('settings', { section: 'storage' }, bob);
    await bobWin.getByText('No files yet').waitFor();
    await bobWin.getByText('Your apps have not saved anything yet.').waitFor();
    const bobNotes = await os.open('notes', {}, bob);
    await sleep(800);
    assert.equal(await bobNotes.getByText('Soil').count(), 0);
    await bobNotes.getByRole('button', { name: 'Close' }).click();
    await section(bobWin, 'Your data');
    await choose(bob, bobWin, zipFile);
    await expectText(bobWin.getByRole('region', { name: 'Import preview' }), 'New here: 4 files and 1 item');
    assert.equal(await bob.locator('html').getAttribute('data-theme'), 'dark');
    await bobWin.getByRole('checkbox', { name: /appearance settings/ }).check();
    await bobWin.getByRole('region', { name: 'Import preview' }).getByRole('button', { name: 'Import' }).click();
    await until(async () => (await bob.locator('html').getAttribute('data-theme')) === 'light', 'imported theme applied');
    await expectText(bobWin.getByRole('status', { name: 'Import result' }), 'Added 4 files');
    assert.equal((await os.api('GET', '/api/fs/stat?path=/Documents/plan.md', undefined, bob)).status, 200);

    // ---------------- notifications
    await section(win, 'Notifications');
    const badge = async () => Number(await page.locator('.topbar-bell .badge').innerText().catch(() => '0'));
    const unread = await badge();
    const quiet = await tones();
    await win.getByRole('button', { name: 'Send a test notification' }).click();
    await toast(page, 'If you can read this');
    await until(async () => (await badge()) === unread + 1, 'bell count');
    await until(async () => (await tones()) >= quiet + 2, 'chime with the notification');
    const upcoming = win.getByRole('list', { name: 'Upcoming reminders' });
    await win.getByText('No reminders coming up').waitFor();
    await win.getByRole('button', { name: 'Remind me in a minute' }).click();
    await upcoming.getByRole('listitem').filter({ hasText: 'Test reminder' }).waitFor();
    await win.getByRole('button', { name: 'Delete reminder Test reminder' }).click();
    await win.getByText('No reminders coming up').waitFor();
    await page.locator('.toast').getByRole('button', { name: 'Undo' }).click();
    await upcoming.getByRole('listitem').filter({ hasText: 'Test reminder' }).waitFor();
    await os.api('PUT', '/api/reminders/soon', { at: Date.now() + 2000, title: 'Fires while you watch' });
    await toast(page, 'Fires while you watch');
    await os.api('PUT', '/api/reminders/weekly', { at: Date.now() + 90 * 60_000, title: 'Water the ferns', body: 'Balcony first', repeat: 'weekly' });
    await upcoming.getByRole('listitem').filter({ hasText: 'Water the ferns' }).waitFor();
    await os.shot('settings-notifications-mist');

    // ---------------- about
    await section(win, 'About');
    await win.getByText('Version 1.0.0').waitFor();
    await win.getByText(/Server running for/).waitFor();
    await expectText(win.getByRole('table', { name: 'Keyboard shortcuts' }), 'Lock the screen');
    await win.getByRole('button', { name: 'All shortcuts' }).click();
    const sheet = page.getByRole('dialog', { name: 'Keyboard shortcuts' });
    await sheet.waitFor();
    await page.keyboard.press('Escape');
    await sheet.waitFor({ state: 'detached' });
    await os.shot('settings-about-mist');
    await os.api('PATCH', '/api/settings', { theme: 'dark' });
    await until(async () => (await page.locator('html').getAttribute('data-theme')) === 'dark', 'dark');
    await os.shot('settings-about-dusk');
    for (const [name, shot] of [['Storage', 'settings-storage-dusk'], ['Your data', 'settings-data-dusk'], ['Notifications', 'settings-notifications-dusk']]) {
      await section(win, name);
      await sleep(600);
      await os.shot(shot);
    }

    // A narrow window keeps everything reachable.
    const edge = await win.locator('.r-e').boundingBox();
    const box = await win.boundingBox();
    await page.mouse.move(edge.x + edge.width / 2, edge.y + edge.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + 520, edge.y + edge.height / 2, { steps: 5 });
    await page.mouse.up();
    for (const name of ['Appearance', 'Account', 'Storage', 'Your data', 'Notifications', 'About']) {
      await section(win, name);
      await sleep(250);
      const overflow = await win.locator('.settings-main').evaluate((e) => e.scrollWidth - e.clientWidth);
      assert.ok(overflow <= 0, `${name} scrolls sideways by ${overflow}px when narrow`);
      await os.shot(`settings-narrow-${name.split(' ').pop().toLowerCase()}`);
    }

    // ---------------- lock, sign out, sign in
    await page.keyboard.press('Alt+l');
    await page.getByRole('button', { name: 'Unlock' }).waitFor();
    await page.reload();
    await page.getByRole('button', { name: 'Unlock' }).waitFor();
    assert.equal((await os.api('GET', '/api/account/export')).status, 423);
    await page.getByLabel('Password').fill('wrong');
    await page.getByRole('button', { name: 'Unlock' }).click();
    await expectText(page.locator('.gate-error'), 'Wrong password');
    await page.getByLabel('Password').fill('secret2');
    await page.getByRole('button', { name: 'Unlock' }).click();
    await page.locator('.dock').waitFor();
    await page.locator('.topbar .avatar').click();
    await page.getByRole('menuitem', { name: 'Lock screen' }).click();
    await page.getByLabel('Password').fill('secret2');
    await page.getByRole('button', { name: 'Unlock' }).click();
    await page.locator('.dock').waitFor();
    await os.logout();
    await page.getByLabel('Username').fill('ada');
    await page.getByLabel('Password').fill('secret1');
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await expectText(page.locator('.gate-error'), 'Wrong username or password');
    await page.getByLabel('Password').fill('secret2');
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await page.locator('.dock').waitFor();
    await page.locator('.window[data-app="settings"]').waitFor(); // windows come back
    assert.equal((await settings()).theme, 'dark', 'and so do the settings');

    // ---------------- delete account
    const mine = await os.open('settings', { section: 'account' });
    await mine.getByRole('button', { name: 'Delete account…' }).click();
    const dialog = page.locator('.modal');
    await dialog.waitFor();
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'detached' });
    await mine.getByRole('button', { name: 'Delete account…' }).click();
    const gone = dialog.getByRole('button', { name: 'Delete my account' });
    await os.type(dialog.getByLabel('Password'), 'wrong');
    assert.ok(await gone.isDisabled(), 'needs the username typed as well');
    await os.type(dialog.getByLabel(/to confirm/), 'ada');
    await gone.click();
    await expectText(dialog.getByRole('alert'), 'Wrong password');
    await os.shot('settings-delete-dusk');
    await dialog.getByLabel('Password').fill('secret2');
    await gone.click();
    await signedOut(page);
    await page.getByLabel('Username').fill('ada');
    await page.getByLabel('Password').fill('secret2');
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await expectText(page.locator('.gate-error'), 'Wrong username or password');
    assert.equal((await os.api('GET', '/api/fs/stat?path=/Documents/plan.md', undefined, bob)).status, 200, "bob keeps his own copy");
  });
}

const tmp = mkdtempSync(path.join(tmpdir(), 'settings-ui-'));
try { await uiTests(tmp); } finally { rmSync(tmp, { recursive: true, force: true }); }
console.log('settings ui ok');
