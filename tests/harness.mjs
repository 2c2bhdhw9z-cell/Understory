/**
 * Browser test harness. Each run gets its own server, port and empty data folder.
 *
 *   import { withOS, expectText, assert } from '../harness.mjs';
 *   await withOS(async (os) => {
 *     await os.register('ada');
 *     const win = await os.open('notes');
 *     await win.getByRole('button', { name: 'New note' }).click();
 *     await os.type(win.getByLabel('Title'), 'Typed like a person');   // real keystrokes, 60 ms apart
 *     await os.shot('notes');                                           // tests/shots/notes.png
 *   });
 */
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import net from 'node:net';
import path from 'node:path';
import nodeAssert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const SHOTS = path.join(root, 'tests', 'shots');
export const assert = nodeAssert;
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const freePort = () => new Promise((resolve) => {
  const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); });
});

/** Polls until fn() is truthy. */
export async function until(fn, message = 'condition', timeout = 6000) {
  const end = Date.now() + timeout;
  let last;
  while (Date.now() < end) {
    try { last = await fn(); if (last) return last; } catch (e) { last = e.message; }
    await sleep(60);
  }
  throw new Error(`Timed out waiting for ${message} (last: ${JSON.stringify(last)})`);
}

/** Waits until the locator's text (or input value) matches. */
export async function expectText(locator, expected, message) {
  let seen = '';
  const ok = async () => {
    seen = await locator.first().evaluate((e) => ('value' in e && e.tagName !== 'BUTTON' && e.tagName !== 'LI' ? String(e.value) : e.innerText));
    return expected instanceof RegExp ? expected.test(seen) : seen.includes(expected);
  };
  await until(ok, message || `text ${expected}`).catch(() => { throw new Error(`Expected ${expected} but saw: ${seen.slice(0, 400)}`); });
}

export async function startServer({ dataDir, port, env = {} }) {
  const child = spawn(process.execPath, ['server/index.js'], { cwd: root, env: { ...process.env, PORT: String(port), DATA_DIR: dataDir, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = '';
  child.stdout.on('data', (d) => { log += d; });
  child.stderr.on('data', (d) => { log += d; });
  await until(async () => (await fetch(`http://127.0.0.1:${port}/api/health`)).ok, 'server start', 10_000).catch((e) => { child.kill(); throw new Error(e.message + '\n' + log); });
  child.log = () => log;
  return child;
}

/** A phone: touch screen, finger-sized viewport. Use locator.tap() so the page sees real touches. */
export const PHONE = { viewport: { width: 390, height: 740 }, context: { hasTouch: true, isMobile: true, deviceScaleFactor: 2 } };

export async function withOS(fn, { viewport = { width: 1366, height: 820 }, context = {} } = {}) {
  const dataDir = mkdtempSync(path.join(tmpdir(), 'understory-'));
  const port = await freePort();
  let server = await startServer({ dataDir, port });
  const browser = await chromium.launch({ args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
  const contextDefaults = context;
  const errors = [];
  const base = `http://127.0.0.1:${port}`;

  /** A new browser context = a different browser. Pass {context} of an existing page for a second tab. */
  async function newPage({ context: shared } = {}) {
    const ctx = shared || (await browser.newContext({ viewport, acceptDownloads: true, ...contextDefaults }));
    const page = await ctx.newPage();
    page.setDefaultTimeout(8000);
    page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
    page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push('console: ' + m.text()); });
    return page;
  }
  const page = await newPage();

  const os = {
    base, page, errors, newPage, browser,
    async register(username = 'ada', password = 'secret1', p = page) {
      await p.goto(base);
      await p.getByRole('button', { name: 'Create an account' }).click();
      await p.getByLabel('Username').fill(username);
      await p.getByLabel('Password').fill(password);
      await p.getByRole('button', { name: 'Create account', exact: true }).click();
      await p.locator('.dock').waitFor();
      await os.skipTour(p);
    },
    async login(username = 'ada', password = 'secret1', p = page) {
      await p.goto(base);
      await p.getByLabel('Username').fill(username);
      await p.getByLabel('Password').fill(password);
      await p.getByRole('button', { name: 'Sign in', exact: true }).click();
      await p.locator('.dock').waitFor();
      await os.skipTour(p);
    },
    /** Marks the first-run welcome tour as seen (PUT /api/prefs/shell) so it never covers the desktop under test.
        The tour itself is tested in tests/apps/shell.test.mjs. */
    async skipTour(p = page) {
      await p.evaluate(async () => { await (await import('/core/shell-tour.js')).dismissTour(); });
    },
    async logout(p = page) {
      await p.locator('.topbar .avatar').click();
      await p.getByRole('menuitem', { name: 'Sign out' }).click();
      await p.getByRole('button', { name: 'Sign in', exact: true }).waitFor();
    },
    /** Opens an app and returns a locator for its window. */
    async open(appId, args = {}, p = page) {
      await p.evaluate(async ([id, a]) => { const { apps } = await import('/core/apps.js'); await apps.open(id, a); }, [appId, args]);
      const win = p.locator(`.window[data-app="${appId}"]`).last();
      await win.waitFor();
      await win.locator('.app-loading').waitFor({ state: 'detached' });
      return win;
    },
    /** Real keystrokes with a human-ish delay, to catch focus and re-render bugs. */
    async type(locator, text, delay = 60) {
      await locator.click();
      await locator.pressSequentially(text, { delay });
    },
    async api(method, url, body, p = page) {
      return p.evaluate(async ([m, u, b]) => {
        const r = await fetch(u, { method: m, headers: { 'X-Understory': '1', 'Content-Type': 'application/json' }, body: b === undefined ? undefined : JSON.stringify(b) });
        const text = await r.text();
        let data = text;
        try { data = JSON.parse(text); } catch {}
        return { status: r.status, data };
      }, [method, url, body]);
    },
    async shot(name, p = page) {
      mkdirSync(SHOTS, { recursive: true });
      const file = path.join(SHOTS, `${name}.png`);
      await p.screenshot({ path: file });
      return file;
    },
    /** Restarts the server on the same data, to prove things are stored on disk. */
    async restart() {
      server.kill();
      await sleep(200);
      server = await startServer({ dataDir, port });
    },
    serverLog: () => server.log(),
  };

  try {
    await fn(os);
    if (errors.length) throw new Error('Browser errors:\n  ' + errors.slice(0, 8).join('\n  '));
  } catch (e) {
    await os.shot('failure').catch(() => {});
    const log = server.log().split('\n').filter((l) => !l.startsWith('Understory is running')).join('\n').trim();
    if (log) e.message += '\nServer log:\n' + log.slice(-1500);
    throw e;
  } finally {
    await browser.close();
    server.kill();
    rmSync(dataDir, { recursive: true, force: true });
  }
}
