import { withOS, PHONE, assert, until, sleep } from '../harness.mjs';

/** A finger, sent through the browser's own input pipeline. */
export async function finger(page) {
  const cdp = await page.context().newCDPSession(page);
  const send = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  const at = async (locator) => { const b = await locator.boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; };
  return {
    async hold(locator) { const [x, y] = await at(locator); await send('touchStart', x, y); await sleep(800); await send('touchEnd', x, y); },
    async doubleTap(locator) { const [x, y] = await at(locator); for (let i = 0; i < 2; i++) { await send('touchStart', x, y); await send('touchEnd', x, y); await sleep(90); } },
  };
}

await withOS(async (os) => {
  const { page } = os;
  await os.register('pia');
  const root = page.locator('html');
  assert.match(await root.getAttribute('class'), /\bphone\b/);
  assert.match(await root.getAttribute('class'), /\btouch\b/);
  const touch = await finger(page);

  // Home screen: at most four apps and the all-apps button.
  assert.ok((await page.locator('.dock .dock-item:visible').count()) <= 5);

  // An app fills the screen and the dock steps aside; the back arrow returns home.
  await page.locator('.dock [aria-label="Files"]').tap();
  const win = page.locator('.window[data-app="files"]');
  await win.waitFor();
  const box = await win.boundingBox();
  assert.equal(Math.round(box.width), 390);
  assert.ok(box.y >= 44 && box.height > 640, `window ${JSON.stringify(box)}`);
  await page.locator('.dock').waitFor({ state: 'hidden' });

  // Touch and hold is right-click; lifting the finger does not also open the item.
  await win.locator('.files-app.narrow .files-view [role="option"]').first().waitFor(); // the first layout can still move
  await touch.hold(win.locator('.files-view').getByText('Documents', { exact: true }));
  await page.getByRole('menuitem', { name: 'Open', exact: true }).waitFor();
  assert.equal(await page.locator('.menu').count(), 1);
  assert.match(await win.locator('.win-title').innerText(), /Home/);
  await page.getByRole('menuitem', { name: 'Open', exact: true }).tap();
  await until(async () => (await win.locator('.win-title').innerText()).includes('Documents'), 'menu opens the folder');

  // Files opens on a single tap.
  await win.getByTitle('Up one folder').or(win.getByLabel('Up one folder')).first().tap();
  await win.locator('.files-view').getByText('Pictures', { exact: true }).tap();
  await until(async () => (await win.locator('.win-title').innerText()).includes('Pictures'), 'a tap opens the folder');

  // Double-tap is double-click.
  await page.evaluate(() => { window.doubles = 0; addEventListener('dblclick', () => { window.doubles += 1; }, true); });
  await touch.doubleTap(win.locator('.win-title'));
  await until(() => page.evaluate(() => window.doubles > 0), 'double-tap sends dblclick');

  await win.getByRole('button', { name: 'Minimize' }).tap();
  await page.locator('.dock').waitFor({ state: 'visible' });
  assert.equal(await win.isVisible(), false);

  // All apps opens without pushing the keyboard up.
  await page.getByRole('button', { name: 'All apps' }).tap();
  await page.locator('.launcher-app', { hasText: 'Notes' }).waitFor();
  assert.notEqual(await page.evaluate(() => document.activeElement.tagName), 'INPUT');
  await page.locator('.launcher-app', { hasText: 'Notes' }).tap();
  await page.locator('.window[data-app="notes"]').waitFor();

  // The layers button switches between open apps.
  await page.getByRole('button', { name: /Canopy view/ }).tap();
  await page.locator('.canopy-card', { hasText: 'Files' }).tap();
  await win.waitFor();
  await os.shot('phone-shell');

  // Lock with a finger, unlock with the keyboard.
  await page.locator('.topbar .avatar').tap();
  await page.getByRole('menuitem', { name: /Lock screen/ }).tap();
  await page.getByLabel('Password').fill('secret1');
  await page.getByRole('button', { name: 'Unlock' }).tap();
  await page.locator('.topbar').waitFor({ state: 'visible' });
}, PHONE);
console.log('phone shell ok');
