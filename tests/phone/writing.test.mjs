/** One tap flow per writing app on an emulated phone: Notes, Writer, Reader, Journal, Slides, Cards. */
import { withOS, PHONE, assert, until, sleep, expectText } from '../harness.mjs';

/** A finger, sent through the browser's own input pipeline. */
async function finger(page) {
  const cdp = await page.context().newCDPSession(page);
  const send = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  return {
    async hold(locator) {
      const b = await locator.boundingBox();
      await send('touchStart', b.x + b.width / 2, b.y + b.height / 2);
      await sleep(800);
      await send('touchEnd');
    },
    async swipe(x1, y1, x2, y2) {
      await send('touchStart', x1, y1);
      for (let i = 1; i <= 8; i++) { await send('touchMove', x1 + ((x2 - x1) * i) / 8, y1 + ((y2 - y1) * i) / 8); await sleep(16); }
      await send('touchEnd');
    },
  };
}

await withOS(async (os) => {
  const { page } = os;
  await os.register('wren');
  const touch = await finger(page);
  const close = (win) => win.getByRole('button', { name: 'Close', exact: true }).first().tap();

  // Notes: list first, one pane at a time, back to the list, touch-and-hold to delete, undo.
  {
    const win = await os.open('notes');
    await win.getByRole('button', { name: 'New note' }).tap();
    await win.getByLabel('Title').fill('Seed order');
    await win.getByLabel('Title').press('Enter');
    await page.keyboard.type('- [ ] acorns');
    assert.equal(await win.locator('.notes-side').count(), 0);
    assert.equal(await win.locator('.notes-preview').isVisible(), false);
    await win.getByRole('tab', { name: 'Preview' }).tap();
    assert.equal(await win.getByLabel('Note text').isVisible(), false);
    await win.locator('.notes-preview input[type=checkbox]').tap();
    await win.getByRole('tab', { name: 'Edit' }).tap();
    await expectText(win.getByLabel('Note text'), '- [x] acorns');
    await win.getByRole('button', { name: 'Notes', exact: true }).tap();
    const item = win.locator('.notes-item', { hasText: 'Seed order' });
    await item.waitFor();
    assert.equal((await win.locator('.notes-side').boundingBox()).width, 390);
    await touch.hold(item);
    await page.getByRole('menuitem', { name: 'Move to Trash' }).tap();
    await item.waitFor({ state: 'detached' });
    await page.locator('.toast').getByRole('button', { name: 'Undo' }).tap();
    await expectText(win.getByLabel('Note text'), 'acorns');
    await close(win);
  }
}, PHONE);
console.log('phone writing ok');
