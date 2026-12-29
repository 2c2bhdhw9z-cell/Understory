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
});
console.log('writer ok');
