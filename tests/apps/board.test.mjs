import { withOS, assert, until, sleep } from '../harness.mjs';

await withOS(async (os) => {
  await os.register('ada');
  const win = await os.open('board');
  await win.locator('[aria-label="Maximize"], [title^="Maximi"]').first().click().catch(() => {});
  const stage = win.locator('.board-stage');
  await stage.waitFor();
  await sleep(500);
  const box = await stage.boundingBox();
  const at = (x, y) => [box.x + x, box.y + y];
  const drag = async (a, b) => { await os.page.mouse.move(...at(...a)); await os.page.mouse.down(); await os.page.mouse.move(...at(...b), { steps: 8 }); await os.page.mouse.up(); };
  const board = async () => (await os.api('GET', '/api/db/boards')).data[0];
  const els = async () => (await board()).elements;
  const count = (n, what) => until(async () => (await els()).length === n, what || `${n} elements`);
  const tool = (name) => win.getByRole('toolbar', { name: 'Board tools' }).getByRole('button', { name, exact: true }).click();

  await tool('Rectangle');
  await drag([80, 170], [220, 260]);
  await count(1);
  await tool('Ellipse');
  await drag([420, 170], [560, 270]);
  await tool('Arrow connector');
  await drag([150, 215], [490, 220]);
  await count(3);
  let list = await els();
  const [rect, ell, arrow] = list;
  assert.equal(arrow.a.id, rect.id, 'arrow starts on the rectangle');
  assert.equal(arrow.b.id, ell.id, 'arrow ends on the ellipse');

  // moving a shape keeps the connector attached
  await drag([80, 200], [80, 330]);
  await until(async () => (await els())[0].y > rect.y + 80, 'rectangle moved');
  assert.equal((await els())[2].a.id, rect.id);

  await tool('Pen');
  await os.page.mouse.move(...at(100, 440)); await os.page.mouse.down();
  for (let i = 0; i < 30; i++) await os.page.mouse.move(...at(100 + i * 8, 440 + Math.sin(i / 3) * 25));
  await os.page.mouse.up();
  await count(4);
  await tool('Highlighter');
  await drag([100, 500], [340, 500]);
  await count(5);
  await tool('Eraser');
  await drag([220, 480], [220, 520]);
  await count(4, 'highlighter erased');
  await win.getByRole('button', { name: 'Undo (Ctrl+Z)' }).click();
  await count(5, 'undo');
  await win.getByRole('button', { name: 'Redo (Ctrl+Shift+Z)' }).click();
  await count(4, 'redo');

  // sticky: type, press Escape, text stays
  await tool('Sticky note');
  await os.page.mouse.click(...at(700, 220));
  await os.page.keyboard.type('Plant the ferns by the north wall', { delay: 25 });
  await os.page.keyboard.press('Escape');
  await until(async () => (await els()).some((e) => e.type === 'note' && e.text === 'Plant the ferns by the north wall'), 'note text kept');
  await tool('Text');
  await os.page.mouse.click(...at(640, 420));
  await os.page.keyboard.type('Garden plan', { delay: 25 });
  await os.page.keyboard.press('Escape');
  await until(async () => (await els()).some((e) => e.type === 'text' && e.text === 'Garden plan'), 'text kept');
  await count(6);

  // double-click a shape to label it
  await os.page.mouse.dblclick(...at(490, 220));
  await os.page.keyboard.type('Pond', { delay: 25 });
  await os.page.keyboard.press('Escape');
  await until(async () => (await els()).find((e) => e.type === 'ellipse').text === 'Pond', 'label');

  // marquee, duplicate, delete
  await tool('Select');
  await drag([40, 120], [600, 420]);
  await os.page.keyboard.press('Control+d');
  await until(async () => (await els()).length > 6, 'duplicated');
  await os.page.keyboard.press('Delete');
  await count(6, 'duplicates deleted');

  // copy and paste
  await os.page.mouse.click(...at(700, 240));
  await os.page.keyboard.press('Control+c');
  await os.page.mouse.move(...at(880, 500));
  await os.page.keyboard.press('Control+v');
  await count(7, 'pasted');

  // zoom and pan
  await os.page.mouse.move(...at(400, 300));
  await os.page.keyboard.down('Control'); await os.page.mouse.wheel(0, -200); await os.page.keyboard.up('Control');
  await until(async () => (await win.getByLabel('Zoom level').innerText()) !== '100%', 'zoomed');
  await win.getByLabel('Zoom level').click();
  await win.getByRole('button', { name: 'Zoom to fit everything (Shift+1)' }).click();
  await sleep(300);
  await os.shot('board-dark');

  await win.getByRole('button', { name: 'Export' }).click();
  await os.page.getByRole('menuitem', { name: 'PNG to Pictures' }).click();
  await until(async () => (await os.api('GET', '/api/fs/list?path=/Pictures')).data.some?.((f) => f.name.endsWith('.png') && f.size > 4000), 'png', 12000);
  await win.getByRole('button', { name: 'Export' }).click();
  await os.page.getByRole('menuitem', { name: 'SVG to Pictures' }).click();
  await until(async () => (await os.api('GET', '/api/fs/list?path=/Pictures')).data.some?.((f) => f.name.endsWith('.svg')), 'svg', 12000);

  // survives a reload
  await os.page.reload();
  await os.page.locator('.window[data-app="board"] .board-svg [data-type="note"]').first().waitFor();
  assert.equal((await els()).length, 7);

  await os.api('PATCH', '/api/settings', { theme: 'light' });
  await os.page.reload();
  await os.page.locator('.window[data-app="board"] .board-svg [data-type="note"]').first().waitFor();
  await sleep(700);
  await os.shot('board-light');
});
console.log('board ok');

// templates, pictures, several boards, search, narrow window, reload while typing
await withOS(async (os) => {
  await os.register('bea');
  await os.page.evaluate(async () => {
    const c = Object.assign(document.createElement('canvas'), { width: 320, height: 200 });
    const g = c.getContext('2d');
    const grad = g.createLinearGradient(0, 0, 320, 200); grad.addColorStop(0, '#2f8f5f'); grad.addColorStop(1, '#e8b04b');
    g.fillStyle = grad; g.fillRect(0, 0, 320, 200);
    g.fillStyle = '#fff'; g.beginPath(); g.arc(230, 60, 34, 0, 7); g.fill();
    const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
    await fetch('/api/fs/write?path=/Pictures/leaf.png', { method: 'PUT', headers: { 'X-Understory': '1' }, body: blob });
  });
  const win = await os.open('board');
  await win.getByRole('button', { name: 'Maximize' }).click().catch(() => {});
  const stage = win.locator('.board-stage');
  await stage.waitFor();
  const boards = async () => (await os.api('GET', '/api/db/boards')).data;
  const named = async (name) => (await boards()).find((b) => b.name === name);
  await until(async () => (await boards()).length === 1, 'first board');

  for (const name of ['Kanban', 'Mind map', 'Retrospective', 'Flowchart']) {
    await win.getByRole('button', { name: 'New', exact: true }).click();
    await os.page.getByRole('menuitem', { name: `${name} template` }).click();
    await until(async () => (await named(name))?.elements.length > 4, name);
    await sleep(500);
    await os.shot(`board-t-${name.split(' ')[0].toLowerCase()}`);
  }

  // moving a flowchart shape drags its arrows along
  const flow = await named('Flowchart');
  const ask = flow.elements.find((e) => e.text === 'Worked?');
  const node = win.locator(`[data-id="${ask.id}"]`);
  let bb = await node.boundingBox();
  await os.page.mouse.move(bb.x + bb.width / 2, bb.y + 8); await os.page.mouse.down();
  await os.page.mouse.move(bb.x + bb.width / 2 - 200, bb.y + 8, { steps: 8 }); await os.page.mouse.up();
  await until(async () => (await named('Flowchart')).elements.find((e) => e.id === ask.id).x < ask.x - 100, 'moved');

  // picture from Files
  await win.getByRole('button', { name: 'New', exact: true }).click();
  await os.page.getByRole('menuitem', { name: 'Blank board' }).click();
  await until(async () => await named('Board'), 'blank');
  await win.getByRole('button', { name: 'Picture from Files' }).click();
  await os.page.getByRole('dialog').getByRole('button', { name: /leaf\.png/ }).click();
  await os.page.getByRole('dialog').getByRole('button', { name: 'Open', exact: true }).click();
  await until(async () => (await named('Board')).elements.some((e) => e.type === 'image' && e.path === '/Pictures/leaf.png'), 'image placed');

  // picture dropped from the computer
  await stage.evaluate(async (el) => {
    const blob = await (await fetch('/api/fs/raw?path=/Pictures/leaf.png')).blob();
    const data = new DataTransfer();
    data.items.add(new File([blob], 'from desk.png', { type: 'image/png' }));
    const r = el.getBoundingClientRect();
    el.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: data, clientX: r.left + 250, clientY: r.top + 430 }));
  });
  await until(async () => (await named('Board')).elements.filter((e) => e.type === 'image').length === 2, 'dropped picture');

  // resize a picture from its corner, keeping its shape
  bb = await stage.boundingBox();
  const before = (await named('Board')).elements[1];
  const handle = await win.locator('.board-h-se').boundingBox();
  await os.page.mouse.move(handle.x + 5, handle.y + 5); await os.page.mouse.down();
  await os.page.mouse.move(handle.x + 105, handle.y + 40, { steps: 6 }); await os.page.mouse.up();
  await until(async () => (await named('Board')).elements[1].w > before.w + 40, 'resized');
  const after = (await named('Board')).elements[1];
  assert.ok(Math.abs(after.w / after.h - before.w / before.h) < 0.02, 'picture kept its proportions');

  // a picture dragged over from the Files window (same data Files puts on the drag)
  await stage.evaluate((el) => {
    const data = new DataTransfer();
    data.setData('application/x-understory-files', JSON.stringify([{ id: 'x', name: 'leaf.png', type: 'file', path: '/Pictures/leaf.png' }]));
    const r = el.getBoundingClientRect();
    el.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: data, clientX: r.left + 600, clientY: r.top + 450 }));
  });
  await until(async () => (await named('Board')).elements.filter((e) => e.type === 'image').length === 3, 'dropped from Files');
  await win.getByRole('button', { name: 'Undo (Ctrl+Z)' }).click();
  await until(async () => (await named('Board')).elements.length === 2, 'drop undone');

  // the picture follows a rename in Files
  await os.api('POST', '/api/fs/move', { from: '/Pictures/leaf.png', to: '/Pictures/leaf renamed.png' });
  await until(async () => (await named('Board')).elements[0].path === '/Pictures/leaf renamed.png', 'follows rename');

  // text colours, then export with pictures
  await win.getByRole('button', { name: 'Text', exact: true }).click();
  await os.page.mouse.click(bb.x + 120, bb.y + 170);
  await os.page.keyboard.type('Mood board: ferns & <moss>', { delay: 30 });
  await os.page.keyboard.press('Escape');
  await win.getByRole('button', { name: 'Colour Berry' }).click();
  await until(async () => (await named('Board')).elements.some((e) => e.color === 'berry' && e.text.includes('<moss>')), 'coloured text');
  await win.getByRole('button', { name: 'Export' }).click();
  await os.page.getByRole('menuitem', { name: 'PNG to Pictures' }).click();
  await until(async () => (await os.api('GET', '/api/fs/stat?path=/Pictures/Board.png')).status === 200, 'png', 12000);
  const shown = await os.page.context().newPage();
  await shown.goto(os.base + '/api/fs/raw?path=/Pictures/Board.png');
  await shown.screenshot({ path: 'tests/shots/board-export.png' });
  await shown.close();

  // rename, duplicate, delete and undo
  await win.locator('.board-item-name', { hasText: /^Board$/ }).dblclick();
  await os.page.getByLabel('Board name').fill('Mood');
  await os.page.getByRole('button', { name: 'OK' }).click();
  await until(async () => await named('Mood'), 'renamed');
  await win.getByRole('button', { name: 'Board actions for Mood' }).click();
  await os.page.getByRole('menuitem', { name: 'Duplicate' }).click();
  await until(async () => (await named('Mood copy'))?.elements.length === 3, 'duplicated board');
  await win.getByRole('button', { name: 'Board actions for Mood copy' }).click();
  await os.page.getByRole('menuitem', { name: 'Delete board' }).click();
  await until(async () => !(await named('Mood copy')), 'deleted');
  await os.page.getByRole('button', { name: 'Undo', exact: true }).click();
  await until(async () => (await named('Mood copy'))?.elements.length === 3, 'delete undone');
  assert.equal((await named('Kanban')).elements.length, 9, 'other boards untouched');

  // Ctrl+K search opens the board that holds the words
  await win.locator('.board-item-name', { hasText: 'Kanban' }).click();
  await win.locator('.board-name', { hasText: 'Kanban' }).waitFor();
  await os.page.evaluate(async () => { const { apps } = await import('/core/apps.js'); const r = await (await fetch('/api/search?q=ferns', { headers: { 'X-Understory': '1' } })).json(); const hit = r.find((x) => x.collection === 'boards' && x.title === 'Mood'); await apps.open('board', { id: hit.id, collection: 'boards' }); });
  await win.locator('.board-name', { hasText: 'Mood' }).waitFor();

  // typing survives an immediate reload, and slow typing is never overwritten
  await win.getByRole('button', { name: 'Sticky note', exact: true }).click();
  await os.page.mouse.click(bb.x + 650, bb.y + 450);
  await os.page.keyboard.type('first half', { delay: 60 });
  await sleep(2500);
  await os.page.keyboard.type(' and second half', { delay: 60 });
  await os.page.reload();
  await until(async () => (await named('Mood')).elements.some((e) => e.text === 'first half and second half'), 'typed text kept');
  await os.page.locator('.window[data-app="board"] .board-name', { hasText: 'Mood' }).waitFor();

  // narrow window
  const w = os.page.locator('.window[data-app="board"]');
  await w.getByRole('button', { name: /Restore|Maximize/ }).first().click();
  await w.evaluate((el) => { Object.assign(el.style, { width: '520px', height: '600px', left: '60px', top: '60px' }); });
  await sleep(500);
  await w.getByRole('button', { name: 'Zoom to fit everything (Shift+1)' }).click();
  await sleep(400);
  await os.shot('board-narrow');
  await w.getByRole('button', { name: 'Show or hide the board list' }).click();
  await w.locator('.board-side').waitFor();
  await os.shot('board-narrow-list');
  await w.getByRole('button', { name: 'Close board list' }).click();
  await w.locator('.board-side').waitFor({ state: 'detached' });
});
console.log('board extras ok');

// item cards, task from a sticky note, cut and paste, pasted pictures, snapping
await withOS(async (os) => {
  await os.register('cal');
  await os.api('POST', '/api/db/notes', { title: 'Seed catalogue', body: 'Order in February.' });
  const win = await os.open('board');
  await win.getByRole('button', { name: 'Maximize' }).click().catch(() => {});
  const stage = win.locator('.board-stage');
  await win.locator('.board-hint').waitFor();
  const bb = await stage.boundingBox();
  const at = (x, y) => [bb.x + x, bb.y + y];
  const board = async () => (await os.api('GET', '/api/db/boards')).data[0];
  const els = async () => (await board()).elements;

  await win.getByRole('button', { name: 'Card for a note, task, event or file' }).click();
  await os.type(os.page.getByLabel('Search for an item'), 'seed');
  await os.page.getByRole('dialog').getByRole('button', { name: /Seed catalogue/ }).click();
  await until(async () => (await els()).some((e) => e.type === 'card' && e.title === 'Seed catalogue'), 'card');
  await until(async () => (await os.api('GET', '/api/links')).data.links.length === 1, 'card linked');

  await win.getByRole('button', { name: 'Sticky note', exact: true }).click();
  await os.page.mouse.click(...at(300, 300));
  await os.page.keyboard.type('Sharpen the secateurs', { delay: 30 });
  await os.page.keyboard.press('Escape');
  await os.page.mouse.click(...at(300, 320), { button: 'right' });
  await os.page.getByRole('menuitem', { name: 'Make this a task' }).click();
  await until(async () => (await os.api('GET', '/api/db/tasks')).data[0]?.title === 'Sharpen the secateurs', 'task made');
  await until(async () => (await os.api('GET', '/api/links')).data.links.length === 2, 'task linked');

  await os.page.mouse.click(...at(300, 320));
  await os.page.keyboard.press('Control+x');
  await until(async () => !(await els()).some((e) => e.type === 'note'), 'cut');
  await os.page.mouse.move(...at(800, 500));
  await os.page.keyboard.press('Control+v');
  await until(async () => (await els()).filter((e) => e.type === 'note').length === 1, 'pasted back');

  await stage.evaluate(async (el) => {
    const c = Object.assign(document.createElement('canvas'), { width: 80, height: 60 });
    c.getContext('2d').fillRect(0, 0, 80, 60);
    const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
    const data = new DataTransfer();
    data.items.add(new File([blob], 'image.png', { type: 'image/png' }));
    el.focus();
    el.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: data }));
  });
  await until(async () => (await els()).some((e) => e.type === 'image' && e.path.startsWith('/Pictures/Board/')), 'pasted picture');

  // a shape dragged close to another lines up with it
  await win.getByRole('button', { name: 'Rectangle', exact: true }).click();
  await os.page.mouse.move(...at(150, 450)); await os.page.mouse.down(); await os.page.mouse.move(...at(270, 530), { steps: 5 }); await os.page.mouse.up();
  await win.getByRole('button', { name: 'Ellipse', exact: true }).click();
  await os.page.mouse.move(...at(450, 560)); await os.page.mouse.down(); await os.page.mouse.move(...at(550, 640), { steps: 5 }); await os.page.mouse.up();
  await os.page.mouse.move(...at(500, 600)); await os.page.mouse.down(); await os.page.mouse.move(...at(503, 493), { steps: 8 }); await os.page.mouse.up();
  await until(async () => { const l = await els(); const r = l.find((e) => e.type === 'rect'); const o = l.find((e) => e.type === 'ellipse'); return Math.abs((r.y + r.h / 2) - (o.y + o.h / 2)) < 0.01; }, 'snapped to the same centre line');
  await sleep(300);
  await os.shot('board-cards');

  await win.getByRole('button', { name: 'See in Mycelium' }).click();
  const web = os.page.locator('.window[data-app="mycelium"]');
  await web.getByRole('heading', { name: 'My first board' }).waitFor();
  await web.getByRole('button', { name: /Close/ }).first().click();
  await web.waitFor({ state: 'detached' });

  // a card opens its item
  const card = win.locator('[data-type="card"]');
  await card.dblclick();
  await os.page.locator('.window[data-app="notes"]').waitFor();
});
console.log('board cards ok');

// choosing a colour before or while typing keeps the text box; the text tool edits existing writing
await withOS(async (os) => {
  await os.register('eve');
  const win = await os.open('board');
  await win.locator('.board-hint').waitFor();
  const bb = await win.locator('.board-stage').boundingBox();
  const els = async () => (await os.api('GET', '/api/db/boards')).data[0].elements;
  await win.getByRole('button', { name: 'Text', exact: true }).click();
  await os.page.mouse.click(bb.x + 200, bb.y + 250);
  await win.getByRole('button', { name: 'Colour Lake' }).click();
  await win.getByRole('button', { name: 'Size L' }).click();
  await os.page.keyboard.type('Blue heading', { delay: 40 });
  await os.page.keyboard.press('Escape');
  await until(async () => (await els()).some((e) => e.text === 'Blue heading' && e.color === 'lake' && e.size === 40), 'colour kept the box');
  await win.getByRole('button', { name: 'Text', exact: true }).click();
  await os.page.mouse.click(bb.x + 230, bb.y + 250);
  await os.page.keyboard.type(' again', { delay: 40 });
  await os.page.keyboard.press('Escape');
  await until(async () => { const l = await els(); return l.length === 1 && l[0].text === 'Blue heading again'; }, 'edited, not duplicated');
  await os.page.keyboard.press('Control+z');
  await until(async () => (await els())[0].text === 'Blue heading', 'undo restores the words');
});
console.log('board typing ok');

// re-attach a connector by its end, detach on delete, resize a group, highlighter is yellow by default
await withOS(async (os) => {
  await os.register('gil');
  const win = await os.open('board');
  await win.getByRole('button', { name: 'Maximize' }).click().catch(() => {});
  await win.locator('.board-hint').waitFor();
  const bb = await win.locator('.board-stage').boundingBox();
  const els = async () => (await os.api('GET', '/api/db/boards')).data[0].elements;
  const drag = async (a, b) => { await os.page.mouse.move(bb.x + a[0], bb.y + a[1]); await os.page.mouse.down(); await os.page.mouse.move(bb.x + b[0], bb.y + b[1], { steps: 8 }); await os.page.mouse.up(); };
  const tool = (name) => win.getByRole('button', { name, exact: true }).click();
  for (const [x, y] of [[100, 200], [500, 200], [500, 440]]) { await tool('Rectangle'); await drag([x, y], [x + 140, y + 90]); }
  await tool('Arrow connector');
  await drag([170, 245], [570, 245]);
  await until(async () => (await els()).length === 4, 'four');
  const [, b, c] = await els();
  const end = await win.locator('[data-handle="b"]').boundingBox();
  await drag([end.x + 6 - bb.x, end.y + 6 - bb.y], [570, 480]);
  await until(async () => (await els())[3].b.id === c.id, 're-attached to the third box');
  assert.notEqual(b.id, c.id);
  await os.page.mouse.click(bb.x + 570, bb.y + 530);
  await os.page.keyboard.press('Delete');
  await until(async () => { const l = await els(); return l.length === 3 && l[2].type === 'arrow' && !l[2].b.id && l[2].a.id === l[0].id; }, 'arrow kept, end freed');
  await tool('Select');
  await os.page.keyboard.press('Control+a');
  const before = await els();
  const h = await win.locator('.board-h-se').boundingBox();
  await drag([h.x + 5 - bb.x, h.y + 5 - bb.y], [h.x + 165 - bb.x, h.y + 100 - bb.y]);
  await until(async () => (await els())[0].w > before[0].w + 20, 'group resized');
  await tool('Highlighter');
  await drag([120, 560], [360, 560]);
  await until(async () => (await els()).at(-1).color === 'amber', 'yellow highlighter');
});
console.log('board connectors ok');

// closing the window in the middle of typing keeps the words
await withOS(async (os) => {
  await os.register('ivy');
  const win = await os.open('board');
  await win.locator('.board-hint').waitFor();
  const bb = await win.locator('.board-stage').boundingBox();
  await win.getByRole('button', { name: 'Sticky note', exact: true }).click();
  await os.page.mouse.click(bb.x + 300, bb.y + 250);
  await os.page.keyboard.type('closing early', { delay: 30 });
  await win.getByRole('button', { name: /^Close/ }).last().click();
  await win.waitFor({ state: 'detached' });
  await until(async () => (await os.api('GET', '/api/db/boards')).data[0].elements[0]?.text === 'closing early', 'kept on close');
  const again = await os.open('board');
  await again.locator('[data-type="note"]').waitFor();
});
console.log('board close ok');
