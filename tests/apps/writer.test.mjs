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

  // ---- pictures: upload from the computer, then from Files
  const png = await page.evaluate(() => { const c = document.createElement('canvas'); c.width = 240; c.height = 120; const g = c.getContext('2d'); g.fillStyle = '#4f7a42'; g.fillRect(0, 0, 240, 120); g.fillStyle = '#ffd66b'; g.beginPath(); g.arc(120, 60, 40, 0, 7); g.fill(); return c.toDataURL('image/png').split(',')[1]; });
  await body.locator('p', { hasText: 'see the guide' }).click(); await press('End');
  await btn('Picture').click();
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('menuitem', { name: 'Upload from this computer…' }).click();
  await (await chooser).setFiles({ name: 'sun.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
  await saved(doc, /<img src="data:image\/png;base64,[^"]+" alt="sun">/, 'uploaded picture is embedded');
  await body.locator('img').click();
  await win.getByRole('toolbar', { name: 'Picture' }).getByRole('button', { name: '50%' }).click();
  await win.getByRole('toolbar', { name: 'Picture' }).getByRole('button', { name: 'Picture center' }).click();
  await saved(doc, /text-align: center;?"><img [^>]*style="width: 50%;?"/, 'picture resized and centred');
  await page.evaluate(async (b64) => { const { fs } = await import('/core/data.js'); await fs.write('/Pictures/leaf.png', Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))); }, png);
  await body.locator('p', { hasText: 'see the guide' }).click(); await press('End');
  await btn('Picture').click();
  await page.getByRole('menuitem', { name: 'Picture from Files…' }).click();
  await page.locator('.modal').getByRole('button', { name: 'leaf.png' }).click();
  await page.locator('.modal').getByRole('button', { name: 'Open', exact: true }).click();
  await saved(doc, /see the guide<\/a>.*<img [^>]*alt="leaf"/, 'picture from Files');

  // ---- pictures pasted or dropped onto the page
  await body.locator('p', { hasText: 'see the guide' }).click(); await press('End');
  await page.evaluate((b64) => {
    const el = document.querySelector('.writer-page');
    const file = (name) => { const dt = new DataTransfer(); dt.items.add(new File([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], name, { type: 'image/png' })); return dt; };
    el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: file('pasted.png'), bubbles: true, cancelable: true }));
    const box = el.querySelector('p').getBoundingClientRect();
    el.dispatchEvent(new DragEvent('drop', { dataTransfer: file('dropped.png'), bubbles: true, cancelable: true, clientX: box.left + 5, clientY: box.top + 5 }));
  }, png);
  await saved(doc, /(?=[\s\S]*alt="pasted")(?=[\s\S]*alt="dropped")/, 'pasted and dropped pictures');

  // ---- find and replace
  await press('Control+f');
  const bar2 = win.getByRole('search');
  await bar2.getByLabel('Find', { exact: true }).pressSequentially('FERN', { delay: 30 });
  await expectText(bar2, '1 of 1');
  await bar2.getByLabel('Match case').check();
  await expectText(bar2, 'No matches');
  await bar2.getByLabel('Match case').uncheck();
  await bar2.getByLabel('Replace with').pressSequentially('Bracken', { delay: 30 });
  await bar2.getByRole('button', { name: 'Replace', exact: true }).click();
  await saved(doc, /<td>Bracken<\/td>/, 'replace one');
  await bar2.getByLabel('Find', { exact: true }).fill('p');
  await expectText(bar2, /1 of \d+/);
  await bar2.getByRole('button', { name: 'Next match' }).click();
  await expectText(bar2, /2 of \d+/);
  await os.shot('writer-find');
  await bar2.getByLabel('Find', { exact: true }).fill('pots');
  await bar2.getByLabel('Replace with').fill('trays');
  await bar2.getByRole('button', { name: 'Replace all' }).click();
  await saved(doc, /label trays/, 'replace all');
  await bar2.getByLabel('Find', { exact: true }).press('Escape');
  await bar2.waitFor({ state: 'detached' });

  // ---- outline and word goal
  await btn('Outline').click();
  const outline = win.getByRole('navigation', { name: 'Outline' });
  await outline.getByRole('button', { name: 'undo me' }).click();
  await type('!');
  await saved(doc, /<h2[^>]*>undo me!<\/h2>/, 'outline jumps to the heading');
  await btn('Set word goal').click();
  await page.locator('.modal input').fill('20');
  await page.getByRole('button', { name: 'Set goal' }).click();
  await expectText(win.locator('.writer-status'), 'Goal reached');
  await saved(doc, /data-goal="20"/, 'goal is saved with the document');
  await os.shot('writer-outline');
  await btn('Hide outline').click();

  // ---- templates, rename, Save as, start screen
  for (const name of ['Letter', 'Report', 'CV', 'Minutes', 'Story']) {
    await btn('New document').click();
    await page.getByRole('menuitem', { name }).click();
    await until(async () => (await win.getByLabel('Document name').inputValue()) === name, `${name} template`);
    await sleep(150);
    await os.shot('writer-' + name.toLowerCase());
  }
  await win.getByLabel('Document name').fill('Marsh tale');
  await press('Enter');
  await until(async () => (await os.api('GET', '/api/fs/stat?path=%2FDocuments%2FMarsh%20tale.page')).status === 200, 'renamed');
  await type('Once ');
  await saved('/Documents/Marsh tale.page', /Once /, 'typing after a rename goes to the new name');
  await btn('More: export, import, save as').click();
  await page.getByRole('menuitem', { name: 'Save as…' }).click();
  await page.locator('.modal').getByLabel('File name').fill('Marsh tale two');
  await page.locator('.modal').getByRole('button', { name: 'Save', exact: true }).click();
  await until(async () => (await win.getByLabel('Document name').inputValue()) === 'Marsh tale two', 'save as');
  await btn('All documents').click();
  await expectText(win.locator('.writer-recent'), 'Marsh tale two');
  await os.shot('writer-recent');
  await win.locator('.writer-recent .list-item', { hasText: 'Untitled' }).click();
  await body.waitFor();
  await expectText(body, 'Field notes');
  await btn('Open (Ctrl+O)').click();
  await page.locator('.modal').getByRole('button', { name: 'Letter.page' }).click();
  await page.locator('.modal').getByRole('button', { name: 'Open', exact: true }).click();
  await expectText(body, 'Yours sincerely');

  // ---- import .md and .html from this computer, .txt from Files
  const menu = async (item) => { await btn('More: export, import, save as').click(); await page.getByRole('menuitem', { name: item }).click(); };
  const importLocal = async (name, text) => {
    const pick = page.waitForEvent('filechooser');
    await menu('Import from this computer…');
    await (await pick).setFiles({ name, mimeType: 'text/plain', buffer: Buffer.from(text) });
    await until(async () => (await win.getByLabel('Document name').inputValue()) === name.replace(/\.\w+$/, ''), 'imported ' + name);
  };
  await importLocal('Trail.md', '# Trail\n\nA **long** walk\nover two lines.\n\n- [x] boots\n- [ ] map\n\n| Hill | Height |\n|---|---|\n| Tor | 300 |\n\n```\ngo north\n```\n');
  await saved('/Documents/Trail.page', /<h1>Trail<\/h1><p>A <strong>long<\/strong> walk over two lines\.<\/p><ul class="checklist"><li data-checked="true">boots<\/li><li data-checked="false">map<\/li><\/ul><table>.*<td>300<\/td>.*<pre><code>go north/s, 'markdown imported');
  await os.shot('writer-import');
  await importLocal('Page.html', '<html><head><title>x</title><style>p{}</style></head><body>\n  <h2>Kept</h2>\n  <p onclick="alert(1)" style="position:fixed; color: red">Plain <script>window.bad=1</script>\n     text</p>\n  <img src=x onerror="window.bad=2">\n  <a href="javascript:window.bad=3">no</a>\n</body></html>');
  await saved('/Documents/Page.page', /<h2>Kept<\/h2><p style="color: red;?">Plain text<\/p><p>no<\/p>/, 'html imported');
  const clean = String(await read('/Documents/Page.page'));
  assert.ok(!/script|onclick|onerror|javascript:|position|<title|<style/i.test(clean), 'import is sanitised: ' + clean);
  await os.api('GET', '/api/health');
  await page.evaluate(async () => { const { fs } = await import('/core/data.js'); await fs.write('/Documents/list.txt', 'First part\nsecond line\n\nNew paragraph'); await fs.write('/Documents/Evil.page', '<article class="w-doc"><p>safe</p><img src="x" onerror="window.bad=4"><script>window.bad=5</script><div class="modal-back" style="position:fixed;inset:0">cover</div></article>'); });
  await menu('Import from Files…');
  await page.locator('.modal').getByRole('button', { name: 'list.txt' }).click();
  await page.locator('.modal').getByRole('button', { name: 'Open', exact: true }).click();
  await saved('/Documents/list.page', /<p>First part<br>second line<\/p><p>New paragraph<\/p>/, 'text imported from Files');
  await os.open('writer', { path: '/Documents/Evil.page' });
  await expectText(body, 'safe');
  assert.equal(await page.evaluate(() => window.bad), undefined, 'nothing in a document can run');
  assert.equal(await body.locator('[class], script, img').count(), 0, 'no foreign classes or scripts survive');

  // ---- export: downloads and a copy in Files
  await os.open('writer', { path: '/Documents/Trail.page' });
  await expectText(body, 'go north');
  const download = async (item) => { const got = page.waitForEvent('download'); await menu(item); const d = await got; return { name: d.suggestedFilename(), text: (await import('node:fs')).readFileSync(await d.path(), 'utf8') }; };
  const md = await download('Download as Markdown');
  assert.equal(md.name, 'Trail.md');
  assert.match(md.text, /^# Trail\n\nA \*\*long\*\* walk over two lines\.\n\n- \[x\] boots\n- \[ \] map\n\n\| Hill \| Height \|\n\| --- \| --- \|\n\| Tor \| 300 \|\n\n```\ngo north\n```\n$/);
  const txt = await download('Download as plain text');
  assert.match(txt.text, /Trail\n\nA long walk over two lines\.\n\n\[x\] boots\n\[ \] map\n\nHill\tHeight\nTor\t300/);
  const htm = await download('Download as HTML');
  assert.match(htm.text, /^<!doctype html>[\s\S]*<title>Trail<\/title>[\s\S]*<h1>Trail<\/h1>/);
  await menu('Save a copy to Files…');
  await page.locator('.modal').getByRole('button', { name: 'Save', exact: true }).click();
  await saved('/Documents/Trail.md', /# Trail/, 'markdown copy in Files');

  // ---- print: only the sheet is printed
  await page.evaluate(() => { window.print = () => { window.printed = document.querySelector('.writer-print-root')?.innerText; }; });
  await btn('Print (Ctrl+P)').click();
  assert.match(await page.evaluate(() => window.printed || ''), /Trail[\s\S]*go north/);
  await page.emulateMedia({ media: 'print' });
  await os.shot('writer-print');
  assert.equal(await page.locator('.dock').isVisible(), false, 'desktop hidden in print');
  await page.emulateMedia({ media: 'screen' });
  await page.evaluate(() => dispatchEvent(new Event('afterprint')));
  assert.equal(await page.locator('.writer-print-root').count(), 0);

  // ---- version history: preview and restore
  await body.locator('h1').click(); await press('End'); await type(' changed');
  await saved('/Documents/Trail.page', /Trail changed/);
  await btn('Version history').click();
  const history = win.getByRole('complementary', { name: 'Version history' });
  await history.locator('.writer-version').first().click();
  const old = win.getByLabel('Version preview');
  await expectText(old, 'go north');
  assert.ok(!(await old.innerText()).includes('changed'), 'the preview shows the old text');
  await os.shot('writer-versions');
  await btn('Restore this version').click();
  await saved('/Documents/Trail.page', /<h1>Trail<\/h1>/, 'restored');
  await until(async () => (await history.locator('.writer-version').count()) >= 2, 'the replaced text became a version');
  await history.getByRole('button', { name: 'Keep this version' }).click();
  await until(async () => (await history.locator('.writer-version').count()) >= 3, 'kept on demand');
  await history.getByRole('button', { name: 'Close history' }).click();

  // ---- focus mode, reload, and changes made elsewhere
  await btn('Focus mode (Ctrl+Shift+F)').click();
  await btn('Exit focus (Esc)', true).waitFor();
  assert.equal(await win.locator('.writer-format').isVisible(), false);
  await type(' focused');
  await os.shot('writer-focus');
  await press('Escape');
  await win.locator('.writer-format').waitFor();
  await body.locator('h1').click(); await press('End'); await type(' just before reload');
  await sleep(150);
  await page.reload();
  await page.locator('.dock').waitFor();
  await expectText(body, 'just before reload');
  await os.api('POST', '/api/fs/move', { from: '/Documents/Trail.page', to: '/Documents/Ridge.page' });
  await until(async () => (await win.getByLabel('Document name').inputValue()) === 'Ridge', 'follows a rename made in Files');
  await os.api('POST', '/api/fs/trash', { path: '/Documents/Ridge.page' });
  await expectText(win.getByRole('alert'), 'moved to the Trash');
  await btn('Restore it').click();
  await until(async () => (await os.api('GET', '/api/fs/stat?path=%2FDocuments%2FRidge.page')).status === 200, 'restored from Trash');

  // ---- everyday editing: empty the page, paste, tick, links, table menu
  await menu('New blank document');
  await until(async () => (await win.getByLabel('Document name').inputValue()) === 'Untitled 2', 'second blank');
  await sleep(200);
  const two = '/Documents/Untitled 2.page';
  await type('throw away'); await press('Control+a'); await press('Backspace'); await type('kept');
  await saved(two, /"><p>kept<\/p><\/article>/, 'typing after emptying the page');
  const paste = (data) => page.evaluate((d) => { const dt = new DataTransfer(); for (const [k, v] of Object.entries(d)) dt.setData(k, v); document.querySelector('.writer-page').dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })); }, data);
  await enter(); await paste({ 'text/plain': 'line one\nline two' });
  await saved(two, /line one.*line two/s, 'plain paste');
  await enter(); await paste({ 'text/html': '<meta charset="utf-8"><p style="margin:0;position:absolute"><b>rich</b> <i>paste</i></p><script>window.bad=6</script>', 'text/plain': 'rich paste' });
  await saved(two, /<b>rich<\/b> <i>paste<\/i>/, 'rich paste');
  assert.ok(!/position|script|margin/.test(String(await read(two))), 'paste is cleaned');
  await enter(); await type('[] done'); 
  const box = await body.locator('ul.checklist li').boundingBox();
  await page.mouse.click(box.x + 8, box.y + 11);
  await press('End'); await enter(); await type('next');
  await saved(two, /<li data-checked="true">done<\/li><li data-checked="false">next<\/li>/, 'a new item starts unticked');
  await enter(); await enter();
  await press('Control+k');
  await page.getByLabel('Address').fill('sam@wood.example');
  await page.getByLabel('Text to show').fill('Write to Sam');
  await page.getByRole('button', { name: 'Save link' }).click();
  await saved(two, /<a href="mailto:sam@wood\.example">Write to Sam<\/a>/, 'email link with its own text');
  await body.locator('a').click();
  const linkBar = win.getByRole('toolbar', { name: 'Link' });
  await expectText(linkBar, 'mailto:sam@wood.example');
  await linkBar.getByRole('button', { name: 'Edit' }).click();
  await page.getByLabel('Text to show').fill('Email Sam');
  await page.getByRole('button', { name: 'Save link' }).click();
  await saved(two, />Email Sam<\/a>/, 'link edited');
  await body.locator('a').click();
  await linkBar.getByRole('button', { name: 'Remove link' }).click();
  await saved(two, /^(?![\s\S]*<a )[\s\S]*Email Sam/, 'link removed');
  await press('Control+Shift+Z');
  await btn('Insert table').click();
  await page.getByRole('button', { name: 'Insert', exact: true }).click();
  await type('corner');
  await body.locator('th').first().click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Delete table' }).click();
  await saved(two, /^(?![\s\S]*<table)/, 'table removed from the right-click menu');
  await btn('Undo (Ctrl+Z)').click();
  await saved(two, /<th>corner<\/th>/, 'and brought back with undo');

  // ---- a heading on an empty line, joining lines, copy and paste, whole-document style
  await menu('New blank document');
  await until(async () => (await win.getByLabel('Document name').inputValue()) === 'Untitled 3', 'third blank');
  await sleep(200);
  const three = '/Documents/Untitled 3.page';
  await win.getByLabel('Paragraph style').selectOption('h1'); await type('Head'); await enter(); await type('body text');
  await saved(three, /<h1>Head<\/h1><p>body text<\/p>/, 'heading chosen on an empty line');
  await press('Home'); await press('Backspace');
  await saved(three, /<h1>Headbody text<\/h1>/, 'joined lines carry no copied styles');
  await press('Control+z');
  await saved(three, /<h1>Head<\/h1><p>body text<\/p>/, 'undo the join');
  await body.locator('p').first().click(); await press('Home'); await press('Shift+End'); await press('Control+c'); await press('End'); await enter(); await press('Control+v');
  await saved(three, /<p>body text<\/p><p>body text<\/p>/, 'copy and paste stays plain');
  await menu('Serif document font');
  await menu('Larger document text');
  await saved(three, /data-font="Fraunces" data-size="13"/, 'whole document font and size');

  // ---- keyboard: keep a version, focus mode, new document; a purged file can be written back
  await body.locator('p').last().click();
  await btn('Version history').click();
  const versions = win.locator('.writer-version');
  await sleep(300);
  const before = await versions.count();
  await body.locator('p').last().click();
  await press('Control+s');
  await until(async () => (await versions.count()) === before + 1, 'Ctrl+S keeps a version');
  await btn('Version history').click();
  await press('Control+Shift+F'); await btn('Exit focus (Esc)').waitFor(); await press('Control+Shift+F'); await win.locator('.writer-format').waitFor();
  await press('Control+Alt+n');
  await until(async () => (await win.getByLabel('Document name').inputValue()) === 'Untitled 4', 'Ctrl+Alt+N');
  await sleep(200); await type('phoenix');
  await saved('/Documents/Untitled 4.page', /phoenix/);
  const gone = await os.api('POST', '/api/fs/trash', { path: '/Documents/Untitled 4.page' });
  await os.api('POST', '/api/fs/purge', { id: gone.data.id });
  await expectText(win.getByRole('alert'), 'moved to the Trash');
  await btn('Restore it').click();
  await saved('/Documents/Untitled 4.page', /phoenix/, 'purged file written back');
  await btn('All documents').click();
  await win.locator('.list-item', { hasText: 'Untitled 4' }).click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Move to Trash' }).click();
  await until(async () => (await win.locator('.list-item', { hasText: 'Untitled 4' }).count()) === 0, 'gone from the list');
  await page.getByRole('button', { name: 'Undo', exact: true }).last().click();
  await win.locator('.list-item', { hasText: 'Untitled 4' }).waitFor();

  // ---- a .page file opens in Writer from Files
  const files = await os.open('files', { path: '/Documents' });
  await files.getByText('Report.page', { exact: true }).first().dblclick();
  await expectText(body, 'Next steps');
  await until(async () => (await win.getByLabel('Document name').inputValue()) === 'Report', 'opened from Files');
  await files.getByRole('button', { name: 'Close', exact: true }).first().dispatchEvent('click'); // Writer is on top of it now

  // ---- nothing is lost when switching documents or closing at once
  await os.open('writer', { path: two });
  await expectText(body, 'corner');
  await body.locator('td').last().click(); await type('quick');
  await os.open('writer', { path: '/Documents/Letter.page' });
  await expectText(body, 'Yours sincerely');
  await saved(two, /quick/, 'saved before switching');
  await body.locator('p').last().click(); await press('End'); await type(' Ada P.');
  await win.getByRole('button', { name: 'Close', exact: true }).first().click();
  await saved('/Documents/Letter.page', /Ada P\./, 'saved on close');

  // ---- light theme and a narrow window
  await os.api('PATCH', '/api/settings', { theme: 'light' });
  await page.reload();
  await page.locator('.dock').waitFor();
  await os.open('writer', { path: '/Documents/Report.page' });
  await expectText(body, 'Next steps');
  await btn('Outline').click();
  await btn('Version history').click();
  await body.locator('th').first().click();
  await os.shot('writer-light');
  await btn('Close history').click();
  await btn('Hide outline').click();
  await win.evaluate((w) => { w.style.width = '520px'; });
  await sleep(300);
  await os.shot('writer-narrow');
  await btn('Outline').click();
  await btn('Find and replace (Ctrl+F)').click();
  await os.shot('writer-narrow-panels');
  await btn('Hide outline').click();
  await btn('All documents').click();
  await os.shot('writer-narrow-start');
});
console.log('writer ok');
