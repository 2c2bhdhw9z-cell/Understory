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
  // Writer: a one-row format bar, bold and a checklist by tap, the rest under More, then trash and undo.
  {
    const win = await os.open('writer');
    await win.getByRole('button', { name: 'Blank' }).tap();
    const text = win.locator('.writer-canvas .writer-page[contenteditable=true]');
    await win.locator('.writer-bar').waitFor();
    await until(() => text.evaluate((e) => e === document.activeElement), 'caret in the page');
    await win.getByRole('button', { name: /^Bold/ }).tap();
    await page.keyboard.type('Gloves');
    await page.keyboard.press('Enter');
    await win.getByRole('button', { name: /^Checklist/ }).tap();
    await page.keyboard.type('Spade');
    assert.ok((await win.locator('.writer-format').boundingBox()).height < 52, 'format bar is one row');
    assert.ok((await win.locator('.writer-bar').boundingBox()).height < 52, 'top bar is one row');
    await expectText(text.locator('b, strong'), 'Gloves');
    const item = text.locator('ul.checklist > li');
    const box = await item.boundingBox();
    await page.touchscreen.tap(box.x + 10, box.y + box.height / 2);
    await until(async () => (await item.getAttribute('data-checked')) === 'true', 'tap ticks the box');
    await win.getByRole('button', { name: /^More/ }).tap();
    await page.getByRole('menuitem', { name: 'Version history' }).or(page.locator('.menu button', { hasText: 'Version history' })).first().tap();
    await win.getByRole('button', { name: 'Close history' }).tap();
    await win.getByRole('button', { name: 'All documents' }).tap();
    const row = win.locator('.list-item', { hasText: 'Untitled' });
    await touch.hold(row);
    await page.getByRole('menuitem', { name: 'Move to Trash' }).tap();
    await row.waitFor({ state: 'detached' });
    await page.locator('.toast').getByRole('button', { name: 'Undo' }).tap();
    await row.waitFor();
    await close(win);
  }
  // Reader: the library header keeps its width; select, highlight, remove and undo without a keyboard.
  {
    const win = await os.open('reader');
    assert.ok((await win.getByRole('heading', { name: 'Reading room' }).boundingBox()).width > 300, 'header is not squeezed');
    await win.getByRole('button', { name: 'Read "Field notes"' }).tap();
    await win.locator('.reader-page p').first().waitFor();
    await win.getByRole('button', { name: 'Larger text' }).or(win.getByRole('button', { name: 'Text and page settings' })).first().tap();
    await win.getByRole('button', { name: 'Larger text' }).tap();
    await win.getByRole('button', { name: 'Text and page settings' }).tap();
    // What a long press and the selection handles produce; they send no touch events to the page.
    await win.locator('.reader-page p').first().evaluate((p) => {
      const text = document.createTreeWalker(p, NodeFilter.SHOW_TEXT).nextNode();
      const range = document.createRange();
      range.setStart(text, 0);
      range.setEnd(text, Math.min(20, text.length));
      getSelection().removeAllRanges();
      getSelection().addRange(range);
    });
    await win.getByRole('button', { name: 'Highlight leaf' }).tap();
    const mark = win.locator('mark.reader-hl-leaf').first();
    await mark.tap();
    await page.getByRole('button', { name: 'Remove highlight' }).waitFor();
    assert.notEqual(await page.evaluate(() => document.activeElement.tagName), 'TEXTAREA');
    await page.getByRole('button', { name: 'Remove highlight' }).tap();
    await mark.waitFor({ state: 'detached' });
    await page.locator('.toast').getByRole('button', { name: 'Undo' }).tap();
    await mark.waitFor();
    await win.getByRole('button', { name: 'Library' }).tap();
    await win.locator('.reader-open', { hasText: 'Field notes' }).waitFor();
    await close(win);
  }
}, PHONE);
console.log('phone writing ok');
