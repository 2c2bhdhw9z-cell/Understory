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
