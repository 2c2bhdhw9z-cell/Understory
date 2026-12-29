/** One finger-only flow through each browsing app. Typing uses the keyboard; everything else is a tap. */
import { withOS, PHONE, assert, until } from '../harness.mjs';

await withOS(async (os) => {
  const { page } = os;
  await os.register('pia');
  const step = (name) => console.log('  ·', name);
  const close = (app) => page.locator(`.window[data-app="${app}"] [data-act="close"]`).tap();

  step('files: tap opens, Select picks, Trash can be undone');
  const files = await os.open('files');
  const view = files.locator('.files-view');
  const entry = (name) => view.getByRole('option', { name, exact: true });
  const inFolder = (name) => until(async () => (await files.locator('.win-title').innerText()).startsWith(name), `in ${name}`);
  await entry('Documents').tap();
  await inFolder('Documents');
  await files.getByRole('button', { name: 'New folder' }).tap();
  await files.getByLabel('New name').fill('Walks');
  await files.getByLabel('New name').press('Enter');
  await files.getByRole('button', { name: 'Select', exact: true }).tap();
  await entry('Walks').tap();
  assert.match(await files.locator('.statusbar').innerText(), /1 selected/);
  await files.getByRole('button', { name: 'Move to Trash' }).tap();
  await page.locator('.modal').getByRole('button', { name: 'Move to Trash' }).tap();
  await entry('Walks').waitFor({ state: 'detached' });
  await page.locator('.toast').getByRole('button', { name: 'Undo' }).tap();
  await entry('Walks').tap();
  await inFolder('Walks');
  await close('files');
}, PHONE);
console.log('phone browse ok');
