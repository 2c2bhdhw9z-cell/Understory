import { withOS, assert, until, sleep } from '../harness.mjs';

await withOS(async (os) => {
  const { page } = os;
  await os.register('ada');
  const win = await os.open('sketch');
  const canvas = win.getByLabel('Drawing');
  await until(() => canvas.evaluate((c) => c.width === 1200), 'canvas');
  await sleep(300);
  const tool = (name) => win.getByRole('button', { name: new RegExp('^' + name + ' \\(') }).click();
  const at = async (x, y) => { const b = await canvas.boundingBox(); return [b.x + (x * b.width) / 1200, b.y + (y * b.height) / 800]; };
  const drag = async (...pts) => {
    await page.mouse.move(...(await at(...pts[0])));
    await page.mouse.down();
    for (const p of pts.slice(1)) await page.mouse.move(...(await at(...p)), { steps: 12 });
    await page.mouse.up();
    await sleep(60);
  };
  const click = async (x, y) => { await page.mouse.click(...(await at(x, y))); await sleep(80); };
  const px = (x, y) => canvas.evaluate((c, [x, y]) => Array.from(c.getContext('2d').getImageData(x, y, 1, 1).data), [x, y]);
  const near = async (x, y, [r, g, b], msg, tol = 40) => {
    await sleep(60);
    const p = await px(x, y);
    assert.ok(Math.abs(p[0] - r) <= tol && Math.abs(p[1] - g) <= tol && Math.abs(p[2] - b) <= tol && p[3] > 200, `${msg}: got ${p} want ${r},${g},${b}`);
  };
  const colour = async (hex) => { await win.getByLabel('Hex colour').fill(hex); await win.getByLabel('Hex colour').press('Enter'); };
  const WHITE = [255, 255, 255];
  const GREEN = [47, 107, 69];

  // brush, undo, redo, eraser
  await tool('Brush');
  await drag([100, 100], [300, 100]);
  await near(200, 100, GREEN, 'brush paints');
  await win.getByRole('button', { name: /^Undo/ }).click();
  await near(200, 100, WHITE, 'undo removes stroke');
  await win.getByRole('button', { name: /^Redo/ }).click();
  await near(200, 100, GREEN, 'redo restores stroke');
  await tool('Eraser');
  await drag([200, 60], [200, 140]);
  await near(200, 100, WHITE, 'eraser erases');
  await near(150, 100, GREEN, 'eraser leaves the rest');

  // pencil and marker leave marks
  await tool('Pencil');
  await colour('#111111');
  await drag([350, 100], [500, 100]);
  const grain = await canvas.evaluate((c) => { const d = c.getContext('2d').getImageData(360, 98, 130, 5).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] < 200) n++; return n; });
  assert.ok(grain > 80, 'pencil leaves grain ' + grain);
  await tool('Marker');
  await colour('#c6486f');
  await drag([550, 100], [700, 100]);
  const m = await px(620, 100);
  assert.ok(m[0] > 200 && m[1] < 200 && m[1] > 90, 'marker is translucent ' + m);

  // shapes and fill
  await tool('Rectangle');
  await colour('#111111');
  await drag([100, 200], [300, 350]);
  await near(100, 270, [17, 17, 17], 'rect outline');
  await near(200, 270, WHITE, 'rect hollow');
  await tool('Fill bucket');
  await colour('#2a7f9e');
  await click(200, 270);
  await near(200, 270, [42, 127, 158], 'fill inside');
  await near(104, 204, [42, 127, 158], 'fill reaches corners');
  await near(80, 270, WHITE, 'fill stays inside');
  await tool('Line');
  await colour('#e2643b');
  await drag([350, 200], [500, 350]);
  await near(425, 275, [226, 100, 59], 'line');
  await tool('Ellipse');
  await win.getByLabel('Filled shape').check();
  await drag([550, 200], [750, 350]);
  await near(650, 275, [226, 100, 59], 'filled ellipse');
  await near(556, 206, WHITE, 'ellipse corner empty');

  // eyedropper
  await tool('Eyedropper');
  await click(200, 270);
  assert.equal(await win.getByLabel('Hex colour').inputValue(), '#2a7f9e');

  // text: slow typing, then Enter
  await tool('Text');
  await colour('#111111');
  await click(820, 200);
  const box = win.getByLabel('Text to add');
  await box.pressSequentially('Fern', { delay: 60 });
  await sleep(1200);
  await box.pressSequentially(' HHH', { delay: 60 });
  assert.equal(await box.inputValue(), 'Fern HHH');
  await box.press('Enter');
  await sleep(150);
  const ink = await canvas.evaluate((c) => { const d = c.getContext('2d').getImageData(820, 200, 250, 60).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] < 100) n++; return n; });
  assert.ok(ink > 300, 'text drawn ' + ink);

  // select and move
  await tool('Select and move');
  await drag([540, 190], [760, 360]);
  await drag([650, 275], [650, 575]);
  await near(650, 575, [226, 100, 59], 'moved pixels');
  await near(650, 275, WHITE, 'old place cleared');
  await page.keyboard.press('Escape');
  await near(650, 575, [226, 100, 59], 'still there after dropping');

  // leaf and mandala symmetry
  await tool('Brush');
  await colour('#2f6b45');
  await win.getByLabel('Symmetry', { exact: true }).selectOption('leaf');
  await drag([200, 450], [300, 500]);
  await near(200, 450, GREEN, 'leaf original');
  await near(999, 450, GREEN, 'leaf mirror');
  await win.getByLabel('Symmetry', { exact: true }).selectOption('mandala');
  await win.getByLabel('Mandala petals').selectOption('4');
  await drag([600, 130], [600, 160]);
  await near(600, 145, GREEN, 'mandala top');
  await near(600, 655, GREEN, 'mandala bottom');
  await near(855, 400, GREEN, 'mandala right');
  await near(345, 400, GREEN, 'mandala left');
  await os.shot('sketch-main');
  await win.getByLabel('Symmetry', { exact: true }).selectOption('off');

  // layers: new layer, draw, hide, show, opacity, reorder, merge, delete
  await win.getByRole('button', { name: 'Add layer' }).click();
  await colour('#5b5fc7');
  await drag([900, 600], [1100, 600]);
  await near(1000, 600, [91, 95, 199], 'draws on new layer');
  await win.locator('[data-layer="Layer 2"]').getByRole('button', { name: 'Hide layer' }).click();
  await near(1000, 600, WHITE, 'hidden layer');
  await win.locator('[data-layer="Layer 2"]').getByRole('button', { name: 'Show layer' }).click();
  await win.getByLabel('Layer opacity').fill('50');
  await near(1000, 600, [173, 175, 227], 'half opacity', 20);
  await win.getByRole('button', { name: 'Merge down' }).click();
  assert.equal(await win.locator('.sketch-layer').count(), 2);
  await near(1000, 600, [173, 175, 227], 'merged keeps look', 20);
  await win.getByRole('button', { name: 'Add layer' }).click();
  await win.getByRole('button', { name: 'Delete layer' }).click();
  assert.equal(await win.locator('.sketch-layer').count(), 2);

  // zoom and pan
  const before = (await canvas.boundingBox()).width;
  await win.getByRole('button', { name: 'Zoom in' }).click();
  await until(async () => (await canvas.boundingBox()).width > before * 1.2, 'zoomed');
  await tool('Pan');
  const x0 = (await canvas.boundingBox()).x;
  await drag([600, 400], [650, 400]);
  assert.ok(Math.abs((await canvas.boundingBox()).x - x0) > 30, 'panned');
  await win.getByRole('button', { name: 'Fit to window' }).click();

  // draft survives reload, then closing the window
  await until(async () => (await win.locator('.statusbar').innerText()).includes('Draft saved'), 'saved');
  await page.reload();
  await page.locator('.window[data-app="sketch"]').waitFor();
  await until(() => canvas.evaluate((c) => c.width === 1200), 'canvas again');
  await sleep(500);
  await near(200, 270, [42, 127, 158], 'draft after reload');
  await tool('Brush');
  await colour('#8e2f4f');
  await drag([900, 700], [1100, 700]);
  await win.getByRole('button', { name: 'Close', exact: true }).click();
  await win.waitFor({ state: 'detached' });
  await os.open('sketch');
  await until(() => canvas.evaluate((c) => c.width === 1200), 'canvas reopened');
  await sleep(500);
  await near(1000, 700, [142, 47, 79], 'draft after closing right away');

  // save to /Pictures, new, open
  await win.getByRole('button', { name: 'Save', exact: true }).click();
  await page.getByLabel('File name').fill('forest.png');
  await page.locator('.modal').getByRole('button', { name: 'Save' }).click();
  await until(async () => (await os.api('GET', '/api/fs/stat?path=/Pictures/forest.png')).status === 200, 'file saved');
  await win.getByRole('button', { name: 'New', exact: true }).click();
  await page.locator('.modal').getByRole('button', { name: '800 × 600' }).click();
  await page.locator('.modal').getByRole('button', { name: 'Create' }).click();
  await until(() => canvas.evaluate((c) => c.width === 800), 'new canvas');
  await win.getByRole('button', { name: 'Open', exact: true }).click();
  await page.locator('.modal').getByRole('button', { name: 'forest.png' }).dblclick();
  await until(() => canvas.evaluate((c) => c.width === 1200), 'opened');
  await sleep(200);
  await near(200, 270, [42, 127, 158], 'opened picture');
  const dl = page.waitForEvent('download');
  await win.getByRole('button', { name: 'Download PNG' }).click();
  assert.equal((await dl).suggestedFilename(), 'forest.png');

  // narrow window and light theme
  await os.api('PATCH', '/api/settings', { theme: 'light' });
  await page.setViewportSize({ width: 560, height: 700 });
  await page.reload();
  await page.locator('.window[data-app="sketch"]').waitFor();
  await sleep(900);
  await win.getByRole('button', { name: 'Colours and layers' }).click();
  await os.shot('sketch-narrow');
});

// Keyboard use, clipboard, placed pictures and layer handling, on a second fresh account.
await withOS(async (os) => {
  const { page } = os;
  await os.register('bo');
  const win = await os.open('sketch');
  const canvas = win.getByLabel('Drawing');
  await until(() => canvas.evaluate((c) => c.width === 1200), 'canvas');
  await sleep(300);
  const at = async (x, y) => { const b = await canvas.boundingBox(); const w = await canvas.evaluate((c) => [c.width, c.height]); return [b.x + (x * b.width) / w[0], b.y + (y * b.height) / w[1]]; };
  const drag = async (a, b) => {
    await page.mouse.move(...(await at(...a)));
    await page.mouse.down();
    await page.mouse.move(...(await at(...b)), { steps: 10 });
    await page.mouse.up();
    await sleep(60);
  };
  const click = async (x, y) => { await page.mouse.click(...(await at(x, y))); await sleep(80); };
  const dark = (x, y, w, h) => canvas.evaluate((c, r) => { const d = c.getContext('2d').getImageData(...r).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] < 120 && d[i + 3] > 200) n++; return n; }, [x, y, w, h]);
  const layers = win.locator('.sketch-layer');

  // text typed with the keyboard only, after clicking the picture
  await page.mouse.click(...(await at(600, 700)));
  await page.keyboard.press('t');
  await click(100, 100);
  await page.keyboard.type('Moss and fern', { delay: 60 });
  await page.keyboard.press('Enter');
  await sleep(150);
  assert.ok((await dark(100, 100, 320, 60)) > 300, 'text placed');
  await page.keyboard.press('Control+z');
  await sleep(100);
  assert.equal(await dark(100, 100, 320, 60), 0, 'ctrl+z');
  await page.keyboard.press('Control+Shift+Z');
  await sleep(100);
  assert.ok((await dark(100, 100, 320, 60)) > 300, 'ctrl+shift+z');

  // Shift keeps a rectangle square; [ and ] change the size
  await win.getByLabel('Hex colour').fill('#111111');
  await win.getByLabel('Hex colour').press('Enter');
  await win.getByRole('button', { name: /^Rectangle/ }).click();
  await page.keyboard.down('Shift');
  await drag([500, 300], [700, 350]);
  await page.keyboard.up('Shift');
  assert.ok((await dark(520, 498, 160, 6)) > 200, 'square bottom edge at 500');
  await page.keyboard.press('b');
  const before = +(await win.getByLabel('Size', { exact: true }).inputValue());
  await page.keyboard.press(']');
  assert.ok(+(await win.getByLabel('Size', { exact: true }).inputValue()) > before, 'bigger');
  await page.keyboard.press('[');

  // select, delete, select all, copy, paste as a new layer
  await page.keyboard.press('s');
  await drag([480, 280], [720, 520]);
  await page.keyboard.press('Delete');
  await sleep(100);
  assert.equal(await dark(490, 290, 220, 220), 0, 'delete clears the selection');
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Control+c');
  await page.keyboard.press('Control+v');
  await until(async () => (await layers.count()) === 3, 'pasted layer');
  await page.keyboard.press('Escape');
  assert.ok((await win.locator('.sketch-layer.active').innerText()).includes('Pasted'));

  // rename, duplicate, reorder, clear
  await win.locator('[data-layer="Layer 1"] .sketch-layername').dblclick();
  await page.locator('.modal input').fill('Ink');
  await page.locator('.modal').getByRole('button', { name: 'Rename' }).click();
  await win.locator('[data-layer="Ink"]').waitFor();
  await win.getByRole('button', { name: 'Duplicate layer' }).click();
  await win.locator('[data-layer="Ink copy"]').waitFor();
  await win.getByRole('button', { name: 'Move layer up' }).click();
  assert.equal(await layers.first().getAttribute('data-layer'), 'Ink copy');
  await win.getByRole('button', { name: 'Move layer down' }).click();
  await win.getByRole('button', { name: 'Delete layer' }).click();
  await win.locator('[data-layer="Ink"] .sketch-layername').click();
  await win.getByRole('button', { name: 'Clear layer' }).click();
  await win.locator('[data-layer="Pasted"]').getByRole('button', { name: 'Hide layer' }).click();
  await sleep(100);
  assert.equal(await dark(100, 100, 320, 60), 0, 'cleared');

  // Ctrl+scroll zooms
  const w0 = (await canvas.boundingBox()).width;
  await page.mouse.move(...(await at(600, 400)));
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, -300);
  await page.keyboard.up('Control');
  await until(async () => (await canvas.boundingBox()).width > w0 * 1.3, 'ctrl wheel');
  await win.getByRole('button', { name: 'Fit to window' }).click();

  // canvas size, save twice with Ctrl+S, open a JPEG, add a picture
  await win.getByRole('button', { name: 'Canvas size' }).click();
  await page.locator('.modal').getByLabel('Width').fill('1000');
  await page.locator('.modal').getByRole('button', { name: 'Resize' }).click();
  await until(() => canvas.evaluate((c) => c.width === 1000), 'resized');
  await page.keyboard.press('Control+s');
  await page.getByLabel('File name').fill('twice');
  await page.locator('.modal').getByRole('button', { name: 'Save' }).click();
  await until(async () => (await os.api('GET', '/api/fs/stat?path=/Pictures/twice.png')).status === 200, 'saved');
  const size1 = (await os.api('GET', '/api/fs/stat?path=/Pictures/twice.png')).data.size;
  await win.getByLabel('Drawing').click({ position: { x: 20, y: 20 } });
  await page.keyboard.press('b');
  await drag([200, 600], [800, 650]);
  await page.keyboard.press('Control+s');
  await until(async () => (await os.api('GET', '/api/fs/stat?path=/Pictures/twice.png')).data.size !== size1, 'saved again without asking');
  assert.equal(await page.locator('.modal').count(), 0);
  await page.evaluate(async () => {
    const c = document.createElement('canvas'); c.width = 300; c.height = 200;
    const g = c.getContext('2d'); g.fillStyle = '#c6486f'; g.fillRect(0, 0, 300, 200);
    const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg'));
    await (await import('/core/data.js')).fs.write('/Pictures/pink.jpg', blob);
  });
  await win.getByRole('button', { name: 'Add picture' }).click();
  await page.locator('.modal').getByRole('button', { name: 'pink.jpg' }).dblclick();
  await win.locator('[data-layer="pink"]').waitFor();
  await page.keyboard.press('Escape');
  await win.getByRole('button', { name: 'Open', exact: true }).click();
  await page.locator('.modal').getByRole('button', { name: 'Discard' }).click();
  await page.locator('.modal').getByRole('button', { name: 'pink.jpg' }).dblclick();
  await until(() => canvas.evaluate((c) => c.width === 300 && c.height === 200), 'jpeg opened');
  await os.shot('sketch-jpeg');
});
console.log('sketch: ok');
