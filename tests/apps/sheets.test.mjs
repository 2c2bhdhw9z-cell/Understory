import { withOS, expectText, until, assert, sleep } from '../harness.mjs';

const cell = (win, name) => win.locator(`[data-cell="${name}"]`);
const bar = (win) => win.getByRole('textbox', { name: 'Formula bar' }).or(win.getByRole('combobox', { name: 'Formula bar' }));
const at = async (win, name) => {
  const col = name.replace(/\d+/, '');
  const row = +name.replace(/\D+/, '');
  const h = await win.getByRole('columnheader', { name: 'Column ' + col, exact: true }).boundingBox();
  const r = await win.getByRole('rowheader', { name: 'Row ' + row, exact: true }).boundingBox();
  return { x: h.x + h.width / 2, y: r.y + r.height / 2 };
};
const click = async (os, win, name, opts) => { const p = await at(win, name); await os.page.mouse.click(p.x, p.y, opts); };
const type = (os, text) => os.page.keyboard.type(text, { delay: 25 });
const press = (os, key) => os.page.keyboard.press(key);
const drag = async (os, win, from, to) => {
  const a = await at(win, from); const b = await at(win, to);
  await os.page.mouse.move(a.x, a.y); await os.page.mouse.down(); await os.page.mouse.move(b.x, b.y, { steps: 6 }); await os.page.mouse.up();
};
const shows = (win, name, text) => until(async () => (await cell(win, name).count() ? (await cell(win, name).innerText()) : '') === text, `${name} to show ${text}`);

await withOS(async (os) => {
  await os.register('ada');
  const win = await os.open('sheets');
  await win.getByRole('button', { name: /Blank workbook/ }).click();
  await win.locator('.sheets-cells').waitFor();
  await sleep(200);
  await click(os, win, 'A1');
  await type(os, 'Fruit'); await press(os, 'Tab'); await type(os, 'Qty'); await press(os, 'Enter');
  await type(os, 'Apple'); await press(os, 'Tab'); await type(os, '5'); await press(os, 'Enter');
  await type(os, 'Pear'); await press(os, 'Tab'); await type(os, '7'); await press(os, 'Enter');
  await type(os, 'Total'); await press(os, 'Tab'); await type(os, '=sum(b2:b3'); await press(os, 'Enter');
  await shows(win, 'A1', 'Fruit'); await shows(win, 'B2', '5'); await shows(win, 'B4', '12');
  await click(os, win, 'B4');
  assert.equal(await bar(win).inputValue(), '=SUM(B2:B3)');
  // Escape cancels only that edit.
  await click(os, win, 'B2'); await type(os, '999'); await press(os, 'Escape');
  await shows(win, 'B2', '5');
  // F2 edits in place; double-click too.
  await press(os, 'F2'); await type(os, '0'); await press(os, 'Enter'); await shows(win, 'B2', '50'); await shows(win, 'B4', '57');
  const p = await at(win, 'B2'); await os.page.mouse.dblclick(p.x, p.y); await press(os, 'Backspace'); await press(os, 'Enter'); await shows(win, 'B2', '5');
  // Click-to-point while writing a formula.
  await click(os, win, 'C2'); await type(os, '=');
  await click(os, win, 'B2'); await type(os, '*2'); await press(os, 'Enter'); await shows(win, 'C2', '10');
  await click(os, win, 'C4'); await type(os, '=SUM('); await drag(os, win, 'B2', 'B3'); await press(os, 'Enter'); await shows(win, 'C4', '12');
  // Copy and paste adjusts relative references.
  await click(os, win, 'C2'); await press(os, 'Control+c'); await click(os, win, 'C3'); await press(os, 'Control+v'); await shows(win, 'C3', '14');
  // Fill handle.
  await click(os, win, 'D2'); await type(os, 'Item 1'); await press(os, 'Enter');
  await click(os, win, 'D2');
  const handle = await win.locator('.sheets-handle').boundingBox();
  const to = await at(win, 'D6');
  await os.page.mouse.move(handle.x + 4, handle.y + 4); await os.page.mouse.down(); await os.page.mouse.move(to.x, to.y, { steps: 6 }); await os.page.mouse.up();
  await shows(win, 'D6', 'Item 5');
  // Selection statistics.
  await drag(os, win, 'B2', 'B3');
  await expectText(win.getByLabel('Selection summary'), 'Sum 12');
  await os.shot('sheets-main');
  await sleep(1200);
  const file = await os.api('GET', '/api/fs/raw?path=' + encodeURIComponent('/Documents/Untitled.sheet'));
  assert.equal(file.data.sheets[0].cells.B4.v, '=SUM(B2:B3)');
  console.log('PASS basics');
});
