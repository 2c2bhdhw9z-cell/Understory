/** Clicks through every feature of the Files app like a person would. */
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { withOS, expectText, assert, until, sleep } from '../harness.mjs';

const scratch = mkdtempSync(path.join(tmpdir(), 'files-test-'));

/** A one second 440 Hz tone. */
function wav() {
  const rate = 8000;
  const data = Buffer.alloc(rate * 2);
  for (let i = 0; i < rate; i++) data.writeInt16LE(Math.round(Math.sin((i / rate) * Math.PI * 2 * 440) * 9000), i * 2);
  const head = Buffer.alloc(44);
  head.write('RIFF', 0); head.writeUInt32LE(36 + data.length, 4); head.write('WAVE', 8); head.write('fmt ', 12);
  head.writeUInt32LE(16, 16); head.writeUInt16LE(1, 20); head.writeUInt16LE(1, 22); head.writeUInt32LE(rate, 24);
  head.writeUInt32LE(rate * 2, 28); head.writeUInt16LE(2, 32); head.writeUInt16LE(16, 34); head.write('data', 36);
  head.writeUInt32LE(data.length, 40);
  return Buffer.concat([head, data]);
}

/** A zip made by Python, to prove archives from other tools open. */
function pythonZip() {
  const file = path.join(scratch, 'trail-kit.zip');
  execFileSync('python3', ['-c', `
import zipfile, sys
with zipfile.ZipFile(sys.argv[1], 'w', zipfile.ZIP_DEFLATED) as z:
    z.writestr('packing list.txt', 'tent\\nstove\\nmap\\n' * 50)
    z.writestr('maps/north ridge.md', '# North ridge\\n\\nFollow the cairns.')
    z.writestr('maps/café.txt', 'open at dawn')
    z.writestr('../outside.txt', 'must stay inside the folder')
`, file]);
  return readFileSync(file);
}

await withOS(async (os) => {
  const { page } = os;
  const step = (name) => console.log('  ·', name);

  // Only Notes opens .md here, whatever other apps exist, so double-click behaviour is predictable.
  await page.route('**/api/apps', async (route) => {
    const response = await route.fetch();
    const list = await response.json();
    for (const app of list) app.opens = app.id === 'notes' ? ['.md'] : [];
    await route.fulfill({ response, json: list });
  });

  await os.register('ada');
  // Desktop plants can sit on top of windows and take their clicks (reported to the shell owner).
  await os.api('PATCH', '/api/settings', { garden: false });
  await page.locator('.dock [aria-label="Files"]').click();
  const win = page.locator('.window[data-app="files"]').first();
  await win.locator('.files-app').waitFor();

  const item = (name) => win.getByRole('option', { name, exact: true });
  const names = async () => win.locator('.files-view [role="option"]').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));
  const selected = async () => win.locator('.files-view [role="option"][aria-selected="true"]').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));
  /** Selection is applied just after rendering, so poll for it. */
  const selection = async (expected, message) => until(async () => JSON.stringify(await selected()) === JSON.stringify(expected), `${message || 'selection'} ${JSON.stringify(expected)}`);
  const places = win.getByRole('navigation', { name: 'Places' });
  const place = (name) => places.getByRole('button', { name: new RegExp(`^${name}`) });
  const crumbs = win.getByRole('navigation', { name: 'Path' });
  const crumb = (name) => crumbs.getByRole('button', { name, exact: true });
  const tool = (name) => win.locator('.files-nav, .files-actions').getByRole('button', { name, exact: true });
  const menu = (label) => page.getByRole('menuitem', { name: label });
  const listing = async (folder) => (await os.api('GET', `/api/fs/list?path=${encodeURIComponent(folder)}`)).data.map((f) => f.name);
  const exists = async (p) => (await os.api('GET', `/api/fs/stat?path=${encodeURIComponent(p)}`)).status === 200;
  const read = async (p) => page.evaluate(async (u) => (await fetch(u)).text(), `/api/fs/raw?path=${encodeURIComponent(p)}`);
  const write = async (p, text) => page.evaluate(async ([u, t]) => (await fetch(u, { method: 'PUT', headers: { 'X-Understory': '1' }, body: t })).status, [`/api/fs/write?path=${encodeURIComponent(p)}`, text]);
  const go = async (name) => { await place(name).click(); await until(async () => (await win.locator('.files-view').getAttribute('aria-label')) === `${name} contents`, `open ${name}`); };
  /** The menu starts listening for Escape a tick after it appears, so wait like a person would. */
  const closeMenu = async () => {
    await sleep(120);
    await page.keyboard.press('Escape');
    await page.locator('.menu').waitFor({ state: 'detached' });
  };
  const toast = (text) => page.locator('.toast', { hasText: text }).last(); // the newest
  const dialog = page.locator('.modal[role="dialog"]').last();
  const rename = win.getByRole('textbox', { name: 'New name' });
  const chooseFiles = async (button, files) => {
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), button.click()]);
    await chooser.setFiles(files);
  };

  step('sidebar, storage and empty states');
  for (const p of ['Home', 'Documents', 'Pictures', 'Music', 'Downloads', 'Starred', 'Recent', 'Trash']) await place(p).waitFor();
  await expectText(win.locator('.files-storage'), 'used by 0 files');
  assert.deepEqual(await names(), ['Documents', 'Downloads', 'Music', 'Pictures', 'Projects']);
  await go('Downloads');
  await win.getByText('This folder is empty').waitFor();

  step('new folder, typed slowly with a pause, then navigation');
  await go('Home');
  await item('Documents').dblclick();
  await tool('New folder').click();
  await rename.waitFor();
  assert.equal(await rename.inputValue(), 'New folder');
  await rename.pressSequentially('Trip plans', { delay: 60 });
  await write('/Documents/arrived-while-typing.txt', 'live'); // a change elsewhere must not disturb the box
  await item('arrived-while-typing.txt').waitFor();
  await sleep(5000);
  await rename.pressSequentially(' 2027', { delay: 60 });
  assert.equal(await rename.inputValue(), 'Trip plans 2027');
  await rename.press('Enter');
  await item('Trip plans 2027').waitFor();
  assert.ok((await listing('/Documents')).includes('Trip plans 2027'));

  await item('Trip plans 2027').dblclick();
  await expectText(crumbs, 'Trip plans 2027');
  await tool('Back').click();
  await item('Trip plans 2027').waitFor();
  await selection(['Trip plans 2027'], 'back selects the folder we came from');
  await tool('Forward').click();
  await win.getByText('This folder is empty').waitFor();
  await tool('Up one folder').click();
  await item('Trip plans 2027').waitFor();
  await crumb('Home').click();
  await item('Projects').waitFor();
  assert.equal(await tool('Up one folder').isDisabled(), true);

  step('new text file, rename with F2, clashes and Escape');
  await go('Documents');
  await tool('New text file').click();
  await rename.waitFor();
  await rename.pressSequentially('ideas', { delay: 40 }); // the stem is preselected, so ".txt" stays
  await rename.press('Enter');
  await item('ideas.txt').waitFor();
  assert.ok((await listing('/Documents')).includes('ideas.txt'));
  await item('arrived-while-typing.txt').click();
  await page.keyboard.press('F2');
  await rename.fill('ideas.txt');
  await rename.press('Enter');
  await toast('already exists').waitFor();
  assert.equal(await rename.isVisible(), true, 'still editing after a clash');
  await rename.fill('Projects'); // fine as a file name here; no folder of that name in Documents
  await rename.press('Escape');
  await item('arrived-while-typing.txt').waitFor();
  await item('arrived-while-typing.txt').click();
  await page.keyboard.press('F2');
  await rename.fill('field-notes.txt');
  await item('ideas.txt').click(); // clicking elsewhere keeps the new name
  await item('field-notes.txt').waitFor();

  step('upload by button, with thumbnails');
  const picture = async (hue) => Buffer.from(await page.evaluate((h) => {
    const c = Object.assign(document.createElement('canvas'), { width: 640, height: 420 });
    const g = c.getContext('2d');
    const sky = g.createLinearGradient(0, 0, 0, 420);
    sky.addColorStop(0, `hsl(${h} 55% 72%)`);
    sky.addColorStop(1, `hsl(${h + 30} 45% 40%)`);
    g.fillStyle = sky;
    g.fillRect(0, 0, 640, 420);
    g.fillStyle = `hsl(${h + 120} 35% 24%)`;
    g.beginPath(); g.moveTo(0, 420); g.lineTo(200, 160); g.lineTo(400, 420); g.fill();
    g.beginPath(); g.moveTo(220, 420); g.lineTo(440, 200); g.lineTo(640, 420); g.fill();
    g.fillStyle = '#fff4c2';
    g.beginPath(); g.arc(500, 90, 42, 0, 7); g.fill();
    return c.toDataURL('image/png').split(',')[1];
  }, hue), 'base64');
  const video = Buffer.from(await page.evaluate(async () => {
    const canvas = Object.assign(document.createElement('canvas'), { width: 320, height: 180 });
    const g = canvas.getContext('2d');
    const recorder = new MediaRecorder(canvas.captureStream(25), { mimeType: 'video/webm' });
    const chunks = [];
    recorder.ondataavailable = (e) => chunks.push(e.data);
    const stopped = new Promise((r) => { recorder.onstop = r; });
    recorder.start();
    for (let i = 0; i < 30; i++) {
      g.fillStyle = '#17311f'; g.fillRect(0, 0, 320, 180);
      g.fillStyle = '#d9f26b'; g.beginPath(); g.arc(20 + i * 9, 90, 14, 0, 7); g.fill();
      await new Promise((r) => setTimeout(r, 40));
    }
    recorder.stop();
    await stopped;
    const bytes = new Uint8Array(await new Blob(chunks).arrayBuffer());
    let s = '';
    for (const b of bytes) s += String.fromCharCode(b);
    return btoa(s);
  }), 'base64');
  const sunrise = await picture(20);
  const dusk = await picture(220);
  await go('Pictures');
  await chooseFiles(tool('Upload'), [
    { name: 'sunrise.png', mimeType: 'image/png', buffer: sunrise },
    { name: 'dusk.png', mimeType: 'image/png', buffer: dusk },
  ]);
  await item('sunrise.png').waitFor();
  await win.getByRole('region', { name: 'Uploads' }).getByText('Uploaded 2 files').waitFor();
  await until(async () => item('sunrise.png').locator('.files-thumb img').evaluate((i) => i.naturalWidth === 192), 'small thumbnail');
  await win.getByRole('button', { name: 'Hide uploads' }).click();
  await go('Documents');
  await chooseFiles(tool('Upload'), [
    { name: 'Plan.md', mimeType: 'text/markdown', buffer: Buffer.from('# Canopy walk\n\n- bring **water**\n- leave at [dawn](https://example.org)\n\nThe heron nests by the weir.') },
    { name: 'budget.csv', mimeType: 'text/csv', buffer: Buffer.from('item,cost\n"Boots, leather",120\nMap,8\n') },
    { name: 'tone.wav', mimeType: 'audio/wav', buffer: wav() },
    { name: 'walk.webm', mimeType: 'video/webm', buffer: video },
  ]);
  await item('walk.webm').waitFor();
  await expectText(win.locator('.files-storage'), /used by \d+ files/);
  await expectText(win.locator('.files-legend'), 'Images');

  step('drop files and folders from the computer');
  const dropFiles = async (locator, files) => {
    const transfer = await page.evaluateHandle((list) => {
      const dt = new DataTransfer();
      for (const [name, text] of list) dt.items.add(new File([text], name, { type: 'text/plain' }));
      return dt;
    }, files);
    for (const type of ['dragenter', 'dragover', 'drop']) await locator.dispatchEvent(type, { dataTransfer: transfer });
  };
  await go('Downloads');
  const transfer = await page.evaluateHandle(() => { const dt = new DataTransfer(); dt.items.add(new File(['x'], 'x.txt')); return dt; });
  await win.locator('.files-view').dispatchEvent('dragover', { dataTransfer: transfer });
  await win.getByText('Drop to upload into Downloads').waitFor();
  await dropFiles(win.locator('.files-view'), [['dropped.txt', 'came from the desktop'], ['second.txt', 'two']]);
  await item('dropped.txt').waitFor();
  assert.equal(await read('/Downloads/dropped.txt'), 'came from the desktop');
  await dropFiles(win.locator('.files-view'), [['dropped.txt', 'same name again']]);
  await dialog.getByRole('button', { name: 'Keep both' }).click();
  await item('dropped (2).txt').waitFor();
  await dropFiles(place('Music'), [['for-music.txt', 'onto the sidebar']]);
  await until(async () => (await listing('/Music')).includes('for-music.txt'), 'drop on sidebar');

  step('a real drop from the computer, folders and all');
  const pack = path.join(scratch, 'expedition');
  mkdirSync(path.join(pack, 'photos', 'empty'), { recursive: true });
  writeFileSync(path.join(pack, 'route.txt'), 'north, then up');
  writeFileSync(path.join(pack, 'photos', 'note.md'), '# cairn');
  writeFileSync(path.join(scratch, 'loose.txt'), 'on its own');
  const cdp = await page.context().newCDPSession(page);
  const dropReal = async (locator, files) => {
    const b = await locator.boundingBox();
    const at = { x: b.x + b.width / 2, y: b.y + b.height - 40, data: { items: [], files, dragOperationsMask: 1 } };
    for (const type of ['dragEnter', 'dragOver', 'drop']) await cdp.send('Input.dispatchDragEvent', { type, ...at });
  };
  await dropReal(win.locator('.files-view'), [pack, path.join(scratch, 'loose.txt')]);
  await item('expedition').waitFor();
  await item('loose.txt').waitFor();
  await until(async () => (await exists('/Downloads/expedition/photos/note.md')) && (await exists('/Downloads/expedition/photos/empty')), 'whole tree uploaded');
  assert.equal(await read('/Downloads/expedition/route.txt'), 'north, then up');
  await dropReal(item('expedition'), [path.join(scratch, 'loose.txt')]);
  await until(async () => exists('/Downloads/expedition/loose.txt'), 'dropped onto a folder');

  step('upload a whole folder from the menu');
  await go('Home');
  await item('Projects').dblclick();
  await win.getByText('This folder is empty').waitFor();
  await win.locator('.files-view').click({ button: 'right', position: { x: 300, y: 300 } });
  const [folderChooser] = await Promise.all([page.waitForEvent('filechooser'), menu('Upload a folder').click()]);
  await folderChooser.setFiles(pack);
  await item('expedition').waitFor();
  await until(async () => exists('/Projects/expedition/photos/note.md'), 'folder upload keeps the tree');
  await go('Downloads');

  step('a finishing upload never pulls focus out of the search box');
  await page.route('**/api/fs/write?path=%2FDownloads%2Flate*', async (route) => { await sleep(1200); await route.continue().catch(() => {}); });
  await chooseFiles(tool('Upload'), [{ name: 'late.txt', mimeType: 'text/plain', buffer: Buffer.from('slow') }]);
  const filterBox = win.getByRole('textbox', { name: 'Filter or search' });
  await filterBox.click();
  await filterBox.pressSequentially('la', { delay: 60 });
  await until(async () => exists('/Downloads/late.txt'), 'late upload');
  await sleep(600);
  await filterBox.pressSequentially('te', { delay: 60 });
  assert.equal(await filterBox.inputValue(), 'late');
  await filterBox.fill('');
  await page.unroute('**/api/fs/write?path=%2FDownloads%2Flate*');

  await dropFiles(win.locator('.files-actions'), [['on-the-toolbar.txt', 'anywhere in the window']]);
  await item('on-the-toolbar.txt').waitFor();

  step('a big upload shows progress and can be cancelled');
  await page.route('**/api/fs/write?path=%2FDownloads%2Fslow*', async (route) => { await sleep(1500); await route.continue().catch(() => {}); });
  const uploads = win.getByRole('region', { name: 'Uploads' });
  await chooseFiles(tool('Upload'), [{ name: 'slow-x.bin', mimeType: 'application/octet-stream', buffer: Buffer.alloc(1000) }, { name: 'slow-y.bin', mimeType: 'application/octet-stream', buffer: Buffer.alloc(1000) }]);
  await uploads.getByRole('button', { name: 'Cancel all' }).click();
  await uploads.getByText('Uploaded 0 files').waitFor();
  await sleep(1800);
  assert.ok(!(await listing('/Downloads')).some((n) => n.startsWith('slow-')), 'nothing was stored');
  await chooseFiles(tool('Upload'), [{ name: 'slow-a.bin', mimeType: 'application/octet-stream', buffer: Buffer.alloc(3_000_000, 1) }, { name: 'slow-b.bin', mimeType: 'application/octet-stream', buffer: Buffer.alloc(3_000_000, 2) }]);
  await uploads.getByText(/Uploading 2 files/).waitFor();
  await uploads.getByRole('button', { name: 'Cancel slow-b.bin' }).click();
  await item('slow-a.bin').waitFor();
  await uploads.getByText('Uploaded 1 file').waitFor();
  assert.ok(!(await listing('/Downloads')).includes('slow-b.bin'), 'cancelled upload is not stored');
  await page.unroute('**/api/fs/write?path=%2FDownloads%2Fslow*');
  const huge = path.join(scratch, 'huge.bin');
  writeFileSync(huge, Buffer.alloc(65 * 1024 * 1024));
  await chooseFiles(tool('Upload'), huge);
  await uploads.getByText('Too large (64 MB limit).').waitFor();
  await uploads.getByRole('button', { name: 'Hide uploads' }).click();

  step('list view and sortable columns');
  await go('Documents');
  await win.getByRole('tab', { name: 'List view' }).click();
  for (const column of ['Name', 'Modified', 'Type', 'Size']) await win.getByRole('button', { name: `Sort by ${column}` }).waitFor(); // at the default size
  await win.getByRole('button', { name: 'Sort by Type' }).click();
  await win.getByRole('button', { name: 'Sort by Modified' }).click();
  await win.getByRole('button', { name: 'Sort by Size' }).click();
  const bySize = await names();
  assert.equal(bySize[0], 'Trip plans 2027', 'folders first');
  const sizes = await Promise.all(bySize.slice(1).map(async (n) => (await os.api('GET', `/api/fs/stat?path=${encodeURIComponent('/Documents/' + n)}`)).data.size));
  assert.deepEqual(sizes, [...sizes].sort((a, b) => b - a), 'largest first');
  await win.getByRole('button', { name: 'Sort by Size' }).click();
  assert.deepEqual(await names(), [bySize[0], ...bySize.slice(1).reverse()]);
  await win.getByRole('button', { name: 'Sort by Name' }).click();
  assert.deepEqual((await names()).slice(0, 3), ['Trip plans 2027', 'budget.csv', 'field-notes.txt']);
  await win.getByRole('button', { name: 'Sort by Name' }).click();
  assert.equal((await names())[1], 'walk.webm');
  await win.getByRole('button', { name: 'Sort by Name' }).click();
  await win.locator('.files-sort').click();
  await menu(/^Sort by date modified/).click();
  await expectText(win.locator('.files-sort'), 'Date modified');
  await win.locator('.files-sort').click();
  await menu(/^Sort by name/).click();

  step('filter and search everywhere');
  const search = win.getByRole('textbox', { name: /Filter or search|Search all files/ });
  await os.type(search, 'plan');
  await until(async () => (await names()).join() === 'Trip plans 2027,Plan.md', 'filtered');
  await search.fill('heron');
  await win.getByText('Nothing here matches').waitFor();
  await win.getByRole('button', { name: 'Search everywhere' }).first().click();
  await item('Plan.md').waitFor();
  await expectText(item('Plan.md'), 'heron nests');
  await search.fill('');
  await item('budget.csv').waitFor();
  await os.type(search, 'dropped');
  await search.press('Enter');
  await item('dropped (2).txt').waitFor();
  await expectText(crumbs, 'Results for “dropped”');
  await item('dropped.txt').click({ button: 'right' });
  await menu('Show in folder').click();
  await until(async () => (await selected()).join() === 'dropped.txt', 'revealed');
  await expectText(crumbs, 'Downloads');

  step('selection: click, ctrl, shift, arrows, select all, type-ahead');
  await go('Documents');
  await win.getByRole('tab', { name: 'List view' }).click();
  const docs = await names();
  await item(docs[1]).click();
  await item(docs[3]).click({ modifiers: ['Control'] });
  await selection([docs[1], docs[3]]);
  await item(docs[3]).click({ modifiers: ['Control'] });
  await selection([docs[1]]);
  await item(docs[1]).click(); // the anchor of the next range
  await item(docs[4]).click({ modifiers: ['Shift'] });
  await selection(docs.slice(1, 5));
  await expectText(win.locator('.statusbar'), '4 selected');
  await item(docs[0]).click();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await selection([docs[2]]);
  await page.keyboard.press('Shift+ArrowDown');
  await page.keyboard.press('Shift+ArrowDown');
  await selection(docs.slice(2, 5));
  await page.keyboard.press('Escape');
  await selection([]);
  await page.keyboard.press('Control+a');
  assert.equal((await selected()).length, docs.length);
  await page.keyboard.press('End');
  await selection([docs.at(-1)]);
  await page.keyboard.press('Home');
  await selection([docs[0]]);
  await sleep(1000);
  await page.keyboard.type('pla');
  await selection(['Plan.md']);
  await win.getByRole('tab', { name: 'Grid view' }).click();
  await item(docs[0]).click();
  await page.keyboard.press('ArrowRight');
  await selection([docs[1]]);
  await win.locator('.files-view').click({ position: { x: 300, y: 380 } });
  await selection([], 'clicking the background clears');
  const from = await win.locator('.files-view').boundingBox();
  const target = await item(docs[1]).boundingBox();
  await page.mouse.move(from.x + 300, from.y + 380);
  await page.mouse.down();
  await page.mouse.move(target.x + 10, target.y + 10, { steps: 6 });
  await page.mouse.up();
  await sleep(100);
  assert.ok((await selected()).length >= 2 && (await selected()).includes(docs[1]), 'dragging a box selects what it covers');
  await page.keyboard.press('Escape');
  await selection([]);

  step('keyboard: Enter, Backspace, context menu key, Ctrl+F');
  await item('Trip plans 2027').click();
  await page.keyboard.press('Enter');
  await win.getByText('This folder is empty').waitFor();
  await page.keyboard.press('Backspace');
  await selection(['Trip plans 2027']);
  await page.keyboard.press('Shift+F10');
  await menu(/^Open in new window/).waitFor();
  await closeMenu();
  await page.keyboard.press('Control+f');
  await page.keyboard.type('tone', { delay: 40 });
  await until(async () => (await names()).join() === 'tone.wav', 'Ctrl+F filters');
  await page.keyboard.press('Escape');
  await item('Plan.md').waitFor();

  step('copy, cut, paste, duplicate and clashes');
  await item('field-notes.txt').click();
  await page.keyboard.press('Control+x');
  await page.keyboard.press('Control+v'); // pasting where it was cut from just ends the cut
  await until(async () => !(await item('field-notes.txt').getAttribute('class')).includes('cut'), 'cut ended');
  assert.equal(await tool('Paste (Ctrl+V)').isDisabled(), true);
  await item('budget.csv').click({ modifiers: ['Control'] });
  await page.keyboard.press('Control+c');
  await expectText(win.locator('.statusbar'), '2 items copied');
  await item('Trip plans 2027').dblclick();
  await win.getByText('This folder is empty').waitFor();
  await page.keyboard.press('Control+v');
  await item('field-notes.txt').waitFor();
  await item('budget.csv').waitFor();
  await page.keyboard.press('Control+v'); // again: both names clash now
  await dialog.getByText('is already in Trip plans 2027').waitFor();
  await dialog.getByRole('checkbox', { name: /all 2 clashes/ }).check();
  await dialog.getByRole('button', { name: 'Keep both' }).click();
  await item('budget (2).csv').waitFor();
  await item('field-notes (2).txt').waitFor();
  await item('budget (2).csv').click();
  await page.keyboard.press('Control+d');
  await item('budget (2) (2).csv').waitFor();
  await item('budget (2) (2).csv').click();
  await page.keyboard.press('Control+x');
  assert.match(await item('budget (2) (2).csv').getAttribute('class'), /cut/);
  await tool('Back').click();
  await item('Plan.md').waitFor();
  await tool('Paste (Ctrl+V)').click();
  await item('budget (2) (2).csv').waitFor();
  assert.ok(!(await exists('/Documents/Trip plans 2027/budget (2) (2).csv')), 'cut moved it');
  assert.equal(await tool('Paste (Ctrl+V)').isDisabled(), true, 'cut clipboard is emptied');
  await item('field-notes.txt').click();
  await page.keyboard.press('Control+c');
  await item('Trip plans 2027').click({ button: 'right' });
  await menu('Paste into folder').click();
  await dialog.getByText('is already in Trip plans 2027').waitFor();
  await dialog.getByRole('button', { name: 'Keep both' }).click();
  await until(async () => (await listing('/Documents/Trip plans 2027')).includes('field-notes (3).txt'), 'kept both');
  const before = (await listing('/Documents/Trip plans 2027')).length;
  await item('Trip plans 2027').click({ button: 'right' });
  await menu('Paste into folder').click();
  await dialog.getByRole('button', { name: 'Replace' }).click();
  await until(async () => (await os.api('GET', '/api/fs/trash')).data.some((f) => f.name === 'field-notes.txt'), 'the replaced file goes to the Trash');
  assert.equal((await listing('/Documents/Trip plans 2027')).length, before);

  step('the toolbar buttons work too');
  await write('/Documents/hand.txt', 'h');
  await item('hand.txt').click();
  await tool('Copy (Ctrl+C)').click();
  await item('Trip plans 2027').dblclick();
  await tool('Paste (Ctrl+V)').click();
  await item('hand.txt').click();
  await tool('Cut (Ctrl+X)').click();
  assert.match(await item('hand.txt').getAttribute('class'), /cut/);
  await page.keyboard.press('Escape'); // cancels the cut
  await until(async () => !(await item('hand.txt').getAttribute('class')).includes('cut'), 'cut cancelled');
  await item('hand.txt').click();
  await tool('Rename (F2)').click();
  await rename.fill('glove.txt');
  await rename.press('Enter');
  await item('glove.txt').waitFor();
  await tool('Back').click();
  await item('hand.txt').click();
  await tool('Move to Trash (Delete)').click();
  await dialog.getByRole('button', { name: 'Move to Trash' }).click();
  await item('hand.txt').waitFor({ state: 'detached' });

  step('drag onto folders, the path bar and the sidebar');
  await item('budget (2) (2).csv').dragTo(item('Trip plans 2027'));
  await until(async () => (await listing('/Documents/Trip plans 2027')).includes('budget (2) (2).csv'), 'moved into folder');
  await toast('Moved “budget (2) (2).csv”').getByRole('button', { name: 'Undo' }).click();
  await item('budget (2) (2).csv').waitFor();
  await item('Trip plans 2027').dblclick();
  await item('budget (2).csv').dragTo(crumb('Documents'));
  await until(async () => (await listing('/Documents')).includes('budget (2).csv'), 'moved via breadcrumb');
  await item('budget.csv').click();
  await item('field-notes (2).txt').click({ modifiers: ['Control'] });
  await item('budget.csv').dragTo(place('Pictures'));
  await until(async () => { const l = await listing('/Pictures'); return l.includes('budget.csv') && l.includes('field-notes (2).txt'); }, 'moved both via sidebar');
  await item('field-notes.txt').dragTo(place('Trash'));
  await dialog.getByRole('button', { name: 'Move to Trash' }).click();
  await until(async () => !(await exists('/Documents/Trip plans 2027/field-notes.txt')), 'dragged to trash');
  await tool('Back').click();
  await item('Plan.md').waitFor();
  await page.keyboard.down('Control');
  await item('ideas.txt').dragTo(item('Trip plans 2027'));
  await page.keyboard.up('Control');
  await until(async () => (await exists('/Documents/Trip plans 2027/ideas.txt')), 'ctrl-drag copies');
  assert.ok(await exists('/Documents/ideas.txt'), 'the original stays');

  step('context menus on items and the background');
  await item('ideas.txt').click({ button: 'right' });
  for (const label of [/^Open Enter/, /^Preview/, /^Cut/, /^Copy Ctrl/, /^Duplicate/, /^Move to…/, /^Copy to…/, /^Rename/, /^Star/, /^Download/, /^Compress to ZIP/, /^Version history/, /^Properties/, /^Move to Trash/]) await menu(label).waitFor();
  await menu(/^Copy to…/).click();
  await dialog.getByRole('button', { name: 'Up one folder' }).click();
  await dialog.locator('.file-picker').getByRole('button', { name: 'Downloads' }).click();
  await dialog.getByRole('button', { name: 'Choose' }).click();
  await until(async () => (await exists('/Downloads/ideas.txt')) && (await exists('/Documents/ideas.txt')), 'copied to');
  await write('/Documents/wander.txt', 'w');
  await item('wander.txt').click({ button: 'right' });
  await menu(/^Move to…/).click();
  await dialog.getByRole('button', { name: 'Up one folder' }).click();
  await dialog.locator('.file-picker').getByRole('button', { name: 'Downloads' }).click();
  await dialog.getByRole('button', { name: 'Choose' }).click();
  await until(async () => (await exists('/Downloads/wander.txt')) && !(await exists('/Documents/wander.txt')), 'moved to');
  await item('ideas.txt').click();
  await page.keyboard.press('Control+c');
  await go('Home');
  await item('Projects').dblclick();
  await win.getByText('expedition').first().waitFor();
  await win.locator('.files-view').click({ button: 'right', position: { x: 300, y: 300 } });
  await menu(/^Paste/).click();
  await item('ideas.txt').waitFor();
  await go('Documents');
  await win.locator('.files-view').click({ button: 'right', position: { x: 300, y: 380 } });
  for (const label of [/^New folder/, /^New text file/, /^Upload files/, /^Upload a folder/, /^Paste/, /^Select all/, /^Grid view/, /^List view/, /^Sort by name/, /^Refresh/, /^Folder properties/]) await menu(label).waitFor();
  await menu(/^New folder/).click();
  await rename.press('Enter');
  await item('New folder').waitFor();
  await item('New folder').click({ button: 'right' });
  await menu('Open in new window').click();
  await until(async () => (await page.locator('.window[data-app="files"]').count()) === 2, 'second window');
  const other = page.locator('.window[data-app="files"]').nth(1);
  await other.getByText('This folder is empty').waitFor();
  await other.getByRole('button', { name: 'Close', exact: true }).click();

  step('star and Recent');
  await item('ideas.txt').click();
  await tool('Star').click();
  await item('ideas.txt').locator('.files-star').waitFor();
  await item('Trip plans 2027').click({ button: 'right' });
  await menu(/^Star/).click();
  await go('Starred').catch(() => {});
  await until(async () => (await names()).join() === 'Trip plans 2027,ideas.txt', 'starred');
  await item('Trip plans 2027').click({ button: 'right' });
  await menu('Remove star').click();
  await until(async () => (await names()).join() === 'ideas.txt', 'unstarred');
  await place('Recent').click();
  await until(async () => (await win.locator('.files-view').getAttribute('aria-label')) === 'Recent contents', 'recent');
  await item('ideas.txt').first().waitFor();
  assert.ok(!(await names()).includes('Documents'), 'recent lists files only');

  step('download one file and several as a zip');
  await go('Documents');
  await item('Plan.md').click();
  const [single] = await Promise.all([page.waitForEvent('download'), tool('Download').first().click()]);
  assert.equal(single.suggestedFilename(), 'Plan.md');
  assert.match(readFileSync(await single.path(), 'utf8'), /Canopy walk/);
  await item('Trip plans 2027').click({ modifiers: ['Control'] });
  const [several] = await Promise.all([page.waitForEvent('download'), win.locator('.files-actions').getByRole('button', { name: 'Download' }).click()]);
  assert.equal(several.suggestedFilename(), 'Archive.zip');
  const saved = path.join(scratch, 'download.zip');
  writeFileSync(saved, readFileSync(await several.path()));
  const inside = execFileSync('python3', ['-c', 'import zipfile,sys; z=zipfile.ZipFile(sys.argv[1]); assert z.testzip() is None; print("|".join(z.namelist()))', saved]).toString();
  assert.match(inside, /Plan\.md/);
  assert.match(inside, /Trip plans 2027\/ideas\.txt/);

  await item('Trip plans 2027').click();
  const [folderZip] = await Promise.all([page.waitForEvent('download'), tool('Download').click()]);
  assert.equal(folderZip.suggestedFilename(), 'Trip plans 2027.zip');

  step('properties');
  await item('Trip plans 2027').click();
  await page.keyboard.press('Alt+Enter');
  await dialog.getByText('Properties').waitFor();
  await expectText(dialog, /Contains\s+\d+ files?, 0 folders/);
  await expectText(dialog, 'Home › Documents');
  await page.keyboard.press('Delete'); // must not reach the folder behind the dialog
  await sleep(300);
  assert.equal(await page.locator('.modal[role="dialog"]').count(), 1);
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  await selection(['Trip plans 2027']);
  await item('Plan.md').click({ modifiers: ['Control'] });
  await page.keyboard.press('Alt+Enter');
  await expectText(dialog, '2 items');
  await expectText(dialog, /Contains\s+\d+ files?/);
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  await go('Pictures');
  await item('sunrise.png').click({ button: 'right' });
  await menu(/^Properties/).click();
  await expectText(dialog, '640 × 420 pixels');
  await expectText(dialog, 'PNG image');
  await dialog.getByRole('checkbox').check();
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  await until(async () => (await os.api('GET', '/api/fs/stat?path=%2FPictures%2Fsunrise.png')).data.starred, 'starred from properties');

  step('preview pane: image, markdown, text, table, audio, video');
  const pane = win.getByRole('complementary', { name: 'Preview' });
  await item('dusk.png').click();
  await expectText(pane, '640 × 420');
  await go('Documents');
  await item('Plan.md').click();
  await pane.getByRole('heading', { name: 'Canopy walk' }).waitFor();
  await item('ideas.txt').click();
  await expectText(pane, 'This file is empty.');
  await write('/Documents/ideas.txt', 'Plant a fern by the window.');
  await expectText(pane, 'Plant a fern'); // the preview follows changes
  await item('budget (2).csv').click();
  await pane.getByRole('cell', { name: 'Boots, leather' }).waitFor();
  await item('tone.wav').click();
  await until(async () => pane.locator('audio').evaluate((a) => a.duration > 0.9 && a.duration < 1.1), 'audio loads');
  await item('walk.webm').click();
  await until(async () => pane.locator('video').evaluate((v) => v.readyState >= 1 && v.videoWidth === 320), 'video loads');
  await write('/Documents/long.txt', 'first line\n' + 'moss '.repeat(100_000));
  await item('long.txt').click();
  await expectText(pane, 'Only the beginning of this long file is shown.');
  await expectText(pane, 'first line');
  await item('walk.webm').click();
  await os.shot('files-preview-video');
  await item('tone.wav').click();
  await page.keyboard.press(' ');
  await dialog.getByText(/^\d+ of \d+$/).waitFor();
  const shownName = dialog.locator('.files-quick-head h3');
  await expectText(shownName, 'tone.wav');
  await page.keyboard.press('ArrowRight');
  await expectText(shownName, 'walk.webm');
  await dialog.locator('.files-quick-head h3').click(); // arrows keep working after clicking inside
  await page.keyboard.press('ArrowLeft');
  await expectText(shownName, 'tone.wav');
  await page.keyboard.press('ArrowRight');
  await expectText(shownName, 'walk.webm');
  await dialog.getByRole('button', { name: /^Previous file/ }).click();
  await expectText(shownName, 'tone.wav');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Escape');
  await selection(['walk.webm'], 'the listing follows the preview');
  await pane.getByRole('button', { name: 'Close preview pane' }).click();
  await pane.waitFor({ state: 'detached' });
  await win.getByRole('button', { name: 'Preview pane' }).click();
  await pane.waitFor();

  step('open, open with, large preview and the text editor');
  await item('Plan.md').click({ button: 'right' });
  await menu('Open with Notes').waitFor();
  await closeMenu();
  await item('Plan.md').dblclick();
  await page.locator('.window[data-app="notes"]').waitFor();
  await page.locator('.window[data-app="notes"]').getByRole('button', { name: 'Close', exact: true }).click();
  await item('ideas.txt').dblclick(); // no app claims .txt here: the large preview opens
  await dialog.getByRole('button', { name: 'Edit' }).click();
  const editor = dialog.getByRole('textbox', { name: 'File content' });
  await until(async () => (await editor.inputValue()) === 'Plant a fern by the window.', 'loaded');
  await editor.click();
  await page.keyboard.press('Control+End');
  await editor.pressSequentially(' Water it.', { delay: 60 });
  await sleep(1500);
  await editor.pressSequentially(' Often.', { delay: 60 });
  await page.keyboard.press('Escape'); // closing never loses typing
  await until(async () => (await read('/Documents/ideas.txt')) === 'Plant a fern by the window. Water it. Often.', 'saved');
  await item('ideas.txt').click();
  await page.keyboard.press(' ');
  await dialog.getByRole('button', { name: 'Edit' }).click();
  await until(async () => (await editor.inputValue()).includes('Often'), 'loaded again');
  await editor.fill('A completely new page.');
  await dialog.getByRole('button', { name: 'Close preview' }).click();
  await until(async () => (await read('/Documents/ideas.txt')) === 'A completely new page.', 'saved on close');

  step('version history: list, preview, restore');
  await item('ideas.txt').click({ button: 'right' });
  await menu('Version history').click();
  await dialog.getByRole('option', { name: /Current version/ }).waitFor();
  await until(async () => (await dialog.getByRole('option').count()) === 4, 'three earlier versions'); // the empty file, then two edits
  await expectText(dialog.locator('.files-versions-view'), 'A completely new page.');
  await dialog.getByRole('option', { name: /^Version 2/ }).click();
  await expectText(dialog.locator('.files-versions-view'), 'Plant a fern');
  await os.shot('files-versions');
  const [old] = await Promise.all([page.waitForEvent('download'), dialog.getByRole('button', { name: 'Download this version' }).click()]);
  assert.ok(readFileSync(await old.path(), 'utf8').length < 80);
  const first = await dialog.locator('.files-versions-view').innerText();
  await dialog.getByRole('button', { name: 'Restore this version' }).click();
  await until(async () => (await read('/Documents/ideas.txt')).trim() === first.trim(), 'restored');
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();

  // Replacing a file by uploading over it keeps the old content as a version.
  await chooseFiles(tool('Upload'), [{ name: 'tally.csv', mimeType: 'text/csv', buffer: Buffer.from('item,cost\nold,1\n') }]);
  await item('tally.csv').waitFor();
  await chooseFiles(tool('Upload'), [{ name: 'tally.csv', mimeType: 'text/csv', buffer: Buffer.from('item,cost\nnew,2\n') }]);
  await dialog.getByRole('button', { name: 'Replace' }).click();
  await until(async () => (await read('/Documents/tally.csv')).includes('new,2'), 'replaced');
  await item('tally.csv').click();
  await pane.getByRole('button', { name: 'History' }).click();
  await dialog.getByRole('option', { name: /^Version 1/ }).click();
  await dialog.getByRole('cell', { name: 'old' }).waitFor();
  await dialog.getByRole('button', { name: 'Restore this version' }).click();
  await until(async () => (await read('/Documents/tally.csv')).includes('old,1'), 'restored by preview pane history');
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();

  step('compress and extract');
  await item('Plan.md').click();
  await item('Trip plans 2027').click({ modifiers: ['Control'] });
  await item('Plan.md').click({ button: 'right' });
  await menu('Compress to ZIP').click();
  await item('Archive.zip').waitFor();
  await item('Archive.zip').click();
  await expectText(pane.getByLabel('Archive contents'), 'Trip plans 2027/ideas.txt');
  await item('Archive.zip').click({ button: 'right' });
  await menu('Extract here').click();
  await item('Archive').waitFor();
  assert.equal(await read('/Documents/Archive/Plan.md'), await read('/Documents/Plan.md'));
  assert.equal(await read('/Documents/Archive/Trip plans 2027/ideas.txt'), await read('/Documents/Trip plans 2027/ideas.txt'));
  await go('Downloads');
  await chooseFiles(tool('Upload'), [{ name: 'trail-kit.zip', mimeType: 'application/zip', buffer: pythonZip() }]);
  await item('trail-kit.zip').waitFor();
  await item('trail-kit.zip').dblclick();
  await dialog.getByLabel('Archive contents').getByText('maps/north ridge.md').waitFor();
  await dialog.getByRole('button', { name: 'Close preview' }).click();
  await item('trail-kit.zip').click();
  await pane.getByRole('button', { name: 'Extract', exact: true }).click();
  await item('trail-kit').waitFor();
  await item('trail-kit.zip').dblclick();
  await dialog.getByRole('button', { name: 'Extract here' }).click();
  await until(async () => exists('/Downloads/trail-kit (2)/maps/north ridge.md'), 'extracted from the large preview');
  await item('trail-kit').waitFor();
  assert.equal(await read('/Downloads/trail-kit/maps/café.txt'), 'open at dawn');
  assert.equal(await read('/Downloads/trail-kit/packing list.txt'), 'tent\nstove\nmap\n'.repeat(50));
  assert.equal(await read('/Downloads/trail-kit/outside.txt'), 'must stay inside the folder');
  assert.ok(!(await exists('/Downloads/outside.txt')));
  await item('trail-kit.zip').click({ button: 'right' });
  await menu('Extract to…').click();
  await dialog.getByRole('button', { name: 'Up one folder' }).click();
  await dialog.locator('.file-picker').getByRole('button', { name: 'Pictures' }).click();
  await dialog.getByRole('button', { name: 'Choose' }).click();
  await until(async () => (await exists('/Pictures/trail-kit/maps/north ridge.md')), 'extracted elsewhere');

  step('Roots links from the preview pane');
  await os.api('POST', '/api/db/notes', { title: 'Heron diary', body: 'by the weir' });
  await go('Documents');
  await item('Plan.md').click();
  await pane.getByRole('button', { name: '+ Link' }).click();
  await os.type(dialog.getByRole('textbox', { name: 'Search items to link' }), 'heron');
  await dialog.getByRole('button', { name: /Heron diary/ }).click();
  await pane.getByRole('button', { name: 'Heron diary', exact: true }).waitFor();

  step('live updates and following a moved folder');
  await write('/Documents/appeared.txt', 'hello');
  await item('appeared.txt').waitFor();
  await os.api('POST', '/api/fs/trash', { path: '/Documents/appeared.txt' });
  await item('appeared.txt').waitFor({ state: 'detached' });
  await item('Trip plans 2027').dblclick();
  await item('ideas.txt').waitFor();
  await os.api('POST', '/api/fs/move', { from: '/Documents/Trip plans 2027', to: '/Documents/Trips' });
  await expectText(crumbs, 'Trips');
  await os.api('POST', '/api/fs/trash', { path: '/Documents/Trips' });
  await until(async () => (await win.locator('.files-view').getAttribute('aria-label')) === 'Documents contents', 'stepped up');

  const tab = await os.newPage({ context: page.context() });
  await tab.goto(os.base);
  await tab.locator('.dock').waitFor();
  await tab.evaluate(() => fetch('/api/fs/write?path=%2FDocuments%2Ffrom-the-other-tab.txt', { method: 'PUT', headers: { 'X-Understory': '1' }, body: 'hi' }));
  await item('from-the-other-tab.txt').waitFor();
  await tab.close();

  step('the preview pane acts on several items');
  await write('/Documents/one.txt', '1');
  await write('/Documents/two.txt', '22');
  await item('one.txt').click();
  await item('two.txt').click({ modifiers: ['Control'] });
  await expectText(pane, '2 items selected');
  const [both] = await Promise.all([page.waitForEvent('download'), pane.getByRole('button', { name: 'Download' }).click()]);
  assert.equal(both.suggestedFilename(), 'Archive.zip');
  await pane.getByRole('button', { name: 'Compress' }).click();
  await item('Archive (2).zip').waitFor();
  await item('one.txt').click();
  await item('two.txt').click({ modifiers: ['Control'] });
  await pane.getByRole('button', { name: 'Move to Trash' }).click();
  await dialog.getByRole('button', { name: 'Move to Trash' }).click();
  await item('two.txt').waitFor({ state: 'detached' });
  await place('Trash').click();
  await item('one.txt').click();
  await pane.getByRole('button', { name: 'Restore' }).click();
  await until(async () => exists('/Documents/one.txt'), 'restored from the pane');
  await item('two.txt').click();
  await pane.getByRole('button', { name: 'Delete forever' }).click();
  await dialog.getByRole('button', { name: 'Delete forever' }).click();
  await item('two.txt').waitFor({ state: 'detached' });
  await go('Documents');

  step('trash: confirm, undo, restore, delete forever, empty');
  await item('Plan.md').click();
  await page.keyboard.press('Delete');
  await dialog.getByText('“Plan.md” will move to the Trash').waitFor();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  assert.ok(await exists('/Documents/Plan.md'));
  await page.keyboard.press('Delete');
  await dialog.getByRole('button', { name: 'Move to Trash' }).click();
  await item('Plan.md').waitFor({ state: 'detached' });
  await toast('Moved “Plan.md” to the Trash').getByRole('button', { name: 'Undo' }).click();
  await item('Plan.md').waitFor();
  await item('Plan.md').click();
  await item('walk.webm').click({ modifiers: ['Control'] });
  await tool('Move to Trash (Delete)').click();
  await dialog.getByRole('button', { name: 'Move to Trash' }).click();
  await item('Plan.md').waitFor({ state: 'detached' });
  const binned = (await os.api('GET', '/api/fs/trash')).data.length;
  await expectText(place('Trash'), String(binned));
  await place('Trash').click();
  await item('Plan.md').waitFor();
  await expectText(win.locator('.files-view'), 'Plan.md');
  await item('Plan.md').click();
  await tool('Restore').first().click();
  await until(async () => exists('/Documents/Plan.md'), 'restored');
  await item('walk.webm').click();
  await tool('Delete forever').first().click();
  await dialog.getByRole('button', { name: 'Delete forever' }).click();
  await item('walk.webm').waitFor({ state: 'detached' });
  assert.ok(!(await os.api('GET', '/api/fs/trash')).data.some((f) => f.name === 'walk.webm'));
  await os.shot('files-trash');
  await tool('Empty Trash').click();
  await dialog.getByRole('button', { name: 'Empty Trash' }).click();
  await win.getByText('The Trash is empty').waitFor();
  assert.deepEqual((await os.api('GET', '/api/fs/trash')).data, []);

  step('a removed default folder can be created again');
  await os.api('POST', '/api/fs/trash', { path: '/Music' });
  await place('Music').click();
  await win.getByRole('button', { name: 'Go to Home' }).click();
  await item('Documents').waitFor();
  await place('Music').click();
  await win.getByRole('button', { name: 'Create it again' }).click();
  await win.getByText('This folder is empty').waitFor();

  step('two windows: drag a file from one into the other');
  await go('Pictures');
  const twin = await os.open('files', { path: '/Downloads' });
  await twin.getByRole('option', { name: 'dropped.txt', exact: true }).waitFor();
  await page.keyboard.press('Alt+ArrowRight');
  await win.locator('.titlebar').click({ position: { x: 120, y: 12 } });
  await page.keyboard.press('Alt+ArrowLeft');
  await item('field-notes (2).txt').dragTo(twin.locator('.files-view'), { targetPosition: { x: 200, y: 400 } });
  await twin.getByRole('option', { name: 'field-notes (2).txt', exact: true }).waitFor();
  await item('field-notes (2).txt').waitFor({ state: 'detached' });
  await twin.getByRole('option', { name: 'field-notes (2).txt', exact: true }).dragTo(item('dusk.png'), { force: true }); // not a folder: nothing happens
  await twin.getByRole('button', { name: 'Close', exact: true }).click();
  await page.keyboard.press('Alt+ArrowDown');

  step('args: {path} and {path, select}; the folder is remembered');
  const second = await os.open('files', { path: '/Pictures', select: '/Pictures/dusk.png' });
  await second.getByRole('option', { name: 'dusk.png', selected: true }).waitFor();
  await second.getByRole('button', { name: 'Close', exact: true }).click();
  const third = await os.open('files', { path: '/Documents/Plan.md' });
  await third.getByRole('option', { name: 'Plan.md', selected: true }).waitFor();
  await third.getByRole('button', { name: 'Close', exact: true }).click();
  await go('Pictures');
  await win.getByRole('tab', { name: 'List view' }).click();
  await sleep(900);
  await page.reload();
  await page.locator('.window[data-app="files"] .files-view[aria-label="Pictures contents"]').waitFor();
  await page.locator('.window[data-app="files"] .files-list').waitFor();

  step('screenshots: dark and light, maximized and small');
  await win.locator('.files-view [role="option"][aria-label="sunrise.png"]').click();
  await win.getByRole('tab', { name: 'Grid view' }).click();
  await os.shot('files-dark');
  await win.getByRole('button', { name: 'Maximize' }).click();
  await sleep(300);
  await os.shot('files-dark-max');
  await win.getByRole('tab', { name: 'List view' }).click();
  await os.api('PATCH', '/api/settings', { theme: 'light' });
  await sleep(400);
  await os.shot('files-light-max');
  await win.getByRole('button', { name: 'Maximize' }).click();
  const box = await win.boundingBox();
  await page.mouse.move(box.x + box.width - 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + 520, box.y + box.height / 2, { steps: 8 });
  await page.mouse.up();
  await sleep(300);
  assert.ok((await win.boundingBox()).width <= 530);
  await win.getByRole('tab', { name: 'Grid view' }).click();
  await os.shot('files-light-small');
  await win.getByRole('button', { name: 'Preview pane' }).click();
  await win.getByRole('complementary', { name: 'Preview' }).waitFor();
  await os.shot('files-light-small-preview');
  await os.api('PATCH', '/api/settings', { theme: 'dark' });
  await sleep(400);
  await os.shot('files-dark-small-preview');
}).finally(() => rmSync(scratch, { recursive: true, force: true }));
console.log('files ok');
