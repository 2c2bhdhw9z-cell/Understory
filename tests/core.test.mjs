import { withOS, expectText, assert, until } from './harness.mjs';

await withOS(async (os) => {
  const { page } = os;
  await os.register('ada');
  await page.locator('.dock [aria-label="Notes"]').click();
  const win = page.locator('.window[data-app="notes"]');
  await win.getByRole('button', { name: 'New note' }).click();
  await win.getByLabel('Title').fill('');
  await os.type(win.getByLabel('Title'), 'First leaf');
  await os.type(win.getByLabel('Note text'), 'Typed slowly, saved on the server.');
  await until(async () => (await os.api('GET', '/api/db/notes')).data[0]?.body.includes('slowly'), 'autosave');
  await os.shot('core-desktop');

  // Reload: still signed in, the window and the note are still there.
  await page.reload();
  await page.locator('.window[data-app="notes"]').getByText('First leaf').waitFor();

  // Lock survives a reload and the API refuses data meanwhile.
  await page.keyboard.press('Alt+l');
  await page.getByRole('button', { name: 'Unlock' }).waitFor();
  await page.reload();
  await page.getByRole('button', { name: 'Unlock' }).waitFor();
  assert.equal((await os.api('GET', '/api/db/notes')).status, 423);
  await page.getByLabel('Password').fill('wrong');
  await page.getByRole('button', { name: 'Unlock' }).click();
  await expectText(page.locator('.gate-error'), 'Wrong password');
  await page.getByLabel('Password').fill('secret1');
  await page.getByRole('button', { name: 'Unlock' }).click();
  await page.locator('.dock').waitFor();

  // Search finds the note from anywhere.
  await page.keyboard.press('Control+k');
  await page.getByLabel('Search everything').fill('slowly');
  await page.locator('.palette-item', { hasText: 'First leaf' }).waitFor();
  await page.keyboard.press('Escape');

  // A second user in the same browser sees nothing of the first.
  await os.logout();
  await os.register('bob');
  const bobs = await os.api('GET', '/api/db/notes');
  assert.deepEqual(bobs.data, []);
  assert.equal(await page.getByText('First leaf').count(), 0);
});
console.log('core ok');
