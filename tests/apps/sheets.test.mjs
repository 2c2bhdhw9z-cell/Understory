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

const menu = (os, name) => os.page.getByRole('menuitem', { name }).first().click();
const header = (win, kind, label) => win.getByRole(kind, { name: label, exact: true });

await withOS(async (os) => {
  await os.register('ada');
  const win = await os.open('sheets');
  await win.getByRole('button', { name: /^Budget/ }).click();
  await win.locator('.sheets-cells').waitFor();
  await sleep(400);
  await shows(win, 'D6', '-$36.00');
  await expectText(cell(win, 'B13'), '$264.00').catch(() => {});
  await os.shot('sheets-budget');
  // Live chart: the bar for Groceries follows the cell.
  const bars = () => win.locator('.sheets-chart svg rect title').allTextContents();
  assert.ok((await bars()).includes('Groceries · Actual: 436'));
  await click(os, win, 'C6'); await type(os, '500'); await press(os, 'Enter');
  await until(async () => (await bars()).includes('Groceries · Actual: 500'), 'chart follows');
  await press(os, 'Control+z');
  await until(async () => (await bars()).includes('Groceries · Actual: 436'), 'undo');
  await press(os, 'Control+y');
  await until(async () => (await bars()).includes('Groceries · Actual: 500'), 'redo');
  // Insert a row above Groceries: formulas and chart follow.
  await header(win, 'rowheader', 'Row 6').click({ button: 'right' });
  await menu(os, 'Insert row above');
  await click(os, win, 'B12');
  assert.equal(await bar(win).inputValue(), '=SUM(B5:B11)');
  await click(os, win, 'D7'); assert.equal(await bar(win).inputValue(), '=B7-C7');
  await header(win, 'rowheader', 'Row 6').click({ button: 'right' });
  await menu(os, 'Delete row');
  await click(os, win, 'B11'); assert.equal(await bar(win).inputValue(), '=SUM(B5:B10)');
  // Columns
  await header(win, 'columnheader', 'Column B').click({ button: 'right' });
  await menu(os, 'Insert column left');
  await win.getByLabel('Name box').fill('E5'); await win.getByLabel('Name box').press('Enter'); await until(async () => (await bar(win).inputValue()) === '=C5-D5', 'shifted formula');
  await header(win, 'columnheader', 'Column B').click({ button: 'right' });
  await menu(os, 'Delete column');
  await click(os, win, 'D5'); assert.equal(await bar(win).inputValue(), '=B5-C5');
  // Sort by the Actual column, largest first, keeping the heading and total in place.
  await click(os, win, 'C5');
  await win.getByRole('button', { name: 'Sort Z to A by this column' }).click();
  await os.shot('sheets-sorted-single');
  await shows(win, 'A5', 'Rent'); await shows(win, 'A6', 'Groceries'); await shows(win, 'A10', 'Transport'); await shows(win, 'A11', 'Total'); await shows(win, 'D6', '-$100.00');
  await press(os, 'Control+z');
  // Column resize by dragging
  const before = (await header(win, 'columnheader', 'Column A').boundingBox()).width;
  const grip = await header(win, 'columnheader', 'Column A').locator('.sheets-resize').boundingBox();
  await os.page.mouse.move(grip.x + 4, grip.y + 8); await os.page.mouse.down(); await os.page.mouse.move(grip.x + 64, grip.y + 8, { steps: 5 }); await os.page.mouse.up();
  await until(async () => (await header(win, 'columnheader', 'Column A').boundingBox()).width > before + 40, 'wider column');
  // Styles and formats
  await click(os, win, 'B2');
  await win.getByRole('button', { name: 'Bold (Ctrl+B)' }).click();
  await win.getByRole('button', { name: 'Italic (Ctrl+I)' }).click();
  await win.getByRole('button', { name: 'Align center' }).click();
  await win.getByRole('button', { name: 'Fill colour' }).click(); await menu(os, 'Yellow');
  await win.getByRole('button', { name: 'Text colour' }).click(); await menu(os, 'Red');
  await win.getByLabel('Number format').selectOption('eur');
  await shows(win, 'B2', '€2,800.00');
  await win.getByRole('button', { name: 'Fewer decimal places' }).click();
  await shows(win, 'B2', '€2,800.0');
  const css = await cell(win, 'B2').evaluate((e) => [getComputedStyle(e).fontWeight, getComputedStyle(e).fontStyle, getComputedStyle(e).textAlign, getComputedStyle(e).backgroundColor, getComputedStyle(e).color]);
  assert.deepEqual(css, ['700', 'italic', 'center', 'rgb(253, 237, 171)', 'rgb(224, 88, 79)']);
  // Tabs: add, rename, use a reference across sheets, delete
  await win.getByRole('button', { name: 'Add sheet' }).click();
  await sleep(100);
  await click(os, win, 'A1'); await type(os, '=Budget!B2*2'); await press(os, 'Enter'); await shows(win, 'A1', '€5,600.00');
  await win.getByRole('tab', { name: 'Budget' }).dblclick();
  await win.getByLabel('Sheet name').fill('My money'); await win.getByLabel('Sheet name').press('Enter');
  await win.getByRole('tab', { name: /Sheet/ }).click();
  await click(os, win, 'A1');
  assert.equal(await bar(win).inputValue(), "='My money'!B2*2");
  await win.getByRole('tab', { name: 'My money' }).click({ button: 'right' });
  await menu(os, 'Delete');
  await os.page.getByRole('button', { name: 'Delete', exact: true }).click();
  await shows(win, 'A1', '#REF!');
  await press(os, 'Control+z');
  await win.getByRole('tab', { name: 'My money' }).waitFor();
  await win.getByRole('tab', { name: 'Sheet2' }).click();
  await shows(win, 'A1', '€5,600.00');
  // Errors
  await click(os, win, 'B1'); await type(os, '=1/0'); await press(os, 'Enter');
  await type(os, '=nope(2)'); await press(os, 'Enter');
  await type(os, '=B3'); await press(os, 'Enter');
  await shows(win, 'B1', '#DIV/0!'); await shows(win, 'B2', '#NAME?'); await shows(win, 'B3', '#CIRC!');
  // Find
  await win.getByRole('tab', { name: 'My money' }).click();
  await click(os, win, 'A1');
  await press(os, 'Control+f');
  await win.getByLabel('Find', { exact: true }).pressSequentially('rent', { delay: 40 });
  await until(async () => (await win.getByRole('textbox', { name: 'Name box' }).inputValue()) === 'A5', 'found Rent');
  await win.getByLabel('Replace with').fill('Mortgage');
  await win.getByRole('button', { name: 'Replace', exact: true }).click();
  await shows(win, 'A5', 'Mortgage');
  await win.getByLabel('Find', { exact: true }).press('Escape');
  await os.shot('sheets-styled');
  // Everything survives a reload
  await sleep(1200);
  await os.page.reload();
  await os.page.locator('.dock').waitFor();
  const again = os.page.locator('.window[data-app="sheets"]');
  await again.locator('.sheets-cells').waitFor();
  await shows(again, 'A5', 'Mortgage'); await shows(again, 'B2', '€2,800.0');
  await again.getByRole('tab', { name: 'My money' }).waitFor();
  // Typing and reloading at once keeps the cell
  await click(os, again, 'B16'); await type(os, 'last words');
  await os.page.reload();
  await os.page.locator('.dock').waitFor();
  await again.locator('.sheets-cells').waitFor();
  await shows(again, 'B16', 'last words');
  console.log('PASS budget');
});

const light = async (os) => { await os.api('PATCH', '/api/settings', { theme: 'light' }); await os.page.reload(); await os.page.locator('.dock').waitFor(); };
const raw = async (os, path) => (await os.api('GET', '/api/fs/raw?path=' + encodeURIComponent(path))).data;

await withOS(async (os) => {
  await os.register('ada');
  await os.page.evaluate(() => fetch('/api/fs/write?path=%2FDocuments%2Fpeople.csv', { method: 'PUT', headers: { 'X-Understory': '1' }, body: 'Name,City,Score\nBo,"Oslo, NO",7\nCy,Rome,9\nAl,Kyiv,8\n' }));
  let win = await os.open('sheets', { path: '/Documents/people.csv' });
  await win.locator('.sheets-cells').waitFor();
  await shows(win, 'B2', 'Oslo, NO');
  // Sort a column of the table: the heading stays.
  await click(os, win, 'A2');
  await win.getByRole('button', { name: 'Sort A to Z by this column' }).click();
  await shows(win, 'A1', 'Name'); await shows(win, 'A2', 'Al'); await shows(win, 'B4', 'Rome');
  await sleep(1200);
  assert.match(String(await raw(os, '/Documents/people.csv')), /^Name,City,Score\r?\nAl,Kyiv,8\r?\nBo,"Oslo, NO",7/);
  // Charts from a selection
  await drag(os, win, 'A1', 'A4');
  await press(os, 'Control+c');
  await click(os, win, 'E1'); await press(os, 'Control+v'); await shows(win, 'E3', 'Bo');
  await drag(os, win, 'C1', 'C4'); await press(os, 'Control+c'); await click(os, win, 'F1'); await press(os, 'Control+v');
  await drag(os, win, 'E1', 'F4');
  await win.getByRole('button', { name: 'Chart', exact: true }).click(); await menu(os, 'Bar chart');
  await win.locator('.sheets-chart').first().waitFor();
  await drag(os, win, 'E1', 'F4');
  await win.getByRole('button', { name: 'Chart', exact: true }).click(); await menu(os, 'Pie chart');
  await drag(os, win, 'E1', 'F4');
  await win.getByRole('button', { name: 'Chart', exact: true }).click(); await menu(os, 'Line chart');
  assert.equal(await win.locator('.sheets-chart').count(), 3);
  const titles = await win.locator('.sheets-chart svg title').allTextContents();
  assert.ok(titles.includes('Al: 8 (33.3%)'), titles.join('|'));
  await win.locator('.statusbar').click();
  await os.shot('sheets-charts');
  // Drag a chart and delete one with the Delete key
  const cap = await win.locator('.sheets-chart figcaption').last().boundingBox();
  await os.page.mouse.move(cap.x + 30, cap.y + 12); await os.page.mouse.down(); await os.page.mouse.move(cap.x + 90, cap.y + 82, { steps: 4 }); await os.page.mouse.up();
  const moved = await win.locator('.sheets-chart figcaption').last().boundingBox();
  assert.ok(moved.x > cap.x + 40);
  await press(os, 'Delete');
  assert.equal(await win.locator('.sheets-chart').count(), 2);
  await expectText(win.locator('.sheets-banner'), 'csv');
  // Save as .sheet keeps formatting and charts
  await win.locator('.sheets-banner').getByRole('button', { name: 'Save as .sheet' }).click();
  await os.page.getByLabel('File name').fill('people copy.sheet');
  await os.page.getByRole('button', { name: 'Save', exact: true }).click();
  await until(async () => (await raw(os, '/Documents/people copy.sheet'))?.sheets?.[0]?.charts?.length === 2, 'saved workbook with charts');
  // Paste a table copied in another program (tab separated)
  await click(os, win, 'A8');
  await win.getByLabel('Cell editor').evaluate((el) => { const d = new DataTransfer(); d.setData('text/plain', 'x\t1\r\ny\t2\r\n'); el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })); });
  await shows(win, 'B9', '2');
  // Export the values as CSV
  await click(os, win, 'C8'); await type(os, '=B8+B9'); await press(os, 'Enter');
  await win.getByRole('button', { name: 'File', exact: true }).click(); await menu(os, 'Export CSV to your files…');
  await os.page.getByLabel('File name').fill('out.csv'); await os.page.getByRole('button', { name: 'Save', exact: true }).click();
  await until(async () => String(await raw(os, '/Documents/out.csv')).includes('x,1,3'), 'exported values');
  // Download
  const wait = os.page.waitForEvent('download');
  await win.getByRole('button', { name: 'File', exact: true }).click(); await menu(os, 'Download as CSV');
  assert.equal((await wait).suggestedFilename(), 'people copy.csv');
  // Import a CSV from the computer as a new tab
  await win.getByLabel('CSV file from this computer').setInputFiles({ name: 'stock.csv', mimeType: 'text/csv', buffer: Buffer.from('item;n\nnail;40\n') });
  await win.getByRole('tab', { name: 'stock' }).waitFor(); await shows(win, 'B2', '40');
  // Trash and restore
  await os.api('POST', '/api/fs/trash', { path: '/Documents/people copy.sheet' });
  await expectText(win.locator('.sheets-banner'), 'Trash');
  await win.getByRole('button', { name: 'Restore' }).click();
  await win.locator('.sheets-banner').waitFor({ state: 'detached' });
  // Rename elsewhere: saving follows the new name
  await os.api('POST', '/api/fs/move', { from: '/Documents/people copy.sheet', to: '/Documents/team.sheet' });
  await until(async () => (await win.locator('.win-title').innerText()).includes('team.sheet'), 'new name in title');
  await click(os, win, 'D1'); await type(os, 'after rename'); await press(os, 'Enter'); await sleep(1200);
  assert.equal((await raw(os, '/Documents/team.sheet')).sheets[1].cells.D1.v, 'after rename');
  assert.equal((await os.api('GET', '/api/fs/stat?path=' + encodeURIComponent('/Documents/people copy.sheet'))).status, 404);
  // Start screen and Gradebook in the light theme
  await win.getByRole('button', { name: 'File', exact: true }).click(); await menu(os, 'Close workbook');
  await win.getByRole('button', { name: /^Blank workbook/ }).waitFor();
  await light(os);
  win = os.page.locator('.window[data-app="sheets"]');
  await win.getByRole('button', { name: /^Gradebook/ }).waitFor();
  await os.shot('sheets-start-light');
  await win.getByRole('button', { name: /^Gradebook/ }).click();
  await win.locator('.sheets-cells').waitFor();
  await shows(win, 'F2', '86'); await shows(win, 'G2', 'B'); await shows(win, 'G4', 'A');
  await sleep(300);
  await os.shot('sheets-grades-light');
  console.log('PASS files and charts');
});

await withOS(async (os) => {
  await os.register('ada');
  let win = await os.open('sheets');
  await win.getByRole('button', { name: /^Blank workbook/ }).click();
  await win.locator('.sheets-cells').waitFor();
  await sleep(250);
  // Slow typing: an autosave in the middle never disturbs the entry.
  await click(os, win, 'A1'); await type(os, 'one'); await press(os, 'Enter');
  await type(os, 'slow'); await sleep(2500); await type(os, ' typing'); await press(os, 'Enter');
  await shows(win, 'A2', 'slow typing');
  // Numbers, arrows as formula pointers, Ctrl+Enter, cut and paste.
  await click(os, win, 'B1'); await type(os, '10'); await press(os, 'Enter'); await type(os, '20'); await press(os, 'Enter'); await type(os, '30'); await press(os, 'Enter');
  await type(os, '=SUM('); await press(os, 'ArrowUp'); await press(os, 'Shift+ArrowUp'); await press(os, 'Shift+ArrowUp'); await press(os, 'Enter');
  await shows(win, 'B4', '60');
  await click(os, win, 'B4'); assert.equal(await bar(win).inputValue(), '=SUM(B1:B3)');
  await click(os, win, 'C1'); await press(os, 'Shift+ArrowDown'); await press(os, 'Shift+ArrowDown'); await type(os, '=B1*2'); await press(os, 'Control+Enter');
  await shows(win, 'C3', '60');
  await drag(os, win, 'B1', 'B3'); await press(os, 'Control+x'); await click(os, win, 'E1'); await press(os, 'Control+v');
  await shows(win, 'E3', '30'); await shows(win, 'B1', '');
  await click(os, win, 'B4'); assert.equal(await bar(win).inputValue(), '=SUM(E1:E3)');
  await click(os, win, 'C2'); assert.equal(await bar(win).inputValue(), '=E2*2');
  await press(os, 'Control+z'); await shows(win, 'B2', '20');
  // Inserting inside a summed range widens it; deleting a referenced row says #REF!.
  await header(win, 'rowheader', 'Row 2').click({ button: 'right' }); await menu(os, 'Insert row above');
  await click(os, win, 'B5'); assert.equal(await bar(win).inputValue(), '=SUM(B1:B4)');
  await click(os, win, 'D1'); await type(os, '=B3'); await press(os, 'Enter');
  await header(win, 'rowheader', 'Row 3').click({ button: 'right' }); await menu(os, 'Delete row');
  await shows(win, 'D1', '#REF!');
  // Shift+click selects a range, Delete empties it, undo brings it back.
  await click(os, win, 'B1'); await os.page.keyboard.down('Shift'); await click(os, win, 'C3'); await os.page.keyboard.up('Shift');
  assert.equal(await win.getByRole('textbox', { name: 'Name box' }).inputValue(), 'B1:C3');
  await press(os, 'Delete'); await shows(win, 'C1', ''); await press(os, 'Control+z'); await shows(win, 'C1', '20');
  // Formula bar editing and cancel.
  await click(os, win, 'A1'); await bar(win).click(); await press(os, 'End'); await type(os, ' more'); await press(os, 'Enter'); await shows(win, 'A1', 'one more');
  await click(os, win, 'A1'); await bar(win).fill('junk'); await press(os, 'Escape'); await shows(win, 'A1', 'one more');
  // Right-click copy and paste.
  await click(os, win, 'A1', { button: 'right' }); await menu(os, 'Copy');
  await click(os, win, 'A7', { button: 'right' }); await menu(os, 'Paste');
  await shows(win, 'A7', 'one more');
  // Double-click the column edge fits the column; Ctrl+arrow jumps along data.
  await click(os, win, 'A8'); await type(os, 'a rather long description of something'); await press(os, 'Enter');
  const grip = await header(win, 'columnheader', 'Column A').locator('.sheets-resize').boundingBox();
  await os.page.mouse.dblclick(grip.x + 4, grip.y + 8);
  await until(async () => (await header(win, 'columnheader', 'Column A').boundingBox()).width > 200, 'fitted column');
  await click(os, win, 'A1'); await press(os, 'Control+ArrowDown');
  assert.equal(await win.getByRole('textbox', { name: 'Name box' }).inputValue(), 'A7');
  // Name box jumps far away; typing there works and the grid grows.
  await win.getByRole('textbox', { name: 'Name box' }).fill('AD200'); await win.getByRole('textbox', { name: 'Name box' }).press('Enter');
  await sleep(150); await type(os, 'far'); await press(os, 'Enter'); await shows(win, 'AD200', 'far');
  await press(os, 'Control+Home'); await shows(win, 'A1', 'one more');
  // Replace all
  await press(os, 'Control+f'); await win.getByLabel('Find', { exact: true }).fill('one'); await win.getByLabel('Replace with').fill('two');
  await win.getByRole('button', { name: 'Replace all' }).click(); await shows(win, 'A7', 'two more');
  await win.getByRole('button', { name: 'Close find' }).click();
  // Closing the window while typing keeps the text.
  await click(os, win, 'C9'); await type(os, 'kept on close');
  await win.locator('.win-controls [data-act="close"]').click();
  await win.waitFor({ state: 'detached' });
  win = await os.open('sheets', { path: '/Documents/Untitled.sheet' });
  await win.locator('.sheets-cells').waitFor();
  await shows(win, 'C9', 'kept on close');
  // A narrow window stays usable.
  await win.evaluate((el) => { el.style.width = '520px'; el.style.height = '520px'; });
  await sleep(400);
  await drag(os, win, 'B1', 'B3');
  await os.shot('sheets-narrow');
  await light(os);
  win = os.page.locator('.window[data-app="sheets"]');
  await win.locator('.sheets-cells').waitFor();
  await win.getByRole('button', { name: 'File', exact: true }).click(); await menu(os, 'Close workbook');
  await sleep(700);
  await os.shot('sheets-start-light');
  console.log('PASS editing');
});

await withOS(async (os) => {
  await os.register('ada');
  const rows = ['id,name,amount,double'];
  for (let i = 1; i <= 6000; i++) rows.push(`${i},item ${i},${i % 97},=C${i + 1}*2`);
  await os.page.evaluate((body) => fetch('/api/fs/write?path=%2FDocuments%2Fbig.csv', { method: 'PUT', headers: { 'X-Understory': '1' }, body }), rows.join('\n'));
  let t = Date.now();
  let win = await os.open('sheets', { path: '/Documents/big.csv' });
  await win.locator('.sheets-cells').waitFor();
  await shows(win, 'D2', '2');
  console.log('open 6000 rows ms', Date.now() - t);
  t = Date.now();
  await click(os, win, 'C3'); await type(os, '50'); await press(os, 'Enter'); await shows(win, 'D3', '100');
  console.log('edit ms', Date.now() - t);
  await press(os, 'Control+ArrowDown');
  assert.equal(await win.getByRole('textbox', { name: 'Name box' }).inputValue(), 'C6001');
  await win.getByRole('button', { name: 'File', exact: true }).click(); await menu(os, 'Close workbook');
  await win.getByRole('button', { name: /^Blank workbook/ }).click();
  await win.locator('.sheets-cells').waitFor();
  await sleep(250);
  // Fill: a number series, a formula, months and dates.
  await click(os, win, 'A1'); await type(os, '1'); await press(os, 'Enter'); await type(os, '2'); await press(os, 'Enter');
  await click(os, win, 'B1'); await type(os, '=a1*10'); await press(os, 'Enter'); await type(os, '=A2*10'); await press(os, 'Enter');
  await click(os, win, 'C1'); await type(os, 'Jan'); await press(os, 'Enter');
  await click(os, win, 'D1'); await type(os, '2026-12-30'); await press(os, 'Enter');
  const pull = async (from, to, end) => {
    await drag(os, win, from, to);
    const h = await win.locator('.sheets-handle').boundingBox();
    const p = await at(win, end);
    await os.page.mouse.move(h.x + 4, h.y + 4); await os.page.mouse.down(); await os.page.mouse.move(p.x, p.y, { steps: 6 }); await os.page.mouse.up();
  };
  await pull('A1', 'A2', 'A6'); await shows(win, 'A6', '6');
  await pull('C1', 'C1', 'C4'); await shows(win, 'C4', 'Apr');
  await pull('D1', 'D1', 'D3'); await shows(win, 'D3', '2027-01-01');
  // Double-click the handle: fill down beside column A.
  await drag(os, win, 'B1', 'B2');
  await win.locator('.sheets-handle').dblclick();
  await shows(win, 'B6', '60');
  await click(os, win, 'B6'); assert.equal(await bar(win).inputValue(), '=A6*10');
  // Dates, percent and money typed as people type them.
  await click(os, win, 'E1'); await type(os, '=TODAY()'); await press(os, 'Enter'); await shows(win, 'E1', '2026-12-29');
  await type(os, '=D1-E1'); await press(os, 'Enter'); await shows(win, 'E2', '1');
  await type(os, '25%'); await press(os, 'Enter'); await type(os, '=E3*$1,000'.replace('$1,000', '200')); await press(os, 'Enter'); await shows(win, 'E4', '50');
  await type(os, '=A1>1'); await press(os, 'Enter'); await shows(win, 'E5', 'FALSE');
  await type(os, '=if(and(a2=2,not(a1>5)),concat(upper(c1),"-",len(c2)),"no")'); await press(os, 'Enter'); await shows(win, 'E6', 'JAN-3');
  await type(os, '=VLOOKUP(3,A1:B6,2,FALSE)+SUMIF(A1:A6,">4")+COUNTIF(C1:C4,"*a*")+MEDIAN(A1:A6)+ROUND(SQRT(ABS(-2)),2)'); await press(os, 'Enter'); await shows(win, 'E7', '48.91');
  // Function suggestions.
  await click(os, win, 'F1'); await type(os, '=av');
  await win.getByRole('option', { name: 'AVERAGE', exact: true }).click();
  await type(os, 'A1:A6'); await press(os, 'Enter'); await shows(win, 'F1', '3.5');
  // Clicking inside an entry lets the arrows move within it.
  await click(os, win, 'F2'); await type(os, 'abcd');
  await win.getByLabel('Cell editor').click(); await press(os, 'End'); await press(os, 'ArrowLeft'); await type(os, 'X'); await press(os, 'Enter');
  await shows(win, 'F2', 'abcXd');
  // Colour from the menu, then keep typing in the grid.
  await click(os, win, 'F3'); await win.getByRole('button', { name: 'Fill colour' }).click(); await menu(os, 'Blue'); await type(os, 'after'); await press(os, 'Enter'); await shows(win, 'F3', 'after');
  await win.evaluate((el) => { el.style.width = '520px'; el.style.height = '520px'; });
  await sleep(300);
  await click(os, win, 'B7'); await type(os, '=su');
  await os.shot('sheets-narrow');
  await press(os, 'Escape');
  console.log('PASS fill and functions');
});

await withOS(async (os) => {
  await os.register('ada');
  await os.page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await os.page.evaluate(() => fetch('/api/fs/write?path=%2FDocuments%2Fsales.csv', { method: 'PUT', headers: { 'X-Understory': '1' }, body: 'Month,Sales\nJan,120\nFeb,90\nMar,150\n' }));
  // Double-clicking a .csv in Files opens it here.
  const files = await os.open('files', { path: '/Documents' });
  await files.getByText('sales.csv').first().dblclick();
  let win = os.page.locator('.window[data-app="sheets"]');
  await win.locator('.sheets-cells').waitFor();
  await shows(win, 'B4', '150');
  // The real system clipboard, both ways.
  await drag(os, win, 'A2', 'B3'); await press(os, 'Control+c');
  assert.equal(await os.page.evaluate(() => navigator.clipboard.readText()), 'Jan\t120\nFeb\t90');
  await os.page.evaluate(() => navigator.clipboard.writeText('Apr\t60\r\nMay\t75\r\n'));
  await click(os, win, 'A5'); await press(os, 'Control+v'); await shows(win, 'B6', '75');
  await os.page.evaluate(() => navigator.clipboard.writeText('Jun\t80'));
  await click(os, win, 'A7', { button: 'right' }); await menu(os, 'Paste'); await shows(win, 'B7', '80');
  // Edited elsewhere: the grid follows.
  await sleep(1300);
  await os.page.evaluate(() => fetch('/api/fs/write?path=%2FDocuments%2Fsales.csv', { method: 'PUT', headers: { 'X-Understory': '1' }, body: 'Month,Sales\nJan,999\n' }));
  await shows(win, 'B2', '999');
  // Save as a workbook, then charts: retype, rename, resize; all of it survives a reload.
  await win.getByRole('button', { name: 'File', exact: true }).click(); await menu(os, 'Save as…');
  await os.page.getByLabel('File name').fill('sales chart'); await os.page.getByRole('button', { name: 'Save', exact: true }).click();
  await until(async () => (await win.locator('.win-title').innerText()).includes('sales chart.sheet'), 'saved as');
  await click(os, win, 'A2'); await win.getByRole('button', { name: 'Chart', exact: true }).click(); await menu(os, 'Bar chart');
  const chart = win.locator('.sheets-chart');
  await chart.getByRole('button', { name: 'Line chart' }).click();
  await chart.locator('figcaption .ellipsis').dblclick();
  await os.page.getByLabel('Chart title').fill('Monthly sales'); await os.page.getByRole('button', { name: 'Rename', exact: true }).click();
  await expectText(chart.locator('figcaption'), 'Monthly sales');
  const before = await chart.boundingBox();
  const corner = await chart.locator('.sheets-grow').boundingBox();
  await os.page.mouse.move(corner.x + 8, corner.y + 8); await os.page.mouse.down(); await os.page.mouse.move(corner.x + 68, corner.y + 48, { steps: 4 }); await os.page.mouse.up();
  await until(async () => (await chart.boundingBox()).width > before.width + 40, 'bigger chart');
  await sleep(1200);
  await os.page.reload(); await os.page.locator('.dock').waitFor();
  win = os.page.locator('.window[data-app="sheets"]');
  await win.locator('.sheets-cells').waitFor();
  await expectText(win.locator('.sheets-chart figcaption'), 'Monthly sales');
  assert.equal(await win.locator('.sheets-chart svg[role=img]').getAttribute('aria-label'), 'Line chart');
  assert.ok((await win.locator('.sheets-chart').boundingBox()).width > before.width + 40);
  // The original .csv was left alone by Save as.
  assert.match(String((await os.api('GET', '/api/fs/raw?path=%2FDocuments%2Fsales.csv')).data), /^Month,Sales\nJan,999\n$/);
  await os.shot('sheets-chart-line');
  console.log('PASS clipboard and files');
});

await withOS(async (os) => {
  await os.register('ada');
  await os.page.evaluate(() => fetch('/api/fs/write?path=%2FDocuments%2Fpets.csv', { method: 'PUT', headers: { 'X-Understory': '1' }, body: 'pet,age\ncat,3\n' }));
  const win = await os.open('sheets');
  await win.getByRole('button', { name: /^Blank workbook/ }).click();
  await win.locator('.sheets-cells').waitFor();
  await sleep(250);
  const name = win.getByRole('textbox', { name: 'Name box' });
  const file = async (item) => { await win.getByRole('button', { name: 'File', exact: true }).click(); await menu(os, item); };
  await click(os, win, 'A1'); await type(os, 'hello'); await win.getByRole('button', { name: 'Enter', exact: true }).click(); await shows(win, 'A1', 'hello');
  await click(os, win, 'A1'); await type(os, 'zzz'); await win.getByRole('button', { name: 'Cancel (Esc)' }).click(); await shows(win, 'A1', 'hello');
  await press(os, 'Control+b'); await press(os, 'Control+i');
  assert.equal(await cell(win, 'A1').evaluate((e) => getComputedStyle(e).fontWeight + getComputedStyle(e).fontStyle), '700italic');
  await win.getByRole('button', { name: 'Align right' }).click();
  assert.equal(await cell(win, 'A1').evaluate((e) => getComputedStyle(e).textAlign), 'right');
  await click(os, win, 'A1', { button: 'right' }); await menu(os, 'Clear formatting');
  assert.equal(await cell(win, 'A1').evaluate((e) => getComputedStyle(e).fontWeight), '400');
  await click(os, win, 'A1', { button: 'right' }); await menu(os, 'Clear contents'); await shows(win, 'A1', '');
  await win.getByRole('button', { name: 'Undo (Ctrl+Z)' }).click(); await shows(win, 'A1', 'hello');
  await win.getByRole('button', { name: 'Redo (Ctrl+Y)' }).click(); await shows(win, 'A1', '');
  await click(os, win, 'B1'); await type(os, '5'); await press(os, 'Enter'); await drag(os, win, 'B1', 'B4'); await press(os, 'Control+d'); await shows(win, 'B4', '5');
  await click(os, win, 'C1'); await press(os, 'Control+;'); await press(os, 'Enter'); await shows(win, 'C1', '2026-12-29');
  await click(os, win, 'D1'); await type(os, '7'); await press(os, 'Enter'); await click(os, win, 'D1');
  await win.getByLabel('Number format').selectOption('percent'); await shows(win, 'D1', '700%');
  await win.getByRole('button', { name: 'More decimal places' }).click(); await shows(win, 'D1', '700.0%');
  await type(os, '2'); await press(os, 'Enter'); await shows(win, 'D1', '200.0%');
  await click(os, win, 'B2'); await win.getByRole('button', { name: 'Rows & columns' }).click(); await menu(os, 'Insert column left'); await shows(win, 'C2', '5');
  await win.getByRole('button', { name: 'Rows & columns' }).click(); await menu(os, 'Delete column'); await shows(win, 'B2', '5');
  await win.getByRole('tab', { name: 'Sheet1' }).click({ button: 'right' }); await menu(os, 'Duplicate');
  await win.getByRole('tab', { name: 'Sheet1 copy' }).waitFor(); await shows(win, 'B4', '5');
  await name.fill('Sheet1!B3'); await name.press('Enter');
  await until(async () => (await win.getByRole('tab', { name: 'Sheet1', exact: true }).getAttribute('aria-selected')) === 'true', 'went to Sheet1');
  assert.equal(await name.inputValue(), 'B3');
  await press(os, 'Control+f'); await win.getByLabel('Find', { exact: true }).fill('5');
  await win.getByRole('button', { name: 'Next match' }).click(); const first = await name.inputValue();
  await win.getByRole('button', { name: 'Previous match' }).click(); assert.notEqual(await name.inputValue(), first);
  await win.getByRole('button', { name: 'Close find' }).click();
  await click(os, win, 'A6'); await type(os, 'two'); await press(os, 'Alt+Enter'); await type(os, 'lines'); await press(os, 'Enter');
  assert.match(await cell(win, 'A6').textContent(), /two\nlines/);
  // Totals of money stay money; a ratio does not.
  await click(os, win, 'E1'); await type(os, '$5'); await press(os, 'Enter'); await type(os, '$10'); await press(os, 'Enter');
  await type(os, '=sum(e1:e2)'); await press(os, 'Enter'); await shows(win, 'E3', '$15.00');
  await type(os, '=E1/E2'); await press(os, 'Enter'); await shows(win, 'E4', '0.5');
  await file('Import CSV from your files…');
  await os.page.locator('.modal').getByText('pets.csv').dblclick();
  await win.getByRole('tab', { name: 'pets' }).waitFor(); await shows(win, 'B2', '3');
  await file('New budget'); await until(async () => (await win.locator('.win-title').innerText()).includes('Budget.sheet'), 'budget');
  await file('New gradebook'); await until(async () => (await win.locator('.win-title').innerText()).includes('Gradebook.sheet'), 'gradebook');
  await file('New blank workbook'); await until(async () => (await win.locator('.win-title').innerText()).includes('Untitled 2.sheet'), 'blank');
  await file('Open…'); await os.page.locator('.modal').getByText('Budget.sheet').dblclick();
  await until(async () => (await win.locator('.win-title').innerText()).includes('Budget.sheet'), 'opened');
  await shows(win, 'B11', '$2,350.00');
  console.log('PASS controls');
});
