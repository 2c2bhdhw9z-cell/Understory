/**
 * The desktop shell, driven with real clicks and keys: welcome tour, All apps, clearings, window menu and tiling,
 * Canopy view, dock, quick settings and sounds, shortcut sheet, Forage.
 * Two stub apps are injected by request interception so the test does not depend on other apps.
 */
import { withOS, expectText, assert, until, sleep } from '../harness.mjs';

const STUBS = [
  { id: 'stub-plan', name: 'Planter', description: 'A test app for planning', category: 'Plan', order: 90, window: { width: 560, height: 380 } },
  { id: 'stub-make', name: 'Workbench', description: 'A test app for making', category: 'Make', order: 91, single: false, window: { width: 620, height: 400 } },
];
const APP_JS = `export default function mount(el, ctx) {
  el.innerHTML = '<div class="pad"><p>Stub app ' + ctx.appId + '</p><input class="input" aria-label="Stub field"></div>';
}`;
const ICON = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48"><rect width="48" height="48" rx="12" fill="#4f7d58"/><circle cx="24" cy="24" r="10" fill="#efe6cf"/></svg>';

async function stubApps(context) {
  await context.route('**/api/apps', async (route) => {
    const res = await route.fetch();
    await route.fulfill({ response: res, json: [...(await res.json()), ...STUBS] });
  });
  await context.route('**/apps/stub-*/**', (route) => route.fulfill(route.request().url().endsWith('.js')
    ? { contentType: 'text/javascript', body: APP_JS }
    : { contentType: 'image/svg+xml', body: ICON }));
}

await withOS(async (os) => {
  const { page } = os;
  await stubApps(page.context());
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: os.base });

  const win = (id) => page.locator(`.window[data-app="${id}"]`);
  const pip = (n) => page.locator('.topbar').getByRole('button', { name: `Clearing ${n}`, exact: true });
  const currentClearing = () => page.locator('.clearing[aria-current="true"]').innerText();
  const inClearing = (n) => until(async () => (await currentClearing()) === String(n), `clearing ${n}`);
  const menuItem = (name) => page.getByRole('menuitem', { name });
  const titleMenu = async (w, item) => {
    await w.locator('.titlebar').click({ button: 'right' });
    await menuItem(item).click();
  };
  const layer = () => page.locator('.windows').boundingBox();
  const near = (a, b) => Math.abs(a - b) <= 2;
  /** Waits until a window covers the given fraction [x, y, w, h] of the window area. */
  const tiled = async (w, [fx, fy, fw, fh], label) => {
    const l = await layer();
    await until(async () => {
      const r = await w.boundingBox();
      return near(r.x, l.x + l.width * fx) && near(r.y, l.y + l.height * fy) && near(r.width, l.width * fw) && near(r.height, l.height * fh);
    }, `window tiled ${label}`);
  };
  const dragTitle = async (w, x, y) => {
    const bar = await w.locator('.titlebar').boundingBox();
    await page.mouse.move(bar.x + bar.width / 2, bar.y + bar.height / 2);
    await page.mouse.down();
    await page.mouse.move(x, y, { steps: 12 });
    await page.mouse.up();
  };
  const launch = async (name) => {
    await page.locator('.dock').getByRole('button', { name: 'All apps' }).click();
    await page.locator('.launcher-app', { hasText: name }).click();
    await page.locator('.app-loading').waitFor({ state: 'detached' });
  };
  const forage = async (text) => {
    await page.keyboard.press('Control+k');
    const box = page.getByLabel('Search everything');
    await box.waitFor();
    await box.pressSequentially(text, { delay: 25 });
    return box;
  };
  const settingsNow = async () => (await os.api('GET', '/api/settings')).data;
  const theme = () => page.locator('html').getAttribute('data-theme');
  const shot = async (name) => { await sleep(300); await os.shot(name); }; // after open animations
  const signUp = async (name) => {
    await page.goto(os.base);
    await page.getByRole('button', { name: 'Create an account' }).click();
    await page.getByLabel('Username').fill(name);
    await page.getByLabel('Password').fill('secret1');
    await page.getByRole('button', { name: 'Create account', exact: true }).click();
    await page.locator('.dock').waitFor();
  };

  // ============================================================ welcome tour (a brand-new account)
  await signUp('tess');
  const tour = page.getByRole('dialog', { name: 'Welcome tour' });
  await expectText(tour, 'Step 1 of 5');
  const titles = ['Forage', 'The dock', 'Windows and clearings', 'Your garden', 'Notifications'];
  const targets = ['.topbar-search', '.dock', '.clearings', null, '.topbar-bell'];
  for (let i = 0; i < 5; i++) {
    await expectText(tour, `Step ${i + 1} of 5`);
    await expectText(tour.locator('h3'), titles[i]);
    await sleep(350); // the spotlight glides to its place
    if (targets[i]) {
      const hole = await page.locator('.tour-hole').boundingBox();
      const target = await page.locator(targets[i]).boundingBox();
      assert.ok(hole.x <= target.x && hole.y <= target.y && hole.x + hole.width >= target.x + target.width, `step ${i + 1} spotlights ${targets[i]}`);
      const card = await tour.boundingBox();
      assert.ok(card.y >= 0 && card.y + card.height <= 820 && card.x >= 0 && card.x + card.width <= 1366, 'tour card stays on screen');
    }
    await shot(`shell-tour-${i + 1}`);
    if (i === 1) {
      await tour.getByRole('button', { name: 'Back' }).click();
      await expectText(tour, 'Step 1 of 5');
      await tour.getByRole('button', { name: 'Next' }).click();
      await expectText(tour, 'Step 2 of 5');
    }
    await tour.getByRole('button', { name: i === 4 ? 'Done' : 'Next' }).click();
  }
  await tour.waitFor({ state: 'detached' });
  await until(async () => (await os.api('GET', '/api/prefs/shell')).data.tourSeen === true, 'tour marked seen');
  await page.reload();
  await page.locator('.dock').waitFor();
  await sleep(1200);
  assert.equal(await tour.count(), 0, 'the tour is shown once per account');
  // Replay from the Understory menu; Skip and Escape close it.
  await page.locator('.topbar-brand').click();
  await menuItem('Welcome tour').click();
  await expectText(tour, 'Step 1 of 5');
  await page.keyboard.press('ArrowRight');
  await expectText(tour, 'Step 2 of 5');
  await tour.getByRole('button', { name: 'Skip' }).click();
  await tour.waitFor({ state: 'detached' });
  await page.locator('.topbar .avatar').click();
  await menuItem('Welcome tour').click();
  await expectText(tour, 'Step 1 of 5');
  await page.keyboard.press('Escape');
  await tour.waitFor({ state: 'detached' });

  // ============================================================ All apps, grouped by category
  await os.logout();
  await os.register('ada');
  await page.keyboard.press('Alt+a');
  const launcher = page.locator('.launcher');
  await launcher.waitFor();
  const headings = (await launcher.locator('.launcher-group h3').allTextContents());
  assert.ok(headings.indexOf('Plan') === 0, `Plan comes first: ${headings}`);
  assert.ok(headings.indexOf('Write') < headings.indexOf('Make'), `categories in order: ${headings}`);
  await expectText(launcher.getByRole('region', { name: 'Make' }), 'Workbench');
  await expectText(launcher.getByRole('region', { name: 'Plan' }), 'Planter');
  await shot('shell-launcher');
  await page.getByLabel('Filter apps').pressSequentially('plant', { delay: 40 });
  assert.equal(await launcher.locator('.launcher-app').count(), 1);
  await page.keyboard.press('Enter');
  await win('stub-plan').waitFor();
  await launcher.waitFor({ state: 'detached' });
  // Arrow keys move between apps; Escape closes.
  await page.keyboard.press('Alt+a');
  await launcher.waitFor();
  const first = await launcher.locator('.launcher-app.active').innerText();
  await page.keyboard.press('ArrowRight');
  assert.notEqual(await launcher.locator('.launcher-app.active').innerText(), first);
  await page.keyboard.press('ArrowLeft');
  assert.equal(await launcher.locator('.launcher-app.active').innerText(), first);
  // Right-click keeps an app in the dock (or takes it out).
  await launcher.locator('.launcher-app', { hasText: 'Planter' }).click({ button: 'right' });
  await menuItem('Keep in dock').click();
  await page.keyboard.press('Escape');
  await launcher.waitFor({ state: 'detached' });
  await page.locator('.dock [aria-label="Planter"]').waitFor();
  await page.keyboard.press('Alt+a');
  await launcher.locator('.launcher-app', { hasText: 'Planter' }).click({ button: 'right' });
  await menuItem('Remove from dock').click();
  await page.keyboard.press('Escape');
  await launcher.waitFor({ state: 'detached' });

  // ============================================================ clearings
  const plan = win('stub-plan');
  await inClearing(1);
  await titleMenu(plan, 'Move to Clearing 2');
  await plan.waitFor({ state: 'hidden' });
  await expectText(page.locator('.toast').last(), 'moved to Clearing 2');
  await page.keyboard.press('Alt+2');
  await inClearing(2);
  await plan.waitFor({ state: 'visible' });
  await page.keyboard.press('Alt+3');
  await inClearing(3);
  assert.equal(await plan.isVisible(), false);
  await page.keyboard.press('Alt+4');
  await inClearing(4);
  await page.keyboard.press('Alt+1');
  await inClearing(1);
  await pip(2).click();
  await inClearing(2);
  await plan.getByLabel('Stub field').fill('kept while away');
  await pip(1).click();
  await inClearing(1);
  await page.keyboard.press('Alt+2');
  assert.equal(await plan.getByLabel('Stub field').inputValue(), 'kept while away', 'a window keeps its state while in another clearing');
  await sleep(700);
  await page.reload();
  await plan.waitFor({ state: 'visible' });
  await inClearing(2);
  assert.ok((await pip(2).getAttribute('class')).includes('occupied'));
  // A window in another clearing is marked in the dock, and clicking it goes there.
  await pip(1).click();
  await plan.waitFor({ state: 'hidden' });
  const dockPlan = page.locator('.dock [aria-label="Planter"]');
  assert.ok((await dockPlan.getAttribute('class')).includes('elsewhere'));
  await dockPlan.click();
  await inClearing(2);
  await plan.waitFor({ state: 'visible' });
  // Alt+Shift+number moves the focused window; the clearing pip menu can bring it here.
  await page.keyboard.press('Alt+Shift+3');
  await plan.waitFor({ state: 'hidden' });
  await page.keyboard.press('Alt+3');
  await plan.waitFor({ state: 'visible' });
  await page.keyboard.press('Alt+1');
  await launch('Workbench');
  await pip(4).click({ button: 'right' });
  await menuItem('Move focused window here').click();
  await win('stub-make').waitFor({ state: 'hidden' });
  await pip(4).click();
  await win('stub-make').waitFor({ state: 'visible' });
  await titleMenu(win('stub-make'), 'Close');
  await win('stub-make').waitFor({ state: 'detached' });
  await page.keyboard.press('Alt+3');
  await titleMenu(plan, 'Move to Clearing 1');
  await page.keyboard.press('Alt+1');
  await plan.waitFor({ state: 'visible' });

  // ============================================================ title-bar menu and tiling
  const floating = await plan.boundingBox();
  await plan.locator('.titlebar').click({ button: 'right' });
  await shot('shell-title-menu');
  for (const name of ['Minimize', 'Maximize', 'Snap left', 'Snap right', 'Top-left quarter', 'Top-right quarter', 'Bottom-left quarter', 'Bottom-right quarter', 'Move to Clearing 2', 'Close']) {
    assert.equal(await menuItem(name).count(), 1, `menu has ${name}`);
  }
  await page.keyboard.press('Escape');
  for (const [item, box] of [
    ['Snap left', [0, 0, 0.5, 1]], ['Snap right', [0.5, 0, 0.5, 1]],
    ['Top-left quarter', [0, 0, 0.5, 0.5]], ['Top-right quarter', [0.5, 0, 0.5, 0.5]],
    ['Bottom-left quarter', [0, 0.5, 0.5, 0.5]], ['Bottom-right quarter', [0.5, 0.5, 0.5, 0.5]],
    ['Maximize', [0, 0, 1, 1]],
  ]) {
    await titleMenu(plan, item);
    await tiled(plan, box, item);
  }
  await titleMenu(plan, 'Restore size');
  await until(async () => near((await plan.boundingBox()).width, floating.width), 'restored size');
  await titleMenu(plan, 'Minimize');
  await plan.waitFor({ state: 'hidden' });
  assert.ok((await dockPlan.getAttribute('class')).includes('minimized'));
  await dockPlan.click();
  await plan.waitFor({ state: 'visible' });
  assert.ok((await dockPlan.getAttribute('class')).includes('focused'));

  // Dragging to the sides, the corners and the top.
  await dragTitle(plan, 2, 420);
  await tiled(plan, [0, 0, 0.5, 1], 'left edge');
  await dragTitle(plan, 1364, 420);
  await tiled(plan, [0.5, 0, 0.5, 1], 'right edge');
  await dragTitle(plan, 2, 44);
  await tiled(plan, [0, 0, 0.5, 0.5], 'top-left corner');
  await dragTitle(plan, 1364, 44);
  await tiled(plan, [0.5, 0, 0.5, 0.5], 'top-right corner');
  await dragTitle(plan, 2, 816);
  await tiled(plan, [0, 0.5, 0.5, 0.5], 'bottom-left corner');
  await dragTitle(plan, 1364, 816);
  await tiled(plan, [0.5, 0.5, 0.5, 0.5], 'bottom-right corner');
  await shot('shell-quarter');
  await dragTitle(plan, 683, 39);
  await tiled(plan, [0, 0, 1, 1], 'top edge');
  // Pulling it off a tile gives back its floating size.
  await dragTitle(plan, 600, 300);
  await until(async () => near((await plan.boundingBox()).width, floating.width), 'floating again');
  // Keyboard tiling.
  await page.keyboard.press('Alt+ArrowLeft');
  await tiled(plan, [0, 0, 0.5, 1], 'Alt+Left');
  await page.keyboard.press('Alt+ArrowUp');
  await tiled(plan, [0, 0, 1, 1], 'Alt+Up');
  await page.keyboard.press('Alt+ArrowDown');
  await until(async () => near((await plan.boundingBox()).width, floating.width), 'Alt+Down restores');
  // A quarter tile survives a reload.
  await titleMenu(plan, 'Bottom-right quarter');
  await sleep(700);
  await page.reload();
  await tiled(plan, [0.5, 0.5, 0.5, 0.5], 'quarter after reload');
  await titleMenu(plan, 'Restore size');

  // ============================================================ Canopy view
  await launch('Workbench');
  await launch('Workbench');
  await win('stub-make').nth(1).waitFor();
  await titleMenu(win('stub-make').nth(1), 'Move to Clearing 3');
  const canopy = page.locator('.canopy');
  const column = (n) => canopy.locator(`.canopy-column[data-clearing="${n}"]`);
  const cards = (n) => column(n).locator('.canopy-card');
  await page.keyboard.press('Alt+e');
  await canopy.waitFor();
  await until(async () => (await cards(1).count()) === 2 && (await cards(3).count()) === 1, 'cards by clearing');
  await expectText(column(1), 'Planter');
  await shot('shell-canopy');
  await column(1).getByRole('button', { name: 'Go to Planter' }).click();
  await canopy.waitFor({ state: 'detached' });
  assert.ok((await plan.getAttribute('class')).includes('focused'));
  // The top-bar button opens it too; clicking a card in another clearing goes there.
  await page.getByRole('button', { name: 'Canopy view (Alt+E)' }).click();
  await column(3).locator('.canopy-open').click();
  await inClearing(3);
  await page.keyboard.press('Alt+1');
  // Drag a card to another clearing.
  await page.keyboard.press('Alt+e');
  const from = await column(1).locator('.canopy-card', { hasText: 'Planter' }).boundingBox();
  const to = await column(4).boundingBox();
  await page.mouse.move(from.x + from.width / 2, from.y + 40);
  await page.mouse.down();
  await page.mouse.move(to.x + to.width / 2, to.y + 200, { steps: 15 });
  await shot('shell-canopy-drag');
  await page.mouse.up();
  await until(async () => (await cards(4).count()) === 1, 'card dropped in clearing 4');
  await expectText(column(4), 'Planter');
  assert.ok((await pip(4).getAttribute('class')).includes('occupied'));
  assert.equal(await canopy.count(), 1, 'the Canopy stays open after a drop');
  // Right-click a card to move it; close from the card.
  await column(4).locator('.canopy-card').click({ button: 'right' });
  await menuItem('Move to Clearing 2').click();
  await until(async () => (await cards(2).count()) === 1, 'moved by card menu');
  await column(3).getByRole('button', { name: 'Close Workbench' }).click();
  await until(async () => (await cards(3).count()) === 0 && (await win('stub-make').count()) === 1, 'closed from the card');
  // Keyboard: arrows choose, Enter opens, Delete closes, Escape leaves.
  await column(1).locator('.canopy-open').focus();
  await page.keyboard.press('ArrowRight');
  assert.equal(await page.evaluate(() => document.activeElement.closest('[data-clearing]')?.dataset.clearing), '2');
  await page.keyboard.press('Enter');
  await canopy.waitFor({ state: 'detached' });
  await inClearing(2);
  await page.keyboard.press('Alt+e');
  await column(1).locator('.canopy-open').focus();
  await page.keyboard.press('Delete');
  await until(async () => (await cards(1).count()) === 0, 'Delete closes the chosen card');
  await page.keyboard.press('Escape');
  await canopy.waitFor({ state: 'detached' });
  // The window positions in clearings survive a reload.
  await sleep(700);
  await page.reload();
  await plan.waitFor({ state: 'visible' });
  await inClearing(2);

  // ============================================================ dock: order, indicators, keep and remove
  await sleep(900); // let the desktop's own save finish before changing its preferences from outside
  await os.api('PUT', '/api/prefs/shell', { tourSeen: true, pins: ['notes', 'stub-plan', 'stub-make'] });
  await page.reload();
  await page.locator('.dock [aria-label="Workbench"]').waitFor();
  const order = () => page.locator('.dock .dock-item[data-id]').evaluateAll((els) => els.map((e) => e.dataset.id));
  const dragDock = async (name, targetName, offset) => {
    const a = await page.locator(`.dock [aria-label="${name}"]`).boundingBox();
    const b = await page.locator(`.dock [aria-label="${targetName}"]`).boundingBox();
    await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
    await page.mouse.down();
    await page.mouse.move(b.x + b.width / 2 + offset, b.y + b.height / 2, { steps: 10 });
    await page.mouse.up();
  };
  assert.deepEqual(await order(), ['notes', 'stub-plan', 'stub-make']);
  const windowsBefore = await page.locator('.window').count();
  await dragDock('Workbench', 'Notes', -8);
  await until(async () => (await order()).join() === 'stub-make,notes,stub-plan', 'dragged to the front');
  assert.equal(await page.locator('.window').count(), windowsBefore, 'dragging does not open the app');
  await dragDock('Workbench', 'Planter', 8);
  await until(async () => (await order()).join() === 'notes,stub-plan,stub-make', 'dragged to the end');
  await dragDock('Planter', 'Notes', -8);
  await until(async () => (await order()).join() === 'stub-plan,notes,stub-make', 'dragged before Notes');
  // Escape abandons a drag: nothing moves and nothing opens.
  const held = await page.locator('.dock [aria-label="Notes"]').boundingBox();
  await page.mouse.move(held.x + held.width / 2, held.y + held.height / 2);
  await page.mouse.down();
  await page.mouse.move(held.x + held.width / 2 + 12, held.y + held.height / 2, { steps: 4 });
  await page.keyboard.press('Escape');
  await sleep(100);
  await page.mouse.up();
  await sleep(200);
  assert.equal((await order()).join(), 'stub-plan,notes,stub-make');
  assert.equal(await win('notes').count(), 0, 'a cancelled drag does not open the app');
  await sleep(500);
  await page.reload();
  await page.locator('.dock [aria-label="Planter"]').waitFor();
  assert.deepEqual(await order(), ['stub-plan', 'notes', 'stub-make'], 'dock order survives a reload');
  await page.locator('.dock [aria-label="Notes"]').click();
  await win('notes').waitFor();
  await until(async () => (await page.locator('.dock [aria-label="Notes"]').getAttribute('class')).includes('focused'), 'focused indicator');
  assert.ok((await page.locator('.dock [aria-label="Notes"]').getAttribute('class')).includes('running'));
  await shot('shell-dock');
  await page.locator('.dock [aria-label="Notes"]').click(); // click again tucks it away
  await win('notes').waitFor({ state: 'hidden' });
  await page.locator('.dock [aria-label="Notes"]').click();
  await win('notes').waitFor({ state: 'visible' });
  await page.locator('.dock [aria-label="Notes"]').click({ button: 'right' });
  await menuItem('Close window').click();
  await win('notes').waitFor({ state: 'detached' });
  await page.locator('.dock [aria-label="Workbench"]').click({ button: 'right' });
  await menuItem('Remove from dock').click();
  await until(async () => !(await order()).includes('stub-make') || (await win('stub-make').count()) > 0, 'removed from dock');
  await launch('Workbench');
  await page.locator('.dock [aria-label="Workbench"]').click({ button: 'right' });
  await menuItem('Keep in dock').click();
  await page.locator('.dock [aria-label="Workbench"]').click({ button: 'right' });
  await menuItem('New window').click();
  await until(async () => (await win('stub-make').count()) === 2, 'second window');
  assert.ok((await page.locator('.dock [aria-label="Workbench"]').getAttribute('class')).includes('multi'));

  // ============================================================ quick settings and sounds
  await page.getByRole('button', { name: 'Quick settings' }).click();
  const quick = page.getByRole('dialog', { name: 'Quick settings' });
  await quick.waitFor();
  await shot('shell-quick-dusk');
  await quick.getByRole('tab', { name: 'Mist' }).click();
  await until(async () => (await theme()) === 'light' && (await settingsNow()).theme === 'light', 'mist theme');
  await quick.getByRole('button', { name: 'Berry accent' }).click();
  await until(async () => (await page.evaluate(() => document.documentElement.style.getPropertyValue('--accent'))) === '#e07a9d', 'berry accent');
  await quick.getByRole('tab', { name: 'Rain' }).click();
  await until(async () => (await settingsNow()).wallpaper === 'rain', 'rain');
  await quick.getByRole('checkbox', { name: 'Garden' }).click();
  await until(async () => (await settingsNow()).garden === false, 'garden off');
  await shot('shell-quick-mist');
  await quick.getByRole('checkbox', { name: 'Garden' }).click();
  await until(async () => (await settingsNow()).garden === true, 'garden on');
  await quick.getByRole('tab', { name: 'Auto' }).click();
  await until(async () => (await settingsNow()).theme === 'auto', 'auto theme');
  await quick.getByRole('tab', { name: 'Mist' }).click();
  await quick.getByRole('checkbox', { name: 'Sounds' }).click();
  await until(async () => (await settingsNow()).sounds === false, 'sounds off');
  await page.keyboard.press('Escape');
  await quick.waitFor({ state: 'detached' });
  await page.reload();
  await page.locator('.dock').waitFor();
  assert.equal(await theme(), 'light', 'theme survives a reload');
  const countTones = () => page.evaluate(() => {
    window.__tones = 0;
    const real = AudioContext.prototype.createOscillator;
    AudioContext.prototype.createOscillator = function () { window.__tones++; return real.call(this); };
  });
  await countTones();
  await page.keyboard.press('Alt+3');
  await page.keyboard.press('Alt+1');
  await launch('Planter');
  await page.keyboard.press('Alt+ArrowLeft');
  assert.equal(await page.evaluate(() => window.__tones), 0, 'silent with sounds off');
  await page.getByRole('button', { name: 'Quick settings' }).click();
  await quick.getByRole('checkbox', { name: 'Sounds' }).click();
  await until(async () => (await settingsNow()).sounds === true, 'sounds on');
  await page.mouse.click(400, 500); // a click outside closes the panel
  await quick.waitFor({ state: 'detached' });
  const before = await page.evaluate(() => window.__tones);
  await page.keyboard.press('Alt+2');
  await until(async () => (await page.evaluate(() => window.__tones)) > before, 'a sound when switching clearing');

  // ============================================================ keyboard shortcut sheet
  await page.keyboard.press('Control+/');
  const sheet = page.getByRole('dialog', { name: 'Keyboard shortcuts' });
  await sheet.waitFor();
  for (const keys of ['Ctrl+K', 'Ctrl+/', 'Alt+A', 'Alt+E', 'Alt+L', 'Alt+W', 'Alt+M', 'Alt+Up', 'Alt+Down', 'Alt+Left', 'Alt+Right', 'Alt+`', 'Alt+D', 'Alt+1', 'Alt+Shift+1…4', 'Enter', 'Delete', 'Esc']) {
    assert.ok((await sheet.locator('kbd', { hasText: keys }).count()) > 0, `sheet lists ${keys}`);
  }
  await shot('shell-shortcuts-mist');
  await page.keyboard.press('Escape');
  await sheet.waitFor({ state: 'detached' });
  await page.locator('.topbar-brand').click();
  await menuItem('Keyboard shortcuts').click();
  await sheet.getByRole('button', { name: 'Close shortcuts (Esc)' }).click();
  await sheet.waitFor({ state: 'detached' });
  // Alt+` cycles, Alt+D shows the desktop and brings it back, Alt+M and Alt+W act on the focused window.
  await page.keyboard.press('Alt+1');
  await launch('Planter');
  await page.keyboard.press('Alt+d');
  await plan.waitFor({ state: 'hidden' });
  await page.keyboard.press('Alt+d');
  await plan.waitFor({ state: 'visible' });
  await page.keyboard.press('Alt+m');
  await plan.waitFor({ state: 'hidden' });
  await launch('Planter');
  await page.keyboard.press('Alt+w');
  await plan.waitFor({ state: 'detached' });

  // ============================================================ Forage
  const items = page.locator('.palette-item');
  const active = page.locator('.palette-item.active');
  const clipboard = () => page.evaluate(() => navigator.clipboard.readText());
  await forage('12*7+3');
  await expectText(active, '= 87');
  await shot('shell-forage-calc');
  await page.keyboard.press('Enter');
  await until(async () => (await clipboard()) === '87', 'Enter copies the result');
  await page.locator('.palette').waitFor({ state: 'detached' });
  for (const [typed, shown, copied] of [
    ['(2+3)^2 - 1', '= 24', '24'], ['200+15%', '= 230', '230'], ['0.1+0.2', '= 0.3', '0.3'],
    ['10 km', '10 km = 6.2137 mi', '6.2137'], ['26.2 mi to km', '26.2 mi = 42.1648 km', '42.1648'],
    ['5 kg', '5 kg = 11.0231 lb', '11.0231'], ['150 lb in kg', '150 lb = 68.0389 kg', '68.0389'],
    ['100 C', '100 °C = 212 °F', '212'], ['72 f to c', '72 °F = 22.2222 °C', '22.2222'],
    ['30 cm', '30 cm = 11.811 in', '11.811'], ['12 in to cm', '12 in = 30.48 cm', '30.48'],
  ]) {
    await forage(typed);
    await expectText(active, shown);
    await page.keyboard.press('Enter');
    await until(async () => (await clipboard()) === copied, `copy for ${typed}`);
  }
  await forage('1/0');
  await expectText(active, 'Cannot divide by zero');
  await page.keyboard.press('Escape');
  // Commands.
  await forage('new note');
  await expectText(active, 'New note');
  await page.keyboard.press('Enter');
  await win('notes').waitFor();
  await until(async () => (await os.api('GET', '/api/db/notes')).data.length === 1, 'a note was created');
  await forage('new note Seed list');
  await page.keyboard.press('Enter');
  await until(async () => (await os.api('GET', '/api/db/notes')).data.some((n) => n.title === 'Seed list'), 'a titled note');
  await forage('new task buy milk');
  await expectText(active, 'New task “buy milk”');
  await page.keyboard.press('Enter');
  const task = await until(async () => (await os.api('GET', '/api/db/tasks')).data[0], 'a task was created');
  assert.equal(task.title, 'buy milk');
  for (const field of ['notes', 'done', 'doneAt', 'due', 'time', 'priority', 'list', 'tags', 'subtasks', 'repeat', 'order']) assert.ok(field in task, `task has ${field}`);
  assert.equal(task.done, false);
  await expectText(page.locator('.toast').last(), 'buy milk');
  await forage('new task');
  await page.keyboard.press('Enter');
  assert.equal(await page.getByLabel('Search everything').inputValue(), 'new task ', 'asks for the words');
  await page.getByLabel('Search everything').pressSequentially('water ferns', { delay: 25 });
  await page.keyboard.press('Enter');
  await until(async () => (await os.api('GET', '/api/db/tasks')).data.some((t) => t.title === 'water ferns'), 'second task');
  const themeBefore = await theme();
  await forage('switch theme');
  await page.keyboard.press('Enter');
  await until(async () => (await theme()) !== themeBefore, 'theme switched');
  await forage('switch theme');
  await page.keyboard.press('Enter');
  await until(async () => (await theme()) === themeBefore, 'theme switched back');
  await forage('settings');
  await expectText(active, 'Settings');
  await page.keyboard.press('Enter');
  await until(async () => (await win('settings').count()) === 1 || (await quick.count()) === 1, 'settings open');
  if (await quick.count()) await page.keyboard.press('Escape');
  else await titleMenu(win('settings'), 'Close');
  // Searching finds what was written.
  await forage('Seed li');
  await items.filter({ hasText: 'Seed list' }).filter({ hasText: 'Note' }).first().click();
  await page.locator('.palette').waitFor({ state: 'detached' });
  // Empty box: recent items and searches, kept on the server.
  await page.keyboard.press('Control+k');
  const list = page.locator('.palette-list');
  await expectText(list, /recent searches/i);
  await expectText(list, 'Seed list');
  await expectText(list, 'Seed li');
  await shot('shell-forage-recent');
  await page.keyboard.press('Escape');
  await sleep(500);
  await page.reload();
  await page.locator('.dock').waitFor();
  await page.keyboard.press('Control+k');
  await items.filter({ hasText: 'Seed li' }).filter({ hasText: 'Search' }).first().click();
  assert.equal(await page.getByLabel('Search everything').inputValue(), 'Seed li', 'a recent search fills the box');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+k');
  await page.getByRole('button', { name: 'Clear recent' }).click();
  await until(async () => !(await list.innerText()).toLowerCase().includes('recent searches'), 'recents cleared');
  await page.keyboard.press('Escape');
  // Lock and sign out by command.
  await forage('lock');
  await expectText(active, 'Lock screen');
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'Unlock' }).waitFor();
  // Resizing the browser while locked must not squash the windows.
  await page.setViewportSize({ width: 1200, height: 760 });
  await page.setViewportSize({ width: 1366, height: 820 });
  await page.getByLabel('Password').fill('secret1');
  await page.getByRole('button', { name: 'Unlock' }).click();
  await page.locator('.dock').waitFor();
  for (const w of await page.locator('.window:visible').all()) assert.ok((await w.boundingBox()).width > 300, 'windows keep their size');
  assert.ok((await page.locator('.window:visible').count()) > 0, 'there was a window to check');
  await forage('sign out');
  await expectText(active, 'Sign out');
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'Sign in', exact: true }).waitFor();

  // ============================================================ another person sees none of it
  await os.register('bea');
  await page.keyboard.press('Control+k');
  assert.equal(await page.locator('.palette-item', { hasText: 'Seed' }).count(), 0);
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('.window').count(), 0);
  await inClearing(1);

  // ============================================================ a narrow window
  await page.setViewportSize({ width: 520, height: 760 });
  await launch('Planter');
  await shot('shell-narrow');
  await page.keyboard.press('Alt+e');
  await shot('shell-narrow-canopy');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Quick settings' }).click();
  await shot('shell-narrow-quick');
});
console.log('shell ok');
