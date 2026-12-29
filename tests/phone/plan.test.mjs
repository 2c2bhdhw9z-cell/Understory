// The phone by finger: the shell, then Tasks, Calendar, Habits, Ledger and the Field Guide; then short screens.
import { withOS, PHONE, assert, until, sleep } from '../harness.mjs';

/** Holds and swipes go through the browser's own touch input. Taps use locator.tap(). */
async function finger(page) {
  const cdp = await page.context().newCDPSession(page);
  const send = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  const centre = async (locator) => { const b = await locator.boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; };
  const holdAt = async (x, y) => { await send('touchStart', x, y); await sleep(750); await send('touchEnd'); };
  return {
    holdAt,
    async hold(locator) { await locator.scrollIntoViewIfNeeded(); await holdAt(...(await centre(locator))); },
    async swipeUp(locator) {
      const b = await locator.boundingBox();
      const x = b.x + b.width / 2;
      await send('touchStart', x, b.y + b.height - 20);
      for (let i = 1; i <= 8; i++) { await send('touchMove', x, b.y + b.height - 20 - ((b.height - 40) * i) / 8); await sleep(16); }
      await send('touchEnd');
      await sleep(500);
    },
  };
}

const typing = (page) => page.evaluate(() => ['INPUT', 'TEXTAREA'].includes(document.activeElement.tagName));
const onScreen = async (page, locator, name) => {
  const b = await locator.boundingBox();
  const { width, height } = page.viewportSize();
  assert.ok(b && b.x >= 0 && b.y >= 0 && b.x + b.width <= width + 1 && b.y + b.height <= height + 1, `${name} off screen: ${JSON.stringify(b)}`);
};
const fits = async (win, name) => {
  const [wide, room] = await win.locator('.app-root').evaluate((e) => [e.scrollWidth, e.clientWidth]);
  assert.ok(wide <= room + 1, `${name} is ${wide}px wide in ${room}px`);
};

async function createAccount(os, page) {
  await page.goto(os.base);
  await page.getByRole('button', { name: 'Create an account' }).tap();
  assert.equal(await typing(page), false, 'sign-in must not raise the keyboard by itself');
  await page.getByLabel('Username').tap();
  await page.keyboard.type('fern');
  await page.getByLabel('Password').tap();
  await page.keyboard.type('secret1');
  await page.getByRole('button', { name: 'Create account', exact: true }).tap();
  await page.locator('.dock').waitFor();
}

await withOS(async (os) => {
  const { page } = os;
  const touch = await finger(page);
  const menuItem = (name) => page.getByRole('menuitem', { name });
  const topbar = (selector) => page.locator(`.topbar ${selector}`);
  const window_ = (id) => page.locator(`.window[data-app="${id}"]`);
  const home = async (id) => { await window_(id).locator('[data-act="min"]').tap(); await page.locator('.dock').waitFor(); };
  const fromLauncher = async (name, id) => {
    await page.getByRole('button', { name: 'All apps', exact: true }).tap();
    await page.locator('.launcher-app', { hasText: name }).tap();
    await window_(id).locator('.app-loading').waitFor({ state: 'detached' });
    return window_(id);
  };

  // ---- account and welcome tour
  await createAccount(os, page);
  await page.locator('.tour-card').waitFor();
  assert.doesNotMatch(await page.locator('.tour-card').innerText(), /Ctrl|click/i);
  for (let i = 0; i < 5; i++) await page.locator('.tour-next').tap();
  await page.locator('.tour-card').waitFor({ state: 'detached' });

  // ---- a garden plant opens with a tap
  await os.api('POST', '/api/db/notes', { title: 'Acorn', body: 'x', pinned: false, trashed: false, history: [] });
  await page.locator('.garden-plant').first().tap();
  await window_('notes').waitFor();
  await home('notes');

  // ---- touch and hold: desktop, dock icon, title bar
  await touch.holdAt(60, 130);
  await menuItem('All apps').tap();
  await page.locator('.launcher').waitFor();
  await touch.swipeUp(page.locator('.launcher-groups'));
  assert.equal(await page.locator('.launcher').count(), 1, 'scrolling must not close All apps');
  await page.getByRole('button', { name: 'Close all apps' }).tap();
  await page.locator('.launcher').waitFor({ state: 'detached' });
  await touch.hold(page.locator('.dock .dock-item[data-id="files"]'));
  await menuItem('Remove from dock').waitFor();
  await page.touchscreen.tap(20, 200);
  await page.locator('.menu').waitFor({ state: 'detached' });
  await page.locator('.dock [aria-label="Files"]').tap();
  await touch.hold(window_('files').locator('.win-title'));
  await menuItem('Home screen').tap();
  await page.locator('.dock').waitFor();

  // ---- search, open apps, quick settings, notifications
  await topbar('.topbar-search').tap();
  await page.keyboard.type('calcul');
  await page.locator('.palette-item', { hasText: 'Calculator' }).first().tap();
  await window_('calculator').waitFor();
  await page.getByRole('button', { name: /Canopy view/ }).tap();
  await page.locator('.canopy-card', { hasText: 'Files' }).locator('.canopy-open').tap();
  await window_('files').waitFor();
  await home('files');
  await topbar('.topbar-quick').tap();
  await page.locator('.quick-panel').getByRole('tab', { name: 'Mist' }).tap();
  await until(() => page.evaluate(() => document.documentElement.dataset.theme === 'light'), 'light theme');
  await page.locator('.quick-panel').getByRole('tab', { name: 'Dusk' }).tap();
  await page.locator('.quick-panel button', { hasText: 'Touch moves' }).tap();
  await page.locator('.sheet').getByRole('button', { name: 'Close' }).tap();
  await page.locator('.sheet').waitFor({ state: 'detached' });
  await topbar('.topbar-bell button').tap();
  await page.locator('.notif-main', { hasText: 'Tap the magnifier' }).waitFor();
  await topbar('.topbar-bell button').tap();
  await page.locator('.notif-panel').waitFor({ state: 'detached' });

  // ---- Tasks: add, tick, open details, hold for the menu
  await page.locator('.dock [aria-label="Tasks"]').tap();
  let win = window_('tasks');
  await win.getByPlaceholder(/Add a task/).first().tap();
  await page.keyboard.type('Water the ferns today');
  await win.getByRole('button', { name: 'Add', exact: true }).tap();
  const row = win.locator('.tasks-row', { hasText: 'Water the ferns' });
  await row.locator('.tasks-title').tap();
  await win.locator('.tasks-prio button', { hasText: 'High' }).tap();
  await win.locator('.tasks-dhead').getByRole('button', { name: /Close details/ }).tap();
  await touch.hold(row.locator('.tasks-title'));
  await menuItem('Due tomorrow').waitFor();
  await page.touchscreen.tap(8, 200);
  await page.locator('.menu').waitFor({ state: 'detached' });
  await row.locator('.tasks-check').tap();
  await win.locator('.tasks-row.done', { hasText: 'Water the ferns' }).waitFor();
  await fits(win, 'Tasks');
  await home('tasks');

  // ---- Calendar: new event, open a day, scroll the hours, tap the event, delete it
  await page.locator('.dock [aria-label="Calendar"]').tap();
  win = window_('calendar');
  await win.getByRole('button', { name: 'New event' }).tap();
  await win.locator('.cal-title-input').tap();
  await page.keyboard.type('Owl walk');
  await win.getByRole('button', { name: 'Save', exact: true }).tap();
  await win.locator('.cal-editor').waitFor({ state: 'detached' });
  const today = await page.evaluate(() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; });
  const cell = await win.locator(`.cal-cell[data-date="${today}"]`).boundingBox();
  await page.touchscreen.tap(cell.x + cell.width / 2, cell.y + cell.height - 4);
  const hours = win.locator('.cal-tg-scroll');
  await hours.waitFor();
  const before = await hours.evaluate((e) => (e.scrollTop = 200));
  await touch.swipeUp(hours);
  assert.ok((await hours.evaluate((e) => e.scrollTop)) > before, 'a swipe scrolls the day');
  assert.equal(await win.locator('.cal-editor').count(), 0, 'a swipe makes no event');
  await win.locator('.cal-block', { hasText: 'Owl walk' }).tap();
  await win.locator('.cal-editor').waitFor();
  assert.equal(await typing(page), false, 'opening an event must not raise the keyboard');
  await win.locator('.cal-editor').getByRole('button', { name: 'Delete' }).tap();
  await win.locator('.cal-block', { hasText: 'Owl walk' }).waitFor({ state: 'detached' });
  await fits(win, 'Calendar');
  await home('calendar');

  // ---- Habits: add, tick today, open and close details
  win = await fromLauncher('Habits', 'habits');
  await win.getByLabel('New habit').tap();
  await page.keyboard.type('Stretch');
  await win.locator('.habits-add').getByRole('button', { name: 'Add' }).tap();
  await win.locator('.habits-tick.today').tap();
  await win.locator('.habits-tick.today.on').waitFor();
  await win.locator('.habits-row .habits-namecell', { hasText: 'Stretch' }).tap();
  await win.locator('.habits-detail').getByRole('button', { name: 'Close details' }).tap();
  await fits(win, 'Habits');
  await home('habits');

  // ---- Ledger: add an expense, open it, then the file picker and its dialog
  win = await fromLauncher('Ledger', 'ledger');
  await win.getByRole('tab', { name: 'Transactions' }).tap();
  await win.getByLabel('Amount', { exact: true }).tap();
  await page.keyboard.type('4.20');
  await win.getByLabel('Payee').tap();
  await page.keyboard.type('Seed shop');
  await win.getByRole('button', { name: 'Add', exact: true }).tap();
  await win.locator('.ledger-rowmain', { hasText: 'Seed shop' }).tap();
  await win.locator('.ledger-editing').getByRole('button', { name: 'Cancel' }).tap();
  await fits(win, 'Ledger');
  await win.getByRole('button', { name: 'Import CSV' }).tap();
  await menuItem('CSV from Files…').tap();
  await page.locator('.modal').getByRole('button', { name: 'New folder' }).tap();
  await page.getByLabel('Folder name').tap();
  await page.keyboard.type('Receipts');
  await page.getByRole('button', { name: 'Create', exact: true }).tap();
  await page.locator('.file-picker').getByText('Receipts').tap();
  await page.locator('.modal').getByText('Home / Documents / Receipts').waitFor();
  await page.locator('.modal').getByRole('button', { name: 'Cancel' }).tap();
  await home('ledger');

  // ---- Field Guide: no keyboard wording, and the keyboard discoveries work by finger
  win = await fromLauncher('Field Guide', 'guide');
  const chapter = async (name) => { await win.locator('.guide-link', { hasText: name }).tap(); return win.locator('.guide-main'); };
  for (const name of ['Your grove', 'The Garden', 'Forage', 'Clearings and', 'Roots and', 'Rings:', 'Make it yours', 'Touch moves', 'All discoveries']) {
    assert.doesNotMatch(await (await chapter(name)).innerText(), /Ctrl\+|Alt\+|right-click|\bclick\b/i, name);
  }
  await win.locator('[data-find="clearing"] button').tap();
  await page.getByRole('button', { name: /Canopy view/ }).tap();
  await page.locator('.canopy-head', { hasText: 'Clearing 1' }).tap();
  await page.locator('.dock').waitFor({ state: 'visible' });
  await page.getByRole('button', { name: /Canopy view/ }).tap();
  await page.locator('.canopy-card', { hasText: 'Field Guide' }).locator('.canopy-open').tap();
  await win.locator('[data-find="lock"] button').tap();
  await page.getByLabel('Password').tap();
  await page.keyboard.type('secret1');
  await page.getByRole('button', { name: 'Unlock' }).tap();
  await page.locator('.topbar').waitFor({ state: 'visible' });
  await fits(win, 'Field Guide');
  await home('guide');

  // ---- lock, unlock, sign out, sign in
  await topbar('.avatar').tap();
  await menuItem(/Lock screen/).tap();
  await page.getByLabel('Password').waitFor();
  assert.equal(await typing(page), false);
  await page.getByLabel('Password').tap();
  await page.keyboard.type('secret1');
  await page.getByRole('button', { name: 'Unlock' }).tap();
  await page.locator('.topbar').waitFor({ state: 'visible' });
  await topbar('.avatar').tap();
  await menuItem('Sign out').tap();
  await page.getByRole('button', { name: 'Sign in', exact: true }).waitFor();
  await page.getByLabel('Username').tap();
  await page.keyboard.type('fern');
  await page.getByLabel('Password').tap();
  await page.keyboard.type('secret1');
  await page.getByRole('button', { name: 'Sign in', exact: true }).tap();
  await page.locator('.dock').waitFor();
  await os.shot('phone-plan');
}, PHONE);

// ---- landscape, and a screen shortened by the on-screen keyboard: nothing important is out of reach
for (const viewport of [{ width: 780, height: 360 }, { width: 390, height: 360 }]) {
  await withOS(async (os) => {
    const { page } = os;
    await createAccount(os, page);
    await page.locator('.tour-card').waitFor();
    await onScreen(page, page.locator('.tour-next'), 'tour Next');
    await page.locator('.tour-card').getByRole('button', { name: 'Skip' }).tap();
    await page.locator('.topbar-quick').tap();
    await page.locator('.quick-panel button', { hasText: 'Touch moves' }).tap(); // must not sit under the dock
    await page.locator('.sheet').getByRole('button', { name: 'Close' }).tap();
    await page.getByRole('button', { name: 'All apps', exact: true }).tap();
    await page.locator('.launcher-app', { hasText: 'Ledger' }).tap();
    const win = page.locator('.window[data-app="ledger"]');
    await win.getByRole('button', { name: 'Import CSV' }).tap();
    await page.getByRole('menuitem', { name: 'CSV from Files…' }).tap();
    await onScreen(page, page.locator('.modal').getByRole('button', { name: 'Cancel' }), 'picker Cancel');
    await page.locator('.modal').getByRole('button', { name: 'New folder' }).tap();
    await onScreen(page, page.getByRole('button', { name: 'Create', exact: true }), 'prompt Create');
    await page.locator('.modal').last().getByRole('button', { name: 'Cancel' }).tap();
    await page.locator('.modal').getByRole('button', { name: 'Cancel' }).tap();
    await page.locator('.topbar .avatar').tap();
    await page.getByRole('menuitem', { name: /Lock screen/ }).tap();
    await page.getByLabel('Password').tap();
    await page.keyboard.type('secret1');
    await page.getByRole('button', { name: 'Unlock' }).tap();
    await page.locator('.topbar').waitFor({ state: 'visible' });
  }, { ...PHONE, viewport });
}
console.log('phone plan ok');
