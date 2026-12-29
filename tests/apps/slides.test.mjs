import { withOS, assert, sleep, until, expectText } from '../harness.mjs';

const deckOf = async (os, name) => (await os.api('GET', `/api/fs/raw?path=${encodeURIComponent(`/Documents/${name}.deck`)}`)).data;

await withOS(async (os) => {
  await os.register('ada');
  const page = os.page;
  const win = await os.open('slides');
  await win.getByRole('button', { name: 'New deck: Blank' }).click();
  await page.getByRole('dialog').getByRole('textbox').fill('Forest talk');
  await page.getByRole('button', { name: 'Create', exact: true }).click();
  await win.locator('[data-field="title"]').waitFor();
  await win.getByRole('button', { name: 'Maximize' }).click().catch(() => {});

  // type straight on the slide, slowly, pausing while autosave runs
  await os.type(win.locator('.slides-stage [data-field="title"]'), 'The quiet');
  await sleep(1500);
  await page.keyboard.type(' forest', { delay: 60 });
  await page.keyboard.press('Enter');
  await page.keyboard.type('What grows when nobody rushes', { delay: 20 });
  await until(async () => (await deckOf(os, 'Forest talk')).slides[0].title === 'The quiet forest', 'title saved');
  assert.equal((await deckOf(os, 'Forest talk')).slides[0].subtitle, 'What grows when nobody rushes');

  // new bullets slide: heading, bullets with Enter and Tab
  await win.getByRole('button', { name: 'Add slide' }).click();
  await sleep(200);
  await page.keyboard.type('Three habits', { delay: 30 });
  await page.keyboard.press('Enter');
  await page.keyboard.type('Grow slowly', { delay: 30 });
  await page.keyboard.press('Enter');
  await page.keyboard.type('Share through roots', { delay: 30 });
  await page.keyboard.press('Enter');
  await page.keyboard.press('Tab');
  await page.keyboard.type('quietly', { delay: 30 });
  await page.keyboard.press('Enter');
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.type('Rest in winter', { delay: 30 });
  await until(async () => (await deckOf(os, 'Forest talk')).slides[1].body === 'Grow slowly\nShare through roots\n\tquietly\nRest in winter', 'bullets saved');

  // notes
  await os.type(win.getByLabel('Speaker notes'), 'Pause here.', 30);

  // layouts from the chooser
  for (const [layout, field, text] of [['Quote', 'quote', 'The best time to plant a tree was twenty years ago.'], ['Big number', 'number', '400'], ['Two columns', 'title', 'Then and now'], ['Section', 'title', 'Winter'], ['Image', 'title', 'A clearing']]) {
    await win.getByRole('button', { name: 'New slide', exact: false }).first().click();
    await page.getByRole('dialog').getByRole('button', { name: layout, exact: true }).click();
    await win.locator(`.slides-stage [data-field="${field}"]`).click();
    await page.keyboard.type(text, { delay: 8 });
    await sleep(150);
  }
  await os.shot('slides-image-empty');

  // picture from Files
  const png = await page.evaluate(async () => {
    const c = document.createElement('canvas'); c.width = 900; c.height = 500;
    const g = c.getContext('2d');
    const grad = g.createLinearGradient(0, 0, 0, 500); grad.addColorStop(0, '#f6c95f'); grad.addColorStop(1, '#1e5b3a');
    g.fillStyle = grad; g.fillRect(0, 0, 900, 500);
    g.fillStyle = '#0f3322'; for (let i = 0; i < 9; i++) { g.beginPath(); g.moveTo(i * 110, 500); g.lineTo(i * 110 + 55, 180 + (i % 3) * 60); g.lineTo(i * 110 + 110, 500); g.fill(); }
    const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
    await fetch('/api/fs/write?path=' + encodeURIComponent('/Pictures/pines.png'), { method: 'PUT', headers: { 'X-Understory': '1' }, body: blob });
    return true;
  });
  assert.ok(png);
  await win.getByRole('button', { name: 'Choose a picture from Files' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'pines.png' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Open', exact: true }).click();
  await win.locator('.slides-stage .sl-pic img').waitFor();
  await until(async () => (await deckOf(os, 'Forest talk')).slides.at(-1).image === '/Pictures/pines.png', 'picture saved');
  await os.shot('slides-editor-image');

  // theme
  await win.getByRole('button', { name: 'Theme' }).click();
  await os.shot('slides-themes');
  await page.getByRole('dialog').getByRole('button', { name: 'Autumn' }).click();
  await until(async () => (await deckOf(os, 'Forest talk')).theme === 'autumn', 'theme saved');

  const thumbs = win.locator('.slides-thumb');
  assert.equal(await thumbs.count(), 7);
  await thumbs.nth(1).click();
  await os.shot('slides-editor-bullets');

  // drag to reorder: put the bullets slide last
  await thumbs.nth(1).dragTo(thumbs.nth(6), { targetPosition: { x: 80, y: 85 } });
  await until(async () => (await deckOf(os, 'Forest talk')).slides[6].title === 'Three habits', 'reordered');
  // undo / redo
  await win.getByRole('button', { name: 'Undo' }).click();
  await until(async () => (await deckOf(os, 'Forest talk')).slides[1].title === 'Three habits', 'undo');
  await win.getByRole('button', { name: 'Redo' }).click();
  await until(async () => (await deckOf(os, 'Forest talk')).slides[6].title === 'Three habits', 'redo');
  await page.keyboard.press('Control+z');
  await until(async () => (await deckOf(os, 'Forest talk')).slides[1].title === 'Three habits', 'undo key');

  // duplicate, delete with the Delete key, undo from the toast
  await thumbs.nth(1).click();
  await page.keyboard.press('Control+d');
  await until(async () => (await thumbs.count()) === 8, 'duplicated');
  await thumbs.nth(2).click();
  await page.keyboard.press('Delete');
  await until(async () => (await thumbs.count()) === 7, 'deleted');
  await page.getByRole('status').getByRole('button', { name: 'Undo' }).last().click();
  await until(async () => (await thumbs.count()) === 8, 'restored');
  await thumbs.nth(2).click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  await until(async () => (await thumbs.count()) === 7, 'deleted again');

  // undo while typing keeps working
  await thumbs.nth(0).click();
  await win.locator('.slides-stage [data-field="title"]').click();
  await page.keyboard.press('End');
  await page.keyboard.type(' ZZZ', { delay: 30 });
  await page.keyboard.press('Control+z');
  await expectText(win.locator('.slides-stage [data-field="title"]'), /^The quiet forest$/);

  // presenting
  await thumbs.nth(1).click();
  await win.getByRole('button', { name: 'One by one' }).click();
  await thumbs.nth(0).click();
  await win.getByRole('button', { name: 'Present' }).click();
  const show = page.getByRole('dialog', { name: 'Presentation' });
  await show.waitFor();
  await sleep(700);
  await os.shot('slides-present-title');
  await expectText(show.locator('.sp-count'), '1 / 7');
  await page.keyboard.press('ArrowRight');
  await expectText(show.locator('.sp-count'), '2 / 7');
  await sleep(100);
  assert.equal(await show.locator('.sp-layer:not(.sp-leaving) li.sl-wait').count(), 4);
  await page.keyboard.press('Space');
  await page.keyboard.press('Space');
  assert.equal(await show.locator('.sp-layer:not(.sp-leaving) li.sl-wait').count(), 2);
  await page.keyboard.press('n');
  await expectText(show.locator('.sp-note-text'), 'Pause here.');
  await sleep(700);
  await os.shot('slides-present-notes');
  await page.mouse.click(300, 300);
  await page.mouse.click(300, 300);
  await page.mouse.click(300, 300);
  await expectText(show.locator('.sp-count'), '3 / 7');
  await page.keyboard.press('ArrowLeft');
  await expectText(show.locator('.sp-count'), '2 / 7');
  await page.keyboard.press('g');
  await sleep(300);
  await os.shot('slides-present-grid');
  await show.getByRole('button', { name: 'Go to slide 7' }).click();
  await expectText(show.locator('.sp-count'), '7 / 7');
  await sleep(1200);
  await expectText(show.locator('.sp-time'), /00:0[2-9]|00:[1-5]\d/);
  await page.keyboard.press('Escape');
  await show.waitFor({ state: 'detached' });
  await until(async () => (await win.locator('.slides-thumb').nth(6).getAttribute('aria-current')) === 'true', 'editor follows the show');

  // export: a standalone page that works on its own
  await win.getByRole('button', { name: 'Export' }).click();
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('menuitem', { name: 'Download as a web page (.html)' }).click()]);
  assert.equal(download.suggestedFilename(), 'Forest talk.html');
  const file = '/projects/sandbox/Understory/tests/shots/slides-export.html';
  await download.saveAs(file);
  const solo = await os.newPage();
  await solo.goto('file://' + file);
  await solo.keyboard.press('ArrowRight');
  await sleep(600);
  await os.shot('slides-export', solo);
  await expectText(solo.locator('#hud'), '2 / 7');
  await solo.keyboard.press('End');
  await sleep(600);
  assert.ok(await solo.locator('.page.on img').evaluate((i) => i.complete && i.naturalWidth === 900));
  await solo.close();
  (await import('node:fs')).rmSync(file);

  // print: the frame holds one page per slide
  await win.getByRole('button', { name: 'Export' }).click();
  await page.getByRole('menuitem', { name: 'Print or save as PDF' }).click();
  await until(async () => (await page.frameLocator('iframe.slides-print').locator('.page').count()) === 7, 'print pages');

  // reload keeps the deck open with everything in it
  await page.reload();
  const again = page.locator('.window[data-app="slides"]');
  await again.locator('.slides-thumb').nth(6).waitFor();
  assert.equal(await again.locator('.slides-thumb').count(), 7);
  await again.getByRole('button', { name: 'Back to your decks' }).click();
  await again.getByRole('button', { name: 'Open Forest talk' }).waitFor();
  await sleep(300);
  await os.shot('slides-shelf');
  await again.getByRole('button', { name: 'New deck: Talk' }).click();
  await page.getByRole('button', { name: 'Create', exact: true }).click();
  await again.locator('.slides-thumb').nth(5).waitFor();
  await again.getByLabel('Deck name').fill('Renamed talk');
  await again.getByLabel('Deck name').press('Enter');
  await until(async () => (await os.api('GET', '/api/fs/stat?path=' + encodeURIComponent('/Documents/Renamed talk.deck'))).status === 200, 'renamed');
  await again.locator('.slides-thumb').nth(1).click();
  await again.getByRole('button', { name: 'Theme' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Birch' }).click();
  await os.shot('slides-template');
  // narrow window
  await page.evaluate(() => { const w = document.querySelector('.window[data-app="slides"]'); w.style.width = '540px'; w.style.height = '560px'; });
  await sleep(400);
  await os.shot('slides-narrow');
  console.log('slides ok');
});

// edge cases: typing around autosaves, reload, clipboard, keys, uploads, files changed elsewhere
await withOS(async (os) => {
  await os.register('ada');
  const page = os.page;
  // a deck made outside the app opens from its path, as Files would do it
  await page.evaluate(async () => { const { fs } = await import('/core/data.js'); await fs.write('/Documents/Edge.deck', JSON.stringify({ theme: 'moss', slides: [{ layout: 'bullets', title: 'Edge', body: 'one' }, { layout: 'columns', title: 'Cols' }] })); });
  await page.evaluate(async () => { const { apps } = await import('/core/apps.js'); await apps.openPath('/Documents/Edge.deck'); });
  const win = page.locator('.window[data-app="slides"]');
  await win.locator('.slides-thumb').nth(1).waitFor();
  const list = win.locator('.slides-stage [data-field="body"]');
  // select everything in the list, delete, type again
  await list.click();
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Delete');
  await page.keyboard.type('fresh', { delay: 30 });
  await page.keyboard.press('Enter');
  await page.keyboard.type('second', { delay: 30 });
  await until(async () => (await deckOf(os, 'Edge')).slides[0].body === 'fresh\nsecond', 'retyped list');
  // wait longer than the autosave, then keep typing: the caret must not move
  await sleep(5000);
  await page.keyboard.type(' line', { delay: 40 });
  await until(async () => (await deckOf(os, 'Edge')).slides[0].body === 'fresh\nsecond line', 'typing after a save');
  // paste several lines into the list
  await page.keyboard.press('Enter');
  await page.evaluate(() => { const d = new DataTransfer(); d.setData('text/plain', 'alpha\nbeta'); document.activeElement.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })); });
  await sleep(1200);
  assert.equal((await deckOf(os, 'Edge')).slides[0].body, 'fresh\nsecond line\nalpha\nbeta');
  // title: select all and replace, then reload at once
  const title = win.locator('.slides-stage [data-field="title"]');
  await title.click();
  await page.keyboard.press('Control+a');
  await page.keyboard.type('Replaced <b>&', { delay: 20 });
  await page.reload();
  await win.locator('.slides-thumb').nth(1).waitFor();
  assert.equal((await deckOf(os, 'Edge')).slides[0].title, 'Replaced <b>&');
  await expectText(win.locator('.slides-stage [data-field="title"]'), 'Replaced <b>&');
  // two columns typing
  await win.locator('.slides-thumb').nth(1).click();
  await win.locator('.slides-stage [data-field="body"]').click();
  await page.keyboard.type('left one', { delay: 20 });
  await win.locator('.slides-stage [data-field="body2"]').click();
  await page.keyboard.type('right one', { delay: 20 });
  await until(async () => { const s = (await deckOf(os, 'Edge')).slides[1]; return s.body === 'left one' && s.body2 === 'right one'; }, 'columns');
  // strip keys: copy, paste, move, skip
  await win.locator('.slides-thumb').nth(0).click();
  await page.keyboard.press('Control+c');
  await page.keyboard.press('Control+v');
  await until(async () => (await win.locator('.slides-thumb').count()) === 3, 'pasted slide');
  await page.keyboard.press('Control+Shift+ArrowDown');
  await until(async () => (await deckOf(os, 'Edge')).slides[2].title === 'Replaced <b>&', 'moved by key');
  await win.locator('.slides-thumb').nth(1).click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Skip when presenting' }).click();
  await until(async () => (await deckOf(os, 'Edge')).slides[1].skip, 'skip');
  await win.locator('.slides-thumb').nth(0).click();
  await win.getByRole('button', { name: 'Present' }).click();
  await expectText(page.locator('.sp-count'), '1 / 2');
  await page.keyboard.press('2');
  await page.keyboard.press('Enter');
  await expectText(page.locator('.sp-count'), '2 / 2');
  await page.keyboard.press('b');
  await page.keyboard.press('l');
  await page.mouse.move(400, 400);
  await page.keyboard.press('Home');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await expectText(page.locator('.sp-end'), 'End of the presentation');
  await page.keyboard.press('ArrowRight');
  await page.locator('.sp').waitFor({ state: 'detached' });
  // transitions menu
  await win.getByRole('button', { name: 'Transition' }).click();
  await page.getByRole('menuitem', { name: 'All slides: Zoom' }).click();
  await until(async () => (await deckOf(os, 'Edge')).transition === 'zoom', 'transition');
  // picture upload from the computer, and dropping one onto the slide
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAFElEQVR42mNk+M9QzwAEjDAGNzAAAGWBBAFl4Ic4AAAAAElFTkSuQmCC', 'base64');
  await win.getByRole('button', { name: 'Picture' }).click();
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('menuitem', { name: 'Upload from this computer…' }).click()]);
  await chooser.setFiles({ name: 'leaf.png', mimeType: 'image/png', buffer: png });
  await until(async () => (await deckOf(os, 'Edge')).slides.some((s) => s.image === '/Pictures/leaf.png'), 'uploaded');
  await page.evaluate(async (b64) => {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const d = new DataTransfer();
    d.items.add(new File([bytes], 'dropped.png', { type: 'image/png' }));
    document.querySelector('.slides-canvas').dispatchEvent(new DragEvent('drop', { dataTransfer: d, bubbles: true, cancelable: true }));
  }, png.toString('base64'));
  await until(async () => (await deckOf(os, 'Edge')).slides.some((s) => s.image === '/Pictures/dropped.png'), 'dropped');
  // a file that is not a deck says so
  await page.evaluate(async () => { const { fs } = await import('/core/data.js'); await fs.write('/Documents/Broken.deck', 'not json'); const { apps } = await import('/core/apps.js'); await apps.openPath('/Documents/Broken.deck'); });
  await expectText(win, 'not a slide deck');
  // renamed and trashed elsewhere
  await win.getByRole('button', { name: 'Back to your decks' }).click();
  await win.getByRole('button', { name: 'Open Edge', exact: true }).click();
  await win.locator('.slides-thumb').first().waitFor();
  // changed elsewhere: the editor takes it, unless something here is unsaved
  await page.evaluate(async () => { const { fs } = await import('/core/data.js'); const d = JSON.parse(await fs.readText('/Documents/Edge.deck')); d.slides[0].title = 'Changed outside'; await fs.write('/Documents/Edge.deck', JSON.stringify(d)); });
  await expectText(win.locator('.slides-thumb').first(), 'Changed outside');
  await page.evaluate(async () => { const { fs } = await import('/core/data.js'); await fs.move('/Documents/Edge.deck', '/Documents/Moved.deck'); });
  await until(async () => (await win.getByLabel('Deck name').inputValue()) === 'Moved', 'follows rename');
  await page.evaluate(async () => { const { fs } = await import('/core/data.js'); await fs.trash('/Documents/Moved.deck'); });
  await expectText(win.locator('.slides-banner'), 'trash');
  await win.getByRole('button', { name: 'Restore it' }).click();
  await win.locator('.slides-banner').waitFor({ state: 'detached' });
  // shelf menu: duplicate and delete with undo
  await win.getByRole('button', { name: 'Back to your decks' }).click();
  await win.getByRole('button', { name: 'Options for Moved' }).click();
  await page.getByRole('menuitem', { name: 'Duplicate' }).click();
  await win.getByRole('button', { name: 'Open Moved copy' }).waitFor();
  await win.getByRole('button', { name: 'Options for Moved copy' }).click();
  await page.getByRole('menuitem', { name: 'Move to trash' }).click();
  await win.getByRole('button', { name: 'Open Moved copy' }).waitFor({ state: 'detached' });
  await page.getByRole('status').getByRole('button', { name: 'Undo' }).last().click();
  await win.getByRole('button', { name: 'Open Moved copy' }).waitFor();
  await win.getByRole('button', { name: 'Close', exact: true }).click();

  console.log('slides edges ok');
});

// a deck from a note, text size, centring, numbers, roots and the rest of the menus
await withOS(async (os) => {
  await os.register('ada');
  const page = os.page;
  const note = { title: 'Winter plan', body: '# Goals\n- Plant **oaks**\n- Read more\n  - slowly\nA remark for me.\n\n> Slow is smooth.\n\n## Later\n\n## Why\nBecause it matters.', pinned: false, trashed: false };
  await os.api('POST', '/api/db/notes', note);
  const win = await os.open('slides');
  await win.getByRole('button', { name: 'Maximize' }).click().catch(() => {});
  await win.getByRole('button', { name: 'From a note' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Winter plan' }).click();
  await win.locator('.slides-thumb').nth(4).waitFor();
  const d = await deckOf(os, 'Winter plan');
  assert.deepEqual(d.slides.map((s) => s.layout), ['title', 'bullets', 'quote', 'section', 'bullets']);
  assert.equal(d.slides[1].body, 'Plant oaks\nRead more\n\tslowly');
  assert.equal(d.slides[1].notes, 'A remark for me.');
  assert.equal(d.slides[4].body, 'Because it matters.');
  await win.locator('.slides-thumb').nth(1).click();
  const size = () => win.locator('.slides-stage .sl-list').evaluate((e) => parseFloat(getComputedStyle(e).fontSize));
  const before = await size();
  await win.getByRole('button', { name: 'Larger text' }).click();
  await until(async () => (await size()) > before, 'larger');
  await win.getByRole('button', { name: 'Smaller text' }).click();
  await win.getByRole('button', { name: 'Smaller text' }).click();
  await until(async () => (await size()) < before, 'smaller');
  await win.getByRole('button', { name: 'Centre' }).click();
  await win.getByRole('button', { name: 'Numbers' }).click();
  await expectText(win.locator('.slides-stage .sl-page'), '2');
  await until(async () => { const x = await deckOf(os, 'Winter plan'); return x.numbers && x.slides[1].center && x.slides[1].size === -1; }, 'saved look');
  await os.shot('slides-note');
  // a root from the deck to the note
  await win.getByRole('button', { name: /Link/ }).last().click();
  await page.getByLabel('Search items to link').fill('Winter');
  await page.getByRole('dialog').locator('.list-item', { hasText: 'Note' }).first().click();
  await until(async () => (await os.api('GET', '/api/links')).data.links.length === 1, 'root tied');
  await win.locator('.root-chip').waitFor();
  // present from the thumbnail menu
  await win.locator('.slides-thumb').nth(2).click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Present from here' }).click();
  await expectText(page.locator('.sp-count'), '3 / 5');
  await expectText(page.locator('.sp-layer:not(.sp-leaving) .sl-page'), '3');
  await page.keyboard.press('Escape');
  await page.locator('.sp').waitFor({ state: 'detached' });
  // export menu: save to Files, print with notes, download the deck
  await win.getByRole('button', { name: 'Export' }).click();
  await page.getByRole('menuitem', { name: 'Save the web page to Files' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Save', exact: true }).click();
  await until(async () => (await os.api('GET', '/api/fs/stat?path=' + encodeURIComponent('/Documents/Winter plan.html'))).status === 200, 'html saved');
  await win.getByRole('button', { name: 'Export' }).click();
  await page.getByRole('menuitem', { name: 'Print with speaker notes' }).click();
  await expectText(page.frameLocator('iframe.slides-print').locator('.page .note').nth(1), 'A remark for me.');
  await win.getByRole('button', { name: 'Export' }).click();
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('menuitem', { name: 'Download the deck file (.deck)' }).click()]);
  assert.equal(dl.suggestedFilename(), 'Winter plan.deck');
  // open from Files and rename on the shelf
  await win.getByRole('button', { name: 'Back to your decks' }).click();
  await win.getByRole('button', { name: 'Options for Winter plan' }).click();
  await page.getByRole('menuitem', { name: 'Rename…' }).click();
  await page.getByRole('dialog').getByRole('textbox').fill('Spring plan');
  await page.getByRole('button', { name: 'Rename', exact: true }).click();
  await win.getByRole('button', { name: 'Open Spring plan' }).waitFor();
  await win.getByRole('button', { name: 'Open from Files' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Spring plan.deck' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Open', exact: true }).click();
  await win.locator('.slides-thumb').nth(4).waitFor();
  // locking while presenting leaves the lock screen usable
  await win.getByRole('button', { name: 'Present' }).click();
  await page.locator('.sp').waitFor();
  await page.keyboard.press('Alt+l');
  await page.getByLabel('Password').waitFor();
  assert.equal(await page.locator('.sp').count(), 0);
  await page.getByLabel('Password').fill('secret1');
  await page.getByLabel('Password').press('Enter');
  await page.locator('.dock').waitFor();
  await page.evaluate(() => { const w = document.querySelector('.window[data-app="slides"]'); w.classList.remove('maximized'); w.style.width = '540px'; w.style.height = '560px'; w.style.left = '30px'; w.style.top = '10px'; });
  await win.locator('.slides-thumb').nth(1).click();
  await sleep(500);
  await os.shot('slides-narrow-extras');
  console.log('slides extras ok');
});

// the remaining controls named in the feature list
await withOS(async (os) => {
  await os.register('ada');
  const page = os.page;
  const win = await os.open('slides');
  await win.getByRole('button', { name: 'New deck: Project update' }).click();
  await page.getByRole('button', { name: 'Create', exact: true }).click();
  const thumbs = win.locator('.slides-thumb');
  await thumbs.nth(3).waitFor();
  const slides = async () => (await deckOf(os, 'Project update')).slides;
  await thumbs.nth(3).click();
  await win.getByRole('button', { name: 'Layout' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Quote', exact: true }).click();
  await until(async () => (await slides())[3].layout === 'quote', 'layout changed');
  await thumbs.nth(3).click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Move up' }).click();
  await until(async () => (await slides())[2].layout === 'quote', 'moved up');
  await thumbs.nth(2).click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Move down' }).click();
  await until(async () => (await slides())[3].layout === 'quote', 'moved down');
  await win.getByRole('button', { name: 'Duplicate slide (Ctrl+D)' }).click();
  await until(async () => (await slides()).length === 5, 'duplicate button');
  await win.getByRole('button', { name: 'Delete slide' }).click();
  await until(async () => (await slides()).length === 4, 'delete button');
  // paste a picture onto a title slide with nothing on it, then fit it
  await win.getByRole('button', { name: 'Add slide' }).click();
  await sleep(300);
  await page.evaluate(async () => {
    const c = document.createElement('canvas'); c.width = 40; c.height = 20; c.getContext('2d').fillRect(0, 0, 40, 20);
    const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
    const d = new DataTransfer(); d.items.add(new File([blob], 'image.png', { type: 'image/png' }));
    document.activeElement.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true }));
  });
  await win.locator('.slides-stage .sl-pic img').waitFor();
  await win.getByRole('button', { name: 'Show whole picture' }).click();
  await until(async () => (await slides()).some((s) => s.fit === 'contain'), 'whole picture');
  await win.getByRole('button', { name: 'Fill the frame' }).waitFor();
  await win.getByRole('button', { name: 'Replace picture' }).click();
  await page.getByRole('dialog').getByRole('button', { name: /\.png$/ }).first().click();
  await page.getByRole('dialog').getByRole('button', { name: 'Open', exact: true }).click();
  // right-click steps back while presenting; T resets the timer
  await thumbs.nth(1).click();
  await win.getByRole('button', { name: 'Present' }).click();
  await expectText(page.locator('.sp-count'), '2 / 5');
  await sleep(1600);
  await page.keyboard.press('t');
  await expectText(page.locator('.sp-time'), '00:00');
  await page.locator('.sp-main').click({ button: 'right', position: { x: 300, y: 300 } });
  await expectText(page.locator('.sp-count'), '1 / 5');
  await page.locator('.sp').getByRole('button', { name: 'Stop presenting (Esc)' }).click();
  await page.locator('.sp').waitFor({ state: 'detached' });
  console.log('slides controls ok');
});
