// Code, used like a person would. Shots: tests/shots/code-*.png
import { withOS, expectText, assert, until, sleep } from '../harness.mjs';

const step = (name) => console.log('  ·', name);

await withOS(async (os) => {
  const { page } = os;
  await os.register('ada');
  const win = await os.open('code');
  const editor = win.locator('.cm-content');
  const row = (name) => win.locator('.code-row', { hasText: name }).first();
  const tab = (name) => win.locator('.code-tab', { hasText: name });
  const button = (name) => win.getByRole('button', { name, exact: true });
  const consoleBox = win.getByRole('log', { name: 'Console output' }).first();
  const readFile = async (path) => (await os.api('GET', `/api/fs/raw?path=${encodeURIComponent(path)}`)).data;
  const onDisk = (path, check, message) => until(async () => check(String((await os.api('GET', `/api/fs/raw?path=${encodeURIComponent(path)}`)).data)), message || `saved ${path}`);
  const template = async (name) => {
    await button('Templates').click();
    await page.getByRole('option', { name: new RegExp(name) }).click();
    await page.getByRole('button', { name: 'Create project' }).click();
  };

  step('starter template: a JavaScript program runs');
  await template('JavaScript program');
  await expectText(consoleBox, 'Fibonacci: [0, 1, 1, 2');
  await expectText(consoleBox, 'Done after half a second.');
  await until(async () => (await win.locator('.code-outhead').innerText()).includes('Finished'), 'finished');
  await os.shot('code-run');
});
