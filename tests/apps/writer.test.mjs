// Writer, driven like a person: real typing and clicking, then what reached the server.
import { withOS, expectText, until, assert, sleep } from '../harness.mjs';

await withOS(async (os) => {
  await os.register('ada');
  const { page } = os;
  const win = await os.open('writer');
  const btn = (name, exact = true) => win.getByRole('button', { name, exact });
  const read = async (path) => (await os.api('GET', `/api/fs/raw?path=${encodeURIComponent(path)}`)).data;
  const saved = (path, re, what) => until(async () => re.test(String(await read(path))), what || `saved ${re}`, 8000);
  const body = win.getByRole('textbox', { name: 'Document text' });
  await os.shot('writer-start');

  await btn('Blank').click();
  await body.waitFor();
  await sleep(200);
  await page.keyboard.type('# Field notes', { delay: 25 });
  await page.keyboard.press('Enter');
  await page.keyboard.type('The wood is quiet today.', { delay: 25 });
  await saved('/Documents/Untitled.page', /<h1>Field notes<\/h1><p>The wood is quiet today\.<\/p>/);
  await sleep(1500);
  await page.keyboard.type(' Still typing after a save.', { delay: 25 });
  await saved('/Documents/Untitled.page', /today\. Still typing after a save\./);
  await expectText(win.locator('.writer-status'), '12 words');
  await os.shot('writer-main');

  // ---- inline formatting: buttons and shortcuts, then undo and redo
  const doc = '/Documents/Untitled.page';
  const enter = () => page.keyboard.press('Enter');
  const type = (t) => page.keyboard.type(t, { delay: 15 });
  const press = (k) => page.keyboard.press(k);
  await enter();
  await btn('Bold (Ctrl+B)').click(); await type('bold '); await btn('Bold (Ctrl+B)').click();
  await press('Control+i'); await type('slant '); await press('Control+i');
  await btn('Underline (Ctrl+U)').click(); await type('under'); await btn('Underline (Ctrl+U)').click();
  await type(' '); await press('Control+Shift+X'); await type('gone'); await press('Control+Shift+X');
  await saved(doc, /<b>bold.*<\/b>.*<i>slant.*<\/i>.*<u>under<\/u>.*<strike>gone<\/strike>/, 'bold italic underline strike');
  await enter(); await type('undo me');
  await press('Control+z');
  await until(async () => !(await body.innerText()).includes('undo me'), 'undo');
  await press('Control+Shift+Z');
  await until(async () => (await body.innerText()).includes('undo me'), 'redo');
  await btn('Undo (Ctrl+Z)').click();
  await until(async () => !(await body.innerText()).includes('undo me'), 'undo button');
  await btn('Redo (Ctrl+Shift+Z)').click();
  await until(async () => (await body.innerText()).includes('undo me'), 'redo button');

  // ---- headings, alignment, lists, checklist
  await win.getByLabel('Paragraph style').selectOption('h2');
  await saved(doc, /<h2>undo me<\/h2>/, 'heading 2 from the style box');
  await btn('Align center (Ctrl+Shift+E)').click();
  await saved(doc, /<h2 style="text-align: center;?">undo me<\/h2>/, 'centre');
  await press('End'); await enter(); await type('- apples'); await enter(); await type('pears'); await enter(); await enter();
  await saved(doc, /<ul><li>apples<\/li><li>pears<\/li><\/ul>/, 'bullet list by typing "- "');
  await btn('Numbered list (Ctrl+Shift+7)').click(); await type('first'); await enter(); await press('Tab'); await type('nested'); await enter(); await press('Shift+Tab'); await type('second'); await enter(); await enter();
  await saved(doc, /<ol><li>first<ol><li>nested<\/li><\/ol><\/li><li>second<\/li><\/ol>/, 'numbered list with a nested level');
  await btn('Checklist (Ctrl+Shift+9)').click(); await type('water seeds'); await enter(); await type('label pots'); await enter(); await enter();
  await saved(doc, /<ul class="checklist"><li data-checked="false">water seeds<\/li><li data-checked="false">label pots<\/li><\/ul>/, 'checklist');
  const item = body.locator('ul.checklist li').first();
  const at = await item.boundingBox();
  await page.mouse.click(at.x + 8, at.y + 11);
  await saved(doc, /<li data-checked="true">water seeds/, 'ticked');

  // ---- quote, code block, rule, colour, highlight, link, font, size
  await type('a quoted line'); await btn('Quote').click();
  await saved(doc, /<blockquote>a quoted line<\/blockquote>/, 'quote');
  await press('End'); await enter(); await enter();
  await btn('Code block').click(); await type('let a = 1;'); await enter(); await type('a++;'); await enter(); await enter(); await type('after code');
  await saved(doc, /<pre>let a = 1;\na\+\+;<\/pre><p>after code<\/p>/, 'code block, left with two Enters');
  await press('Shift+Home');
  await btn('Text colour').click(); await page.getByRole('menuitem', { name: 'Text red' }).click();
  await saved(doc, /color: rgb\(179, 38, 30\)[^>]*>after code/, 'text colour');
  await btn('Highlight').click(); await page.getByRole('menuitem', { name: 'Yellow highlight' }).click();
  await saved(doc, /background-color: rgb\(255, 241, 154\)/, 'highlight');
  await win.getByLabel('Font', { exact: true }).selectOption('Georgia');
  await win.getByLabel('Font size').selectOption('18');
  await saved(doc, /font-family: Georgia/, 'font family');
  await saved(doc, /font-size: 18pt/, 'font size');
  await press('End'); await enter(); await btn('Horizontal rule').click();
  await saved(doc, /<hr>/, 'rule');
  await type('see the guide');
  await press('Shift+Home');
  await press('Control+k');
  await page.getByLabel('Address').fill('example.com/guide');
  await page.getByRole('button', { name: 'Save link' }).click();
  await saved(doc, /<hr><p>.*<a href="https:\/\/example\.com\/guide">see the guide<\/a>/, 'link stays where it was typed');
  await os.shot('writer-formatting');

  // ---- tables
  await press('End'); await enter();
  await btn('Insert table').click();
  await page.getByLabel('Rows').fill('2');
  await page.getByLabel('Columns').fill('2');
  await page.getByRole('button', { name: 'Insert', exact: true }).click();
  await type('Plant'); await press('Tab'); await type('Count'); await press('Tab'); await type('Fern'); await press('Tab'); await type('3');
  await saved(doc, /see the guide<\/a>.*<tr><th>Plant<\/th><th>Count<\/th><\/tr><tr><td>Fern<\/td><td>3<\/td><\/tr>/, 'table filled with Tab, below the link');
  await press('Tab'); await type('Moss');
  await saved(doc, /<td>Moss<\/td>/, 'Tab in the last cell adds a row');
  const bar = win.getByRole('toolbar', { name: 'Table' });
  await bar.getByRole('button', { name: 'Column right' }).click();
  await bar.getByRole('button', { name: 'Row above' }).click();
  const cells = async () => String(await read(doc)).match(/<t[dh]>/g)?.length;
  await until(async () => (await cells()) === 12, 'added a column and a row');
  await bar.getByRole('button', { name: 'Delete row' }).click();
  await bar.getByRole('button', { name: 'Delete column' }).click();
  await until(async () => (await cells()) === 6, 'deleted them again');
  await os.shot('writer-table');
});
console.log('writer ok');
