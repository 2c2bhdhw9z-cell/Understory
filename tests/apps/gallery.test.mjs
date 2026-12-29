import { withOS, assert, until, sleep } from '../harness.mjs';

await withOS(async (os) => {
  const { page } = os;
  await os.register('ada');
  const win = await os.open('gallery');
  const stat = async (path) => os.api('GET', '/api/fs/stat?path=' + encodeURIComponent(path));
  const thumbs = win.locator('.gallery-thumb');
  const viewer = win.locator('.gallery-viewer');
  const title = viewer.locator('.gallery-vbar .title');
  const btn = (name, exact = true) => win.getByRole('button', { name, exact });
  const toast = (name) => page.locator('.toast').getByRole('button', { name });

  // empty state and samples
  await btn('Add sample pictures').click();
  await until(async () => (await thumbs.count()) === 5, 'five samples', 20000);
  assert.equal((await stat('/Pictures/Fern gully.png')).status, 200);
  await until(() => thumbs.first().locator('img').evaluate((i) => i.naturalWidth === 1280), 'thumbnail loads');
  await os.shot('gallery-grid');

  // viewer: arrows, keys, zoom, pan, info
  await btn('Fern gully.png').click();
  await viewer.locator('img.gallery-picture').waitFor();
  const first = await title.innerText();
  await btn('Next picture').click();
  await until(async () => (await title.innerText()) !== first, 'next');
  await btn('Previous picture').click();
  await until(async () => (await title.innerText()) === first, 'previous');
  await page.keyboard.press('ArrowRight');
  await until(async () => (await title.innerText()) !== first, 'arrow key');
  await page.keyboard.press('ArrowLeft');
  await until(async () => (await title.innerText()) === first, 'arrow key back');
  const pic = viewer.locator('.gallery-picture');
  await pic.waitFor();
  const w0 = await until(async () => (await pic.boundingBox())?.width, 'picture drawn');
  await btn('Zoom in').click();
  await btn('Zoom in').click();
  await until(async () => (await pic.boundingBox()).width > w0 * 1.4, 'zoom');
  const x0 = (await pic.boundingBox()).x;
  const sb = await viewer.locator('.gallery-stage').boundingBox();
  await page.mouse.move(sb.x + 300, sb.y + 200);
  await page.mouse.down();
  await page.mouse.move(sb.x + 380, sb.y + 230, { steps: 6 });
  await page.mouse.up();
  await until(async () => (await pic.boundingBox()).x > x0 + 50, 'pan');
  await btn('Fit to window').click();
  await btn('Info').click();
  await until(async () => (await viewer.locator('.gallery-info').innerText()).includes('1280 × 800 px'), 'info');
  await btn('Info').click();

  // rotate and flip on pixels
  const canvas = viewer.locator('canvas.gallery-picture');
  const size = () => canvas.evaluate((c) => [c.width, c.height]);
  const px = (x, y) => canvas.evaluate((c, [x, y]) => Array.from(c.getContext('2d').getImageData(Math.round(x * c.width), Math.round(y * c.height), 1, 1).data), [x, y]);
  await btn('Rotate right').click();
  await until(async () => { const [w, h] = await size(); return h > w; }, 'rotated');
  await btn('Rotate left').click();
  await btn('Flip horizontally').waitFor();
  await viewer.locator('img.gallery-picture').waitFor(); // back to untouched
  await btn('Adjust').click();
  await win.getByLabel('Brightness').fill('100');
  await btn('Flip horizontally').click();
  await canvas.waitFor();
  await sleep(200);
  const leftAfter = await px(0.1, 0.1);
  await btn('Flip horizontally').click();
  await viewer.locator('img.gallery-picture').waitFor();
  await btn('Flip vertically').click();
  await btn('Flip vertically').click();

  // adjustments change the pixels
  await win.getByLabel('Brightness').fill('101');
  await canvas.waitFor();
  await sleep(200);
  const base = await px(0.5, 0.5);
  await win.getByLabel('Brightness').fill('180');
  await sleep(200);
  const bright = await px(0.5, 0.5);
  assert.ok(bright[1] > base[1] + 15, `brighter ${base} -> ${bright}`);
  await win.getByLabel('Saturation').fill('0');
  await sleep(200);
  const grey = await px(0.5, 0.5);
  assert.ok(Math.abs(grey[0] - grey[1]) < 4, 'grey ' + grey);
  await win.getByLabel('Warmth').fill('80');
  await sleep(200);
  const warm = await px(0.5, 0.5);
  assert.ok(warm[0] > warm[2] + 50, 'warm ' + warm);
  await win.getByLabel('Contrast').fill('140');
  await win.getByLabel('Blur').fill('6');
  await sleep(200);
  assert.equal((await px(0.001, 0.001))[3], 255, 'blur keeps the edge opaque');
  assert.ok(leftAfter[3] === 255);
  await os.shot('gallery-adjust');
  await viewer.locator('.gallery-panel').getByRole('button', { name: 'Save a copy' }).click();
  await until(async () => (await stat('/Pictures/Fern gully (edited).png')).status === 200, 'copy saved');
  await until(async () => (await title.innerText()) === 'Fern gully (edited).png', 'shows the copy');

  // crop to a square and save
  await btn('Crop').click();
  await btn('Square').click();
  await sleep(200);
  const crop = await viewer.locator('.gallery-crop').boundingBox();
  assert.ok(Math.abs(crop.width - crop.height) < 2, 'square crop');
  await page.mouse.move(crop.x + crop.width, crop.y + crop.height);
  await page.mouse.down();
  await page.mouse.move(crop.x + crop.width / 2, crop.y + crop.height / 2, { steps: 6 });
  await page.mouse.up();
  const smaller = await viewer.locator('.gallery-crop').boundingBox();
  assert.ok(smaller.width < crop.width * 0.65, 'corner resize');
  await os.shot('gallery-crop');
  await btn('Apply crop').click();
  await until(async () => { const [w, h] = await size(); return w === h && w < 500; }, 'cropped preview');
  await btn('Save a copy').click();
  await until(async () => (await stat('/Pictures/Fern gully (edited 2).png')).status === 200, 'crop saved');
  await until(() => viewer.locator('img.gallery-picture').evaluate((i) => i.naturalWidth === i.naturalHeight && i.naturalWidth < 500), 'crop file is square');

  // favourite
  await btn('Add to favourites').click();
  await btn('Remove from favourites').waitFor();
  await btn('Back').click();
  await win.locator('.side-item', { hasText: 'Favourites' }).click();
  await until(async () => (await thumbs.count()) === 1, 'one favourite');
  await win.locator('.side-item', { hasText: 'All pictures' }).click();
  await until(async () => (await thumbs.count()) === 7, 'seven pictures');

  // trash with undo, restore from the trash view, delete forever
  await btn('Morning mist.png').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Move to Trash' }).click();
  await until(async () => (await thumbs.count()) === 6, 'trashed');
  await toast('Undo').click();
  await until(async () => (await thumbs.count()) === 7, 'undone');
  await btn('Morning mist.png').focus();
  await page.keyboard.press('Delete');
  await until(async () => (await thumbs.count()) === 6, 'delete key');
  await win.locator('.side-item', { hasText: 'Trash' }).click();
  await btn('Restore').click();
  await until(async () => (await stat('/Pictures/Morning mist.png')).status === 200, 'restored');
  await win.locator('.side-item', { hasText: 'All pictures' }).click();
  await btn('Fern gully (edited).png').click();
  await btn('Move to Trash').click();
  await viewer.waitFor();
  await btn('Back').click();
  await win.locator('.side-item', { hasText: 'Trash' }).click();
  await btn('Delete forever').click();
  await page.locator('.modal').getByRole('button', { name: 'Delete', exact: true }).click();
  await win.getByText('No pictures in the Trash').waitFor();
  await win.locator('.side-item', { hasText: 'All pictures' }).click();

  // upload by button and by dropping
  const png = await page.evaluate(() => { const c = document.createElement('canvas'); c.width = 60; c.height = 40; const g = c.getContext('2d'); g.fillStyle = '#c6486f'; g.fillRect(0, 0, 60, 40); return c.toDataURL().split(',')[1]; });
  await win.getByLabel('Upload files').setInputFiles({ name: 'berry.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
  await until(async () => (await stat('/Pictures/berry.png')).status === 200, 'uploaded');
  const data = await page.evaluateHandle((b64) => { const t = new DataTransfer(); t.items.add(new File([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], 'dropped.png', { type: 'image/png' })); return t; }, png);
  await win.locator('.app-main').dispatchEvent('dragover', { dataTransfer: data });
  await win.locator('.app-main').dispatchEvent('drop', { dataTransfer: data });
  await until(async () => (await stat('/Pictures/dropped.png')).status === 200, 'dropped');
  await until(async () => (await thumbs.count()) === 8, 'eight pictures');

  // slideshow
  await btn('Autumn canopy.png').click();
  await btn('Start slideshow').click();
  await win.getByLabel('Seconds per picture').selectOption('2');
  const bar = viewer.locator('.gallery-slidebar span');
  const s0 = await bar.innerText();
  await until(async () => (await bar.innerText()) !== s0, 'slideshow advances', 6000);
  await btn('Pause slideshow').click();
  const s1 = await bar.innerText();
  await sleep(2600);
  assert.equal(await bar.innerText(), s1, 'paused');
  await btn('End slideshow').click();
  await btn('Back').click();

  // reload reopens the picture; edit in Sketch
  await btn('Mushroom ring.png').click();
  await sleep(1200);
  await page.reload();
  await page.locator('.window[data-app="gallery"]').waitFor();
  await until(async () => (await title.innerText()) === 'Mushroom ring.png', 'reopened after reload');
  await btn('Edit in Sketch').click();
  const sketch = page.locator('.window[data-app="sketch"]');
  await sketch.waitFor();
  await until(() => sketch.getByLabel('Drawing').evaluate((c) => c.width === 1280 && c.getContext('2d').getImageData(640, 100, 1, 1).data[3] === 255), 'opened in Sketch');
  await sketch.getByRole('button', { name: 'Close', exact: true }).click();
  await sketch.waitFor({ state: 'detached' });

  // narrow, light
  await btn('Back').click();
  await os.api('PATCH', '/api/settings', { theme: 'light' });
  await page.reload();
  await page.locator('.window[data-app="gallery"]').waitFor();
  await until(async () => (await thumbs.count()) === 8, 'grid again');
  await page.locator('.window[data-app="gallery"]').evaluate((w) => { w.style.width = '530px'; w.style.height = '520px'; });
  await sleep(500);
  await os.shot('gallery-narrow');
});

// Search, sort, folders, context menu, rename, move, rotate-and-save, download.
await withOS(async (os) => {
  const { page } = os;
  await os.register('cy');
  await page.evaluate(async () => {
    const { fs } = await import('/core/data.js');
    const make = async (path, color, w, h) => {
      const c = document.createElement('canvas'); c.width = w; c.height = h;
      const g = c.getContext('2d'); g.fillStyle = color; g.fillRect(0, 0, w, h); g.fillStyle = '#000'; g.fillRect(0, 0, w / 4, h / 4);
      await fs.write(path, await new Promise((r) => c.toBlob(r)));
    };
    await make('/Pictures/beta.png', '#2a7f9e', 300, 200);
    await make('/Documents/alpha.png', '#c6486f', 120, 80);
  });
  const win = await os.open('gallery');
  const thumbs = win.locator('.gallery-thumb');
  const viewer = win.locator('.gallery-viewer');
  const btn = (name) => win.getByRole('button', { name, exact: true });
  await until(async () => (await thumbs.count()) === 2, 'two pictures');
  assert.deepEqual(await win.locator('.gallery-head').allInnerTexts().then((a) => a.map((s) => s.split(/\s/)[0])), ['Pictures', 'Documents']);
  await win.locator('.side-item', { hasText: 'Documents' }).click();
  await until(async () => (await thumbs.count()) === 1, 'folder only');
  await win.locator('.side-item', { hasText: 'All pictures' }).click();
  await os.type(win.getByLabel('Search pictures'), 'alp');
  await until(async () => (await thumbs.count()) === 1, 'search');
  await win.getByRole('button', { name: 'Clear search' }).click();
  await win.getByLabel('Sort').selectOption('name');
  await win.getByRole('tab', { name: 'L' }).click();
  await until(async () => (await thumbs.first().boundingBox()).width > 230, 'large thumbs');
  await win.getByRole('tab', { name: 'M' }).click();
  await btn('beta.png').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Add to favourites' }).click();
  await until(async () => (await win.locator('.gallery-badge').count()) === 1, 'starred');

  await btn('beta.png').click();
  const pic = viewer.locator('.gallery-picture');
  const w0 = await until(async () => (await pic.boundingBox())?.width, 'drawn');
  const sb = await viewer.locator('.gallery-stage').boundingBox();
  await page.mouse.move(sb.x + sb.width / 2, sb.y + sb.height / 2);
  await page.mouse.wheel(0, -400);
  await until(async () => (await pic.boundingBox()).width > w0 * 1.5, 'wheel zoom');
  await page.keyboard.press('0');

  await btn('Rotate right').click();
  await btn('Save a copy').click();
  await until(async () => (await os.api('GET', '/api/fs/stat?path=' + encodeURIComponent('/Pictures/beta (edited).png'))).status === 200, 'rotated copy');
  await until(() => viewer.locator('img.gallery-picture').evaluate((i) => i.naturalWidth === 200 && i.naturalHeight === 300), 'copy is turned');
  const corner = await viewer.locator('img.gallery-picture').evaluate((i) => { const c = document.createElement('canvas'); c.width = 200; c.height = 300; const g = c.getContext('2d'); g.drawImage(i, 0, 0); return [g.getImageData(190, 10, 1, 1).data[2], g.getImageData(10, 10, 1, 1).data[2]]; });
  assert.ok(corner[0] < 30 && corner[1] > 100, 'black corner moved to the top right ' + corner);

  await btn('Info').click();
  await btn('Rename').click();
  await page.locator('.modal input').fill('turned');
  await page.locator('.modal').getByRole('button', { name: 'Rename' }).click();
  await until(async () => (await viewer.locator('.gallery-vbar .title').innerText()) === 'turned.png', 'renamed');
  await btn('Move to folder').click();
  await page.locator('.modal').getByRole('button', { name: 'Up one folder' }).click();
  await page.locator('.modal').getByRole('button', { name: 'Documents' }).click();
  await page.locator('.modal').getByRole('button', { name: 'Choose' }).click();
  await until(async () => (await os.api('GET', '/api/fs/stat?path=/Documents/turned.png')).status === 200, 'moved');
  await viewer.waitFor();
  const dl = page.waitForEvent('download');
  await btn('Download').click();
  assert.equal((await dl).suggestedFilename(), 'turned.png');

  // leaving with unsaved changes asks first
  await btn('Rotate left').click();
  await btn('Back').click();
  await page.locator('.modal').getByRole('button', { name: 'Cancel' }).click();
  await viewer.waitFor();
  await btn('Back').click();
  await page.locator('.modal').getByRole('button', { name: 'Discard' }).click();
  await viewer.waitFor({ state: 'detached' });

  // Edit in Sketch while Sketch already holds unsaved work
  const sketch = await os.open('sketch');
  const canvas = sketch.getByLabel('Drawing');
  await until(() => canvas.evaluate((c) => c.width === 1200), 'sketch');
  await sleep(300);
  const b = await canvas.boundingBox();
  await page.mouse.move(b.x + 100, b.y + 100);
  await page.mouse.down();
  await page.mouse.move(b.x + 200, b.y + 150, { steps: 5 });
  await page.mouse.up();
  await page.evaluate(async () => (await import('/core/apps.js')).apps.open('gallery'));
  await btn('alpha.png').click();
  await btn('Edit in Sketch').click();
  await page.locator('.modal').getByRole('button', { name: 'Discard' }).click();
  await until(() => canvas.evaluate((c) => c.width === 120), 'alpha in sketch');
});
console.log('gallery: ok');
