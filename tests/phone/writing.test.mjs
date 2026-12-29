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
  // Journal: no keyboard until the page is tapped, a one-row toolbar with More, delete and undo, the calendar drawer.
  {
    const win = await os.open('journal');
    const entry = win.getByLabel('Journal entry');
    await entry.waitFor();
    assert.ok(!['INPUT', 'TEXTAREA'].includes(await page.evaluate(() => document.activeElement.tagName)), 'no keyboard on open');
    assert.ok((await win.locator('.toolbar').boundingBox()).height < 52, 'toolbar is one row');
    await win.getByRole('radio', { name: 'Calm' }).tap();
    await entry.tap();
    await page.keyboard.type('Frost on the brook');
    await win.getByRole('button', { name: /^More/ }).tap();
    await page.getByRole('menuitem', { name: 'Encrypt…' }).waitFor();
    await page.getByRole('menuitem', { name: 'Daily reminder…' }).waitFor();
    // A tap anywhere else closes a menu (its listeners start a tick after it opens).
    await sleep(100);
    await win.locator('.journal-head h2').tap();
    await page.locator('.menu').waitFor({ state: 'detached' });
    await win.getByRole('button', { name: 'Delete entry' }).tap();
    await until(async () => (await entry.inputValue()) === '', 'deleted');
    await page.locator('.toast').getByRole('button', { name: 'Undo' }).tap();
    await until(async () => (await entry.inputValue()) === 'Frost on the brook', 'restored');
    await win.getByRole('button', { name: 'Calendar and entries' }).tap();
    await win.locator('.journal-item', { hasText: 'Frost on the brook' }).tap();
    await win.locator('.journal-side').waitFor({ state: 'detached' });
    await win.getByRole('tab', { name: 'Moods' }).tap();
    await win.locator('.journal-chart').waitFor();
    await close(win);
  }
  // Slides: make a deck, type under the slide, present with taps and swipes, move and delete by finger.
  {
    const win = await os.open('slides');
    await win.getByRole('button', { name: 'New deck: Blank' }).tap();
    await page.getByRole('button', { name: 'Create', exact: true }).tap();
    const words = win.getByRole('group', { name: 'Slide text' });
    await words.locator('[name=title]').fill('Woods');
    await expectText(win.locator('.slides-stage h1'), 'Woods');
    assert.ok((await win.locator('.slides-stage').boundingBox()).width > 370, 'the slide uses the width');
    await win.getByRole('button', { name: 'New slide', exact: true }).tap();
    await page.locator('.slides-choice', { hasText: 'Bullets' }).tap();
    await words.locator('[name=body]').fill('Oak\nHazel');
    const list = win.locator('.slides-stage .sl-list');
    await expectText(list, 'Hazel');
    assert.equal(await list.evaluate((e) => getComputedStyle(e).fontSize), '38px', 'the slide keeps its own type size');
    await win.locator('.slides-thumb').first().tap();
    await win.getByRole('button', { name: /^Present/ }).tap();
    const show = page.locator('.sp');
    const at = (n) => expectText(show.locator('.sp-count'), `${n} / 2`);
    await at(1);
    await page.touchscreen.tap(280, 300);
    await at(2);
    await touch.swipe(80, 300, 320, 300);
    await at(1);
    await touch.swipe(320, 300, 80, 300);
    await at(2);
    await page.touchscreen.tap(30, 300);
    await at(1);
    await show.getByRole('button', { name: /^Stop presenting/ }).tap();
    await show.waitFor({ state: 'detached' });
    await touch.hold(win.locator('.slides-thumb').nth(1));
    await page.getByRole('menuitem', { name: 'Move earlier' }).tap();
    await expectText(win.locator('.slides-under'), 'Slide 1 of 2 · Bullets');
    await win.getByRole('button', { name: 'Delete slide' }).tap();
    await expectText(win.locator('.slides-under'), 'Slide 1 of 1');
    await page.locator('.toast').getByRole('button', { name: 'Undo' }).tap();
    await expectText(win.locator('.slides-under'), 'of 2');
    await close(win);
  }
  // Cards: no unasked keyboard, add and edit a card by touch-and-hold, study by tapping, delete and undo.
  {
    const win = await os.open('cards');
    await win.getByRole('button', { name: 'New deck' }).tap();
    await page.locator('.modal input').fill('Bird calls');
    await page.getByRole('button', { name: 'Create', exact: true }).tap();
    await win.getByRole('heading', { name: 'Bird calls' }).waitFor();
    await sleep(150); // the desktop focuses the empty form after 50 ms
    assert.notEqual(await page.evaluate(() => document.activeElement.tagName), 'TEXTAREA');
    assert.ok((await win.getByRole('heading', { name: 'Bird calls' }).boundingBox()).width > 200, 'title is not squeezed');
    await win.getByLabel('Front').fill('Two notes');
    await win.getByLabel('Back').fill('Chiffchaff');
    await win.getByRole('button', { name: 'Add card' }).tap();
    const cell = win.locator('.cards-table tbody td').first();
    await touch.hold(cell);
    await page.getByRole('menuitem', { name: 'Edit' }).tap();
    await page.locator('.cards-form textarea').nth(1).fill('Chiffchaff, spring');
    await page.getByRole('button', { name: 'Save card' }).tap();
    await expectText(win.locator('.cards-table'), 'Chiffchaff, spring');
    await win.getByRole('button', { name: 'Delete card Two notes' }).tap();
    await cell.waitFor({ state: 'detached' });
    await page.locator('.toast').getByRole('button', { name: 'Undo' }).tap();
    await cell.waitFor();
    await win.getByRole('button', { name: 'Study', exact: true }).tap();
    await win.locator('.cards-face').tap();
    await expectText(win.locator('.cards-a'), 'Chiffchaff');
    assert.equal(await win.locator('.cards kbd').first().isVisible(), false);
    await win.locator('.cards-rate3').tap();
    await win.getByRole('button', { name: 'End' }).tap();
    await win.getByRole('heading', { name: 'Your decks' }).waitFor();
    await close(win);
  }
}, PHONE);
console.log('phone writing ok');
