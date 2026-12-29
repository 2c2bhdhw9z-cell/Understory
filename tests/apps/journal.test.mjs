/** Clicks through every Journal feature, including encryption and a second user. Screenshots: tests/shots/journal-*.png */
import { readFileSync } from 'node:fs';
import { withOS, until, expectText, assert, sleep } from '../harness.mjs';

const step = (name) => { if (process.env.STEPS) console.log('-', name); };
const isoAgo = (days = 0, years = 0) => {
  const d = new Date();
  d.setDate(d.getDate() - days);
  d.setFullYear(d.getFullYear() - years);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

await withOS(async (os) => {
  const { page } = os;
  await os.register('ada');
  await os.api('PATCH', '/api/settings', { garden: false });
  const today = isoAgo(0);
  const docs = async () => (await os.api('GET', '/api/db/journal')).data;
  const entry = async (date) => (await docs()).find((d) => d.date === date);
  let win = await os.open('journal');
  const text = () => win.getByLabel('Journal entry');
  const button = (name) => win.getByRole('button', { name, exact: true });
  const focused = () => page.evaluate(() => document.activeElement?.getAttribute('aria-label'));

  step('empty state');
  await expectText(win, '0-day streak');
  await expectText(win, 'Your entries will be listed here.');

  step('mood, slow typing, tags');
  await win.getByRole('radio', { name: 'Bright' }).click();
  await os.type(text(), 'Walked under the old beeches');
  await sleep(2500);
  await page.keyboard.type(' and found a secretword mushroom', { delay: 60 });
  assert.equal(await focused(), 'Journal entry');
  assert.equal(await text().inputValue(), 'Walked under the old beeches and found a secretword mushroom');
  await os.type(win.getByLabel('Add tag'), 'walk');
  await page.keyboard.press('Enter');
  await until(async () => { const e = await entry(today); return e?.mood === 4 && e.tags.join() === 'walk' && e.body.endsWith('mushroom'); }, 'saved');
  await expectText(win, '1-day streak');

  step('reload right after typing keeps everything');
  await text().click();
  await page.keyboard.press('End');
  await page.keyboard.type(' today', { delay: 10 });
  await page.reload();
  win = page.locator('.window[data-app="journal"]');
  await until(async () => (await text().inputValue()).endsWith('mushroom today'), 'text after reload');

  step('writing prompt');
  await win.getByRole('button', { name: 'Another prompt' }).click();
  const prompt = await win.locator('.journal-prompt .grow').innerText();
  await button('Use').click();
  await until(async () => (await text().inputValue()).includes('> ' + prompt), 'prompt inserted');

  step('yesterday, streak and heatmap');
  await button('Previous day').click();
  await os.type(text(), 'Rain all afternoon');
  await win.getByRole('radio', { name: 'Stormy' }).click();
  await until(async () => (await entry(isoAgo(1)))?.mood === 1, 'yesterday saved');
  await expectText(win, '2-day streak');
  await win.locator(`.journal-day[data-date="${today}"]`).click();
  await until(async () => (await text().inputValue()).includes('mushroom'), 'back to today through the heatmap');

  step('flipping days mid-save never moves text to another day');
  await button('Previous day').click();
  await button('Previous day').click();
  await text().click();
  await page.keyboard.type('two days back', { delay: 15 });
  await button('Next day').click();
  await until(async () => (await text().inputValue()) === 'Rain all afternoon', 'yesterday untouched');
  await page.keyboard.press('Tab');
  await win.getByLabel('Add tag').fill('unfinished');
  await button('Today').click();
  await until(async () => (await entry(isoAgo(1))).tags.join() === 'unfinished' && (await entry(isoAgo(2)))?.body === 'two days back', 'each in its place');
  assert.equal((await entry(today)).tags.join(), 'walk');
  await button('Previous day').click();
  await button('Previous day').click();
  await text().fill('');
  await button('Today').click();
  await until(async () => !(await entry(isoAgo(2))), 'an emptied day is not an entry');
  await button('Previous day').click();
  await win.getByRole('button', { name: 'Remove tag unfinished' }).click();
  await button('Today').click();
  await until(async () => (await entry(isoAgo(1))).tags.length === 0, 'tag removed');

  step('on this day');
  await os.api('POST', '/api/db/journal', { id: isoAgo(0, 1), date: isoAgo(0, 1), body: 'A year back by the river', mood: 5, tags: ['river'] });
  await os.api('POST', '/api/db/journal', { id: isoAgo(7), date: isoAgo(7), body: 'Last week in the orchard', mood: 3, tags: [] });
  await page.reload();
  win = page.locator('.window[data-app="journal"]');
  await expectText(win.locator('.journal-memories'), 'A year back by the river');
  await expectText(win.locator('.journal-memories'), 'Last week in the orchard');
  await os.shot('journal-main');

  step('search');
  await win.getByRole('textbox', { name: 'Search entries or #tag' }).fill('#river');
  assert.equal(await win.locator('.journal-item').count(), 1);
  await win.getByRole('textbox', { name: 'Search entries or #tag' }).fill('rain all');
  assert.equal(await win.locator('.journal-item').count(), 1);
  await win.getByRole('textbox', { name: 'Search entries or #tag' }).fill('');
  assert.equal(await win.locator('.journal-item').count(), 4);

  step('mood chart');
  await win.getByRole('tab', { name: 'Moods' }).click();
  await win.locator('.journal-chart').waitFor();
  await expectText(win.locator('.journal-insights'), 'across 3 days');
  await os.shot('journal-moods');
  await win.getByRole('tab', { name: 'Write' }).click();

  step('export');
  await button('Export journal').click();
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('menuitem', { name: 'Download Markdown' }).click()]);
  const md = readFileSync(await dl.path(), 'utf8');
  assert.match(md, /secretword/);
  assert.match(md, /Mood: Stormy \(1\/5\)/);

  step('JSON export and a copy in Files');
  await button('Export journal').click();
  const [dj] = await Promise.all([page.waitForEvent('download'), page.getByRole('menuitem', { name: 'Download JSON' }).click()]);
  assert.equal(JSON.parse(readFileSync(await dj.path(), 'utf8')).length, 4);
  await button('Export journal').click();
  await page.getByRole('menuitem', { name: 'Save Markdown to Files…' }).click();
  await page.locator('.modal').getByRole('button', { name: 'Save', exact: true }).click();
  await until(async () => (await page.evaluate((p) => fetch(`/api/fs/raw?path=${encodeURIComponent(p)}`).then((r) => r.text()), `/Documents/journal-${today}.md`)).includes('secretword'), 'file written');

  step('year of leaves and daily reminder');
  await win.getByRole('tab', { name: 'Moods' }).click();
  await win.locator(`.journal-leaf[data-day="${isoAgo(7)}"]`).click();
  await until(async () => (await text().inputValue()) === 'Last week in the orchard', 'opened from the year view');
  await button('Today').click();
  await button('Daily writing reminder').click();
  await page.locator('.modal input').fill('21:15');
  await page.keyboard.press('Enter');
  await until(async () => (await os.api('GET', '/api/reminders')).data.some((r) => r.id === 'journal-daily' && r.repeat === 'daily'), 'reminder set');

  step('a second tab locks as soon as the first one encrypts');
  const tab = await os.newPage({ context: page.context() });
  await tab.goto(os.base);
  await tab.locator('.dock').waitFor();
  const tabWin = await os.open('journal', {}, tab);
  await tabWin.getByLabel('Journal entry').waitFor();

  step('encrypt');
  await button('Encrypt…').click();
  const dialog = page.locator('.journal-pass');
  await expectText(dialog, 'cannot be recovered');
  await dialog.getByLabel('Passphrase', { exact: true }).fill('mossy stones forever');
  await dialog.getByLabel('Repeat passphrase').fill('mossy stones forever');
  await dialog.getByRole('button', { name: 'Encrypt journal' }).click();
  await expectText(dialog, 'Tick the box');
  await dialog.getByRole('checkbox').check();
  await dialog.getByRole('button', { name: 'Encrypt journal' }).click();
  await until(async () => (await docs()).every((d) => d.enc && !d.body && !d.tags.length && !d.mood), 'all entries encrypted', 15000);
  const raw = JSON.stringify(await docs());
  assert.doesNotMatch(raw, /secretword|beeches|orchard|river|walk/);
  const hits = async () => (await os.api('GET', '/api/search?q=secretword')).data.filter((r) => r.collection === 'journal');
  assert.equal((await hits()).length, 0, 'search must not see the text');
  await until(async () => (await text().inputValue()).includes('secretword'), 'still readable while unlocked');
  await expectText(tabWin, 'Your journal is locked');
  await tab.close();

  step('typing while encrypted, then reload right away');
  await text().click();
  await page.keyboard.press('Control+End');
  await page.keyboard.type(' hiddenfern', { delay: 30 });
  await sleep(150);
  await page.reload();
  win = page.locator('.window[data-app="journal"]');
  await expectText(win, 'Your journal is locked');
  assert.doesNotMatch(await win.innerText(), /secretword|hiddenfern|orchard/);
  assert.doesNotMatch(JSON.stringify(await docs()), /hiddenfern/);
  await os.shot('journal-locked');

  step('wrong then right passphrase');
  await win.getByLabel('Passphrase').fill('wrong words here');
  await button('Unlock').click();
  await expectText(win, 'does not open this journal');
  await win.getByLabel('Passphrase').fill('mossy stones forever');
  await win.getByLabel('Passphrase').press('Enter');
  await until(async () => (await text().inputValue()).includes('hiddenfern'), 'text decrypted, last keystrokes kept');

  step('lock button');
  await button('Lock').click();
  await expectText(win, 'Your journal is locked');
  await win.getByLabel('Passphrase').fill('mossy stones forever');
  await win.getByLabel('Passphrase').press('Enter');
  await text().waitFor();

  step('locking the screen locks the journal');
  await page.keyboard.press('Alt+l');
  await page.getByLabel(/password/i).first().waitFor();
  await page.getByLabel(/password/i).first().fill('secret1');
  await page.keyboard.press('Enter');
  await expectText(win, 'Your journal is locked');
  await win.getByLabel('Passphrase').fill('mossy stones forever');
  await win.getByLabel('Passphrase').press('Enter');
  await text().waitFor();

  step('typing and locking the screen at once loses nothing');
  await text().click();
  await page.keyboard.press('Control+End');
  await page.keyboard.type(' quicklock', { delay: 10 });
  await page.keyboard.press('Alt+l');
  await page.getByLabel(/password/i).first().waitFor();
  await page.getByLabel(/password/i).first().fill('secret1');
  await page.keyboard.press('Enter');
  await win.getByLabel('Passphrase').fill('mossy stones forever');
  await win.getByLabel('Passphrase').press('Enter');
  await until(async () => (await text().inputValue()).includes('quicklock'), 'last words kept through a screen lock');

  step('ten quiet minutes lock it');
  await page.clock.install();
  await page.reload();
  win = page.locator('.window[data-app="journal"]');
  await win.getByLabel('Passphrase').fill('mossy stones forever');
  await win.getByLabel('Passphrase').press('Enter');
  await text().waitFor();
  await page.clock.runFor('09:00');
  await text().waitFor();
  await page.clock.runFor('01:30');
  await expectText(win, 'Your journal is locked');
  await win.getByLabel('Passphrase').fill('mossy stones forever');
  await win.getByLabel('Passphrase').press('Enter');
  await text().waitFor();

  step('change the passphrase');
  await button('Change passphrase').click();
  await dialog.getByLabel('Current passphrase').fill('not the old one');
  await dialog.getByLabel('Passphrase', { exact: true }).fill('lichen on the gate');
  await dialog.getByLabel('Repeat passphrase').fill('lichen on the gate');
  await dialog.getByRole('checkbox').check();
  await dialog.getByRole('button', { name: 'Change passphrase' }).click();
  await expectText(dialog, 'current passphrase is not right');
  await dialog.getByLabel('Current passphrase').fill('mossy stones forever');
  await dialog.getByRole('button', { name: 'Change passphrase' }).click();
  await dialog.waitFor({ state: 'detached' });
  await button('Lock').click();
  await win.getByLabel('Passphrase').fill('mossy stones forever');
  await win.getByLabel('Passphrase').press('Enter');
  await expectText(win, 'does not open this journal');
  await win.getByLabel('Passphrase').fill('lichen on the gate');
  await win.getByLabel('Passphrase').press('Enter');
  await until(async () => (await text().inputValue()).includes('hiddenfern'), 'old entries open with the new passphrase');

  step('Ctrl+K never finds encrypted text, and opens a day by its date');
  assert.equal((await os.api('GET', '/api/search?q=orchard')).data.filter((r) => r.collection === 'journal').length, 0);
  await page.keyboard.press('Control+k');
  await page.keyboard.type(isoAgo(7), { delay: 30 });
  await page.locator('.palette-item, [role="option"]', { hasText: isoAgo(7) }).first().click();
  await until(async () => (await text().inputValue()) === 'Last week in the orchard', 'opened the day');
  await button('Today').click();

  step('delete and undo');
  await button('Delete entry').click();
  await until(async () => !(await entry(today)), 'deleted');
  await page.locator('.toast').getByRole('button', { name: 'Undo' }).click();
  await until(async () => (await entry(today))?.enc, 'restored, still encrypted');
  await until(async () => (await text().inputValue()).includes('hiddenfern'), 'restored text');

  step('turn encryption off');
  await button('Turn off encryption').click();
  await page.getByRole('button', { name: 'Turn off', exact: true }).click();
  await until(async () => (await docs()).every((d) => !d.enc) && !(await os.api('GET', '/api/db/journal_lock')).data.length, 'decrypted', 15000);
  assert.match((await entry(today)).body, /hiddenfern/);
  assert.deepEqual((await entry(today)).tags, ['walk']);

  step('light theme and narrow');
  await os.api('PATCH', '/api/settings', { theme: 'light' });
  await page.reload();
  win = page.locator('.window[data-app="journal"]');
  await text().waitFor();
  await os.shot('journal-light');
  await win.evaluate((w) => { w.style.width = '460px'; w.style.height = '560px'; });
  await sleep(400);
  await os.shot('journal-narrow');
  await win.getByRole('button', { name: 'Calendar and entries' }).click();
  await win.locator('.journal-side').waitFor();
  await os.shot('journal-drawer');
  await win.locator(`.journal-day[data-date="${isoAgo(1)}"]`).click();
  await until(async () => (await text().inputValue()) === 'Rain all afternoon', 'picked from the drawer');

  step('a second person sees nothing of it');
  const other = await os.newPage();
  await os.register('bob', 'secret2', other);
  const bobWin = await os.open('journal', {}, other);
  await expectText(bobWin, '0-day streak');
  assert.equal((await os.api('GET', '/api/db/journal', undefined, other)).data.length, 0);
  assert.equal((await os.api('GET', `/api/db/journal/${today}`, undefined, other)).status, 404);
  assert.equal((await os.api('GET', '/api/search?q=beeches', undefined, other)).data.length, 0);
  assert.equal(await bobWin.getByLabel('Journal entry').inputValue(), '');
});
console.log('journal ok');
