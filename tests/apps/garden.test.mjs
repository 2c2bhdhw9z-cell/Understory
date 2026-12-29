// The Garden: the person's own items grow as plants on the desktop, and a click opens them.
import { withOS, expectText, assert, until } from '../harness.mjs';

/** Everything readable in a window, including what sits in inputs and editors. */
const contents = (win) => win.evaluate((el) => [...el.querySelectorAll('input, textarea')].map((i) => i.value).join('\n') + el.innerText);

await withOS(async (os) => {
  const { page } = os;
  await os.register('ada');
  const garden = page.locator('.desktop-surface .garden');
  const plant = (name) => garden.getByRole('button', { name, exact: true });
  await garden.getByText('Your garden is waiting').waitFor();
  await page.locator('.wallpaper canvas').first().waitFor();

  // A note written elsewhere sprouts as a fern, without a reload.
  const made = await os.api('POST', '/api/db/notes', { title: 'Moss diary', body: 'Green all winter.' });
  assert.equal(made.status, 200);
  const fern = plant('Note: Moss diary');
  await fern.waitFor();
  assert.match(await fern.getAttribute('class'), /kind-note/);
  await garden.getByText('Your garden is waiting').waitFor({ state: 'detached' });

  // Hovering shows the title.
  await fern.hover();
  await until(async () => (await fern.locator('.garden-tag').evaluate((e) => getComputedStyle(e).opacity)) === '1', 'the label to show');
  await expectText(fern.locator('.garden-tag'), 'Moss diary');

  // Clicking opens that note.
  await fern.click();
  const notes = page.locator('.window[data-app="notes"]');
  await notes.waitFor();
  await until(async () => (await contents(notes)).includes('Green all winter.'), 'the note to open');

  // Plants grow under windows, never over them.
  await notes.getByRole('button', { name: 'Maximize', exact: true }).click();
  await until(() => page.evaluate(() => {
    const win = document.querySelector('.window[data-app="notes"]').getBoundingClientRect();
    const covered = [...document.querySelectorAll('.garden-plant')]
      .map((p) => p.getBoundingClientRect())
      .map((r) => [r.x + r.width / 2, r.y + r.height / 2])
      .filter(([x, y]) => x < win.right && y < win.bottom);
    return covered.length > 0 && covered.every(([x, y]) => document.elementFromPoint(x, y).closest('.window'));
  }), 'the window to cover the plants', 2000);

  await notes.getByRole('button', { name: 'Close', exact: true }).click();
  await notes.waitFor({ state: 'detached' });

  // Made by an app in this very page (no server echo), and renamed: the plant follows.
  await page.evaluate(async () => {
    const { collection } = await import('/core/data.js');
    const doc = await collection('notes').create({ title: 'Seedling', body: '' });
    await collection('notes').update(doc.id, { title: 'Sapling' });
  });
  await plant('Note: Sapling').waitFor();
  assert.equal(await plant('Note: Seedling').count(), 0);

  // A file grows as a flower and opens.
  await os.api('PUT', '/api/fs/write?path=%2FDocuments%2Ftrail.md', '# Trail');
  const flower = plant('File: trail.md');
  await flower.waitFor();
  assert.match(await flower.getAttribute('class'), /kind-file/);
  await flower.click();
  await page.locator('.window').first().waitFor();
  await page.keyboard.press('Alt+d');

  // Binned items leave the garden.
  await os.api('PATCH', `/api/db/notes/${made.data.id}`, { trashed: true });
  await fern.waitFor({ state: 'detached' });
  await os.api('POST', '/api/fs/trash', { path: '/Documents/trail.md' });
  await flower.waitFor({ state: 'detached' });
  await plant('Note: Sapling').waitFor();

  // The garden can be switched off and on, and grows back after a reload.
  await os.api('PATCH', '/api/settings', { garden: false });
  await page.locator('.garden').waitFor({ state: 'detached' });
  await os.api('PATCH', '/api/settings', { garden: true });
  await plant('Note: Sapling').waitFor();
  await page.reload();
  await plant('Note: Sapling').waitFor();

  // Weather follows the setting at once.
  for (const weather of ['rain', 'snow', 'plain', 'forest']) {
    await os.api('PATCH', '/api/settings', { wallpaper: weather });
    await page.locator(`.wallpaper[data-weather="${weather}"]`).waitFor();
  }

  // Another person sees their own empty garden.
  await os.logout();
  await os.register('bob');
  await garden.getByText('Your garden is waiting').waitFor();
  assert.equal(await page.locator('.garden-plant').count(), 0);
});
console.log('garden ok');
