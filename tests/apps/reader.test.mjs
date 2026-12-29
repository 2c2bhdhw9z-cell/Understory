/** Clicks through every Reader feature. Screenshots: tests/shots/reader-*.png */
import { withOS, until, expectText, assert, sleep } from '../harness.mjs';

const step = (name) => { if (process.env.STEPS) console.log('-', name); };

await withOS(async (os) => {
  const { page } = os;
  await os.register('ada');
  await os.api('PATCH', '/api/settings', { garden: false });
  const writeFile = (path, text) => page.evaluate(([p, t]) => fetch(`/api/fs/write?path=${encodeURIComponent(p)}`, { method: 'PUT', headers: { 'X-Understory': '1' }, body: t }).then((r) => r.status), [path, text]);
  const record = async (id) => (await os.api('GET', '/api/db/readerbooks')).data.find((b) => b.id === id || b.title === id);
  let win = await os.open('reader');
  const button = (name) => win.getByRole('button', { name, exact: true });
  const text = () => win.locator('.reader-page');
  const scroll = () => win.locator('.reader-scroll').evaluate((el) => el.scrollTop);
  const reload = async () => { await page.reload(); win = page.locator('.window[data-app="reader"]'); };

  /** Drags the mouse across the words, like a reader would. */
  async function select(needle) {
    const r = await text().evaluate((el, n) => {
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const i = node.data.indexOf(n);
        if (i < 0) continue;
        node.parentElement.scrollIntoView({ block: 'center' });
        const range = document.createRange();
        range.setStart(node, i);
        range.setEnd(node, i + n.length);
        const rects = range.getClientRects();
        const a = rects[0];
        const b = rects[rects.length - 1];
        return { x1: a.left + 0.5, y1: a.top + a.height / 2, x2: b.right - 0.5, y2: b.top + b.height / 2 };
      }
    }, needle);
    await sleep(150);
    await page.mouse.move(r.x1, r.y1);
    await page.mouse.down();
    await page.mouse.move(r.x2, r.y2, { steps: 8 });
    await page.mouse.up();
    await win.locator('.reader-pop').waitFor();
  }

  step('empty shelf, then the sample');
  await expectText(win, 'Nothing on the shelf yet');
  await win.getByRole('button', { name: 'Read "Field notes"' }).click();
  await expectText(text(), 'Field notes from the lower wood');
  assert.equal(await win.getByRole('button', { name: 'Read aloud from here' }).count(), 0, 'hidden without speech voices');

  step('contents');
  await button('Contents, bookmarks and highlights').click();
  await win.getByRole('navigation', { name: 'Contents' }).getByRole('button', { name: 'The stump' }).click();
  await until(async () => (await scroll()) > 100, 'jumped');
  await expectText(win.locator('.reader-status'), 'The stump');

  step('bookmark');
  await button('Bookmark this place (Ctrl+D)').click();
  await button('Remove bookmark here').waitFor();
  await win.getByRole('tab', { name: /Marks/ }).click();
  await expectText(win.locator('.reader-panel'), 'The stump');

  step('highlight and note by dragging the mouse');
  await select('A wren objects to my arrival');
  await button('Highlight leaf').click();
  await until(async () => (await record('sample'))?.highlights?.[0]?.text === 'A wren objects to my arrival', 'highlight saved');
  await expectText(win.locator('mark.reader-hl-leaf'), 'A wren objects');
  await select('widened every letter');
  await button('Add note').click();
  await page.locator('.modal textarea').pressSequentially('Trees keep what we carve.', { delay: 20 });
  await page.locator('.modal').getByRole('button', { name: 'Save' }).click();
  await until(async () => (await record('sample'))?.highlights?.[1]?.note === 'Trees keep what we carve.', 'note saved');
  await expectText(win.locator('.reader-panel'), 'Trees keep what we carve.');
  await os.shot('reader-main');

  step('click a highlight to edit, remove and undo');
  await win.locator('mark.reader-hl-leaf').click();
  await page.locator('.modal').getByRole('radio', { name: 'Rose' }).click();
  await page.locator('.modal').getByRole('button', { name: 'Save' }).click();
  await win.locator('mark.reader-hl-rose').waitFor();
  await win.locator('mark.reader-hl-rose').click();
  await page.locator('.modal').getByRole('button', { name: 'Remove highlight' }).click();
  await until(async () => (await record('sample')).highlights.length === 1, 'removed');
  await page.locator('.toast').getByRole('button', { name: 'Undo' }).click();
  await until(async () => (await record('sample')).highlights.length === 2, 'undone');

  step('search in the text');
  await page.locator('.window[data-app="reader"] .reader-scroll').focus();
  await page.keyboard.press('Control+f');
  await page.keyboard.type('heron', { delay: 40 });
  await expectText(win.locator('.reader-find'), /1 of \d|\d of \d/);
  const first = await win.locator('.reader-find [aria-live]').innerText();
  await page.keyboard.press('Enter');
  await until(async () => (await win.locator('.reader-find [aria-live]').innerText()) !== first, 'next match');
  await win.locator('mark.reader-hit.now').waitFor();
  await page.keyboard.press('Escape');
  assert.equal(await win.locator('mark.reader-hit').count(), 0);

  step('themes, size, width, spacing are kept');
  await button('Text and page settings').click();
  await win.getByRole('tab', { name: 'Sepia' }).click();
  await button('Larger text').click();
  await button('Larger text').click();
  await win.getByRole('tab', { name: 'Wide' }).click();
  await win.getByRole('tab', { name: 'Airy' }).click();
  await win.getByRole('tab', { name: 'Sans' }).click();
  await os.shot('reader-sepia');
  await win.locator('.reader-scroll.reader-sepia').waitFor();

  step('position is remembered');
  await button('Contents, bookmarks and highlights').click();
  await win.locator('.reader-scroll').hover();
  await win.locator('.reader-scroll').evaluate((el) => { el.scrollTop = 0; });
  await sleep(200);
  for (let i = 0; i < 6; i++) { await page.mouse.wheel(0, 200); await sleep(80); }
  await until(async () => (await record('sample')).block > 3 && (await record('sample')).progress > 0.1, 'position saved');
  // Wheel scrolling and the delayed save can lag under load: take the place once both have stopped moving.
  let at;
  await until(async () => {
    const before = [await scroll(), (await record('sample')).block];
    await sleep(900);
    at = (await record('sample')).block;
    return at === before[1] && (await scroll()) === before[0];
  }, 'position settled', 15000);
  await reload();
  await expectText(win, 'Field notes');
  await until(async () => (await scroll()) > 100, 'restored after reload');
  await sleep(400);
  assert.ok(Math.abs((await record('sample')).block - at) <= 1, 'same place');
  assert.equal(await win.locator('mark[data-h]').count() >= 2, true);
  assert.match(await text().getAttribute('style'), /20px/);
  await button('Library').click();
  await expectText(win.locator('.reader-book'), '2 highlights');
  await os.shot('reader-library');

  step('save notes to Files');
  await win.locator('.reader-open').click();
  await button('Contents, bookmarks and highlights').click();
  await win.getByRole('tab', { name: /Marks/ }).click();
  await button('Save notes to Files…').click();
  await page.locator('.modal').getByRole('button', { name: 'Save', exact: true }).click();
  await until(async () => (await page.evaluate(() => fetch('/api/fs/raw?path=' + encodeURIComponent('/Documents/Notes on Field notes.md')).then((r) => r.text()))).includes('> A wren objects to my arrival'), 'notes file');
  await button('Library').click();

  step('open a text file with the button');
  const body = Array.from({ length: 30 }, (_, i) => `Paragraph ${i + 1} of the walk goes on and on, right across the page and\nover a hard wrapped line so that it must be joined up again nicely.`).join('\n\n');
  await writeFile('/Documents/walk.txt', `CHAPTER ONE\n\n${body}\n\nChapter Two\n\nThe end <script>window.pwned = 1</script> is here.`);
  await button('Open a file').click();
  await page.locator('.modal').getByRole('button', { name: /walk\.txt/ }).dblclick();
  await expectText(text(), 'right across the page and over a hard wrapped line');
  await expectText(text(), '<script>window.pwned = 1</script>');
  await button('Contents, bookmarks and highlights').click();
  await win.getByRole('tab', { name: 'Contents' }).click();
  await win.getByRole('navigation', { name: 'Contents' }).getByRole('button', { name: 'Chapter Two' }).click();
  await until(async () => (await scroll()) > 500, 'jumped to chapter two');
  await button('Contents, bookmarks and highlights').click();

  step('HTML cannot run anything; Markdown; .book files open in Reader');
  await writeFile('/Documents/page.html', '<html><head><title>x</title><style>body{display:none}</style></head><body><h1>Safe page</h1><p onclick="window.pwned=1">Words <img src="x" onerror="window.pwned=1"> here</p><script>window.pwned=1</script><a href="javascript:window.pwned=1">bad</a></body></html>');
  await writeFile('/Documents/tale.book', '# A tale\n\n## Part one\n\nOnce, in a wood.\n');
  await page.evaluate(async () => { const { apps } = await import('/core/apps.js'); await apps.open('reader', { path: '/Documents/page.html' }); });
  await expectText(text(), 'Safe page');
  await text().locator('p').click();
  assert.equal(await page.evaluate(() => window.pwned), undefined);
  assert.equal(await text().locator('script, style, [onclick], a[href^="javascript"]').count(), 0);
  const openers = await page.evaluate(async () => { const { apps } = await import('/core/apps.js'); return ['/a.book', '/a.md', '/a.txt'].map((p) => apps.openersFor(p).map((a) => a.id)); });
  assert.deepEqual(openers[0], ['reader']);
  assert.ok(!openers[1].includes('reader') && !openers[2].includes('reader'), 'Notes and Writer keep their files');
  await page.evaluate(async () => { const { apps } = await import('/core/apps.js'); await apps.openPath('/Documents/tale.book'); });
  await expectText(text(), 'Once, in a wood.');
  await until(async () => (await record('tale'))?.progress === 1, 'a short text counts as read');

  step('markdown, keyboard bookmark, time left, Escape keeps a note');
  await writeFile('/Documents/long.md', '# Long walk\n\n' + Array.from({ length: 60 }, (_, i) => `## Mile ${i + 1}\n\n${'word '.repeat(60)}`).join('\n\n'));
  await button('Library').click();
  await button('Open a file').click();
  await page.locator('.modal').getByRole('button', { name: /long\.md/ }).dblclick();
  await expectText(win.locator('.reader-status'), '17 min left');
  await win.locator('.reader-scroll').focus();
  await page.keyboard.press('PageDown');
  await until(async () => (await scroll()) > 100, 'page down scrolls');
  await sleep(500);
  await page.keyboard.press('Control+d');
  await until(async () => (await record('long')).bookmarks.length === 1, 'bookmarked');
  await button('Contents, bookmarks and highlights').click();
  await win.getByRole('tab', { name: /Marks/ }).click();
  await button('Delete bookmark').click();
  await until(async () => (await record('long')).bookmarks.length === 0, 'bookmark deleted');
  await select('word word word');
  await button('Add note').click();
  await page.locator('.modal textarea').pressSequentially('do not lose me', { delay: 20 });
  await page.keyboard.press('Escape');
  await until(async () => (await record('long')).highlights[0]?.note === 'do not lose me', 'note kept on Escape');
  await button('Contents, bookmarks and highlights').click();

  step('a highlight across paragraphs survives edits to the file; links and pictures resolve');
  await writeFile('/Documents/pic.svg', '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><circle cx="20" cy="20" r="18" fill="green"/></svg>');
  await writeFile('/Documents/two.md', '# Two\n\nFirst paragraph ends here.\n\nSecond one begins now.\n\n![a dot](pic.svg)\n\n[the tale](tale.book)\n');
  const openTwo = () => page.evaluate(async () => { const { apps } = await import('/core/apps.js'); await apps.open('reader', { path: '/Documents/two.md' }); });
  await openTwo();
  await expectText(text(), 'Second one begins now.');
  await until(async () => (await text().locator('img').evaluate((i) => i.naturalWidth)) === 40, 'relative picture shown');
  const point = (needle, end) => text().locator('p', { hasText: needle }).evaluate((p, [n, e]) => {
    const r = document.createRange();
    const i = p.firstChild.data.indexOf(n);
    r.setStart(p.firstChild, i);
    r.setEnd(p.firstChild, i + n.length);
    const box = r.getBoundingClientRect();
    return { x: e ? box.right - 0.5 : box.left + 0.5, y: box.top + box.height / 2 };
  }, [needle, end]);
  const from = await point('ends here.', false);
  const to = await point('Second one', true);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 10 });
  await page.mouse.up();
  await button('Highlight gold').click();
  await until(async () => (await record('two'))?.highlights.length === 1, 'saved');
  assert.match((await record('two')).highlights[0].text, /^ends here\.\s+Second one$/);
  assert.equal(await text().locator('mark.reader-hl-gold').count(), 2);
  await button('Library').click();
  await writeFile('/Documents/two.md', '# Two\n\nA new opening was added.\n\nFirst paragraph ends here.\n\nSecond one begins now.\n\n[the tale](tale.book)\n');
  await openTwo();
  await expectText(text(), 'A new opening was added.');
  assert.equal((await text().locator('mark.reader-hl-gold').allInnerTexts()).join(' '), 'ends here. Second one');
  await text().getByRole('link', { name: 'the tale' }).click();
  await expectText(text(), 'Once, in a wood.');

  step('search Ctrl+K finds a note and opens the book');
  assert.ok((await os.api('GET', '/api/search?q=carve')).data.some((r) => r.collection === 'readerbooks' && r.id === 'sample'));
  await page.keyboard.press('Control+k');
  await page.keyboard.type('carve', { delay: 40 });
  await page.locator('.palette-item, [role="option"]', { hasText: 'Field notes' }).first().click();
  await expectText(text(), 'Field notes from the lower wood');

  step('read aloud with a voice (stubbed, the test browser has none)');
  await page.addInitScript(() => {
    const spoken = [];
    window.spoken = spoken;
    window.SpeechSynthesisUtterance = class { constructor(t) { this.text = t; } };
    Object.defineProperty(window, 'speechSynthesis', { value: {
      getVoices: () => [{ name: 'Test voice', lang: 'en' }], speak: (u) => spoken.push(u), cancel() {}, pause() { window.paused = true; }, resume() { window.paused = false; }, addEventListener() {}, removeEventListener() {},
    } });
  });
  await reload();
  await button('Library').click();
  await win.locator('.reader-open', { hasText: 'walk' }).click();
  await win.locator('.reader-scroll').evaluate((el) => { el.scrollTop = 0; });
  await sleep(700);
  await button('Read aloud from here').click();
  await until(async () => (await page.evaluate(() => window.spoken.map((u) => u.text).join(''))).startsWith('CHAPTER ONE'), 'speaks the first block');
  await page.evaluate(() => window.spoken.at(-1).onend());
  await expectText(win.locator('.reader-speaking'), 'Paragraph 1 ');
  await button('Pause reading').click();
  assert.equal(await page.evaluate(() => window.paused), true);
  await button('Resume reading').click();
  await button('Stop reading').click();
  assert.equal(await win.locator('.reader-speaking').count(), 0);

  step('remove from the shelf');
  await button('Library').click();
  await button('Remove page from the shelf').click();
  await until(async () => !(await record('page')), 'removed');

  step('dusk and narrow');
  await win.locator('.reader-open', { hasText: 'Field notes' }).click();
  await button('Text and page settings').click();
  await win.getByRole('tab', { name: 'Dusk' }).click();
  await button('Text and page settings').click();
  await os.api('PATCH', '/api/settings', { theme: 'light' });
  await win.evaluate((w) => { w.style.width = '460px'; w.style.height = '600px'; });
  await button('Contents, bookmarks and highlights').click();
  await sleep(500);
  await os.shot('reader-narrow');
});
console.log('reader ok');
