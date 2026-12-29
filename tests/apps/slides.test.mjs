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
