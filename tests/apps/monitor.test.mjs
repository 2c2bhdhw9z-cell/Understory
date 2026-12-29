import { withOS, expectText, assert, until, sleep } from '../harness.mjs';

await withOS(async (os) => {
  const { page } = os;
  await os.register('ada');
  const win = await os.open('monitor');
  const card = (name) => win.getByRole('region', { name, exact: true });
  await expectText(win.getByLabel('People online'), '1');
  await expectText(card('Server'), 'Node.js');

  // The clock and uptime move on their own.
  const before = await win.getByLabel('Server uptime').innerText();
  await sleep(2200);
  assert.notEqual(await win.getByLabel('Server uptime').innerText(), before);
  await expectText(win.getByLabel('Response time', { exact: true }), / ms/);

  // Doing things shows up in the log, the counts and the recent list.
  const notes = await os.open('notes');
  await notes.getByRole('button', { name: 'New note' }).first().click();
  await os.type(notes.getByLabel('Title'), 'Watched by the monitor');
  await until(async () => (await os.api('GET', '/api/db/notes')).data[0]?.title === 'Watched by the monitor', 'saved');
  await os.api('PUT', '/api/fs/write?path=/Documents/reading.md', { words: 'hazel '.repeat(200) });
  await expectText(card('Live events'), 'Notes window opened');
  await expectText(card('Live events'), 'Notes added');
  await expectText(card('Live events'), 'reading.md');
  await until(async () => (await card('Your items by app').innerText()).includes('Notes'), 'note counted');
  await expectText(card('Recent activity'), 'Watched by the monitor');
  await expectText(card('Your storage'), 'Text');
  await expectText(card('This browser and screen'), 'Chrome');

  // Open windows: focus brings one forward, close closes it.
  await expectText(card('Open windows'), 'Notes');
  await os.open('monitor');
  await card('Open windows').getByRole('button', { name: /^Focus .*Notes/ }).click();
  await until(async () => page.locator('.window[data-app="notes"].focused').count(), 'notes focused');
  await page.locator('.window[data-app="notes"] [data-act="min"]').click();
  await expectText(card('Open windows'), 'minimized');
  await card('Open windows').getByRole('button', { name: /^Focus .*Notes/ }).click();
  await until(async () => page.locator('.window[data-app="notes"]:not(.hidden).focused').count(), 'notes restored');
  await os.open('monitor');

  // Pause holds the list still while events keep arriving.
  await card('Live events').getByRole('button', { name: 'Pause' }).click();
  await os.api('PUT', '/api/fs/write?path=/Documents/later.md', { a: 1 });
  await expectText(card('Live events'), '1 new event waiting');
  assert.equal((await card('Live events').locator('.monitor-log').innerText()).includes('later.md'), false);
  await card('Live events').getByRole('button', { name: 'Resume' }).click();
  await expectText(card('Live events'), 'later.md');

  // Biggest files, reminders, minimize from the list, hover values on the graph.
  await os.api('PUT', '/api/reminders/monitor-test', { at: Date.now() + 3600_000, title: 'Stretch your legs', app: 'clock' });
  await expectText(card('Coming up'), 'Stretch your legs');
  await expectText(card('Your storage'), 'reading.md');
  await card('Open windows').getByRole('button', { name: /^Minimize .*Notes/ }).click();
  await until(async () => page.locator('.window[data-app="notes"].hidden').count(), 'notes minimized');
  await card('Open windows').getByRole('button', { name: /^Focus .*Notes/ }).click();
  await until(async () => page.locator('.window[data-app="notes"]:not(.hidden).focused').count(), 'notes back');
  await os.open('monitor');
  assert.match(await win.locator('.monitor-hit title').last().textContent(), /(\d+ ms|No answer) at /);
  await card('Your storage').getByRole('button', { name: /reading\.md/ }).click();
  const files = page.locator('.window[data-app="files"]');
  await files.getByText('reading.md').first().waitFor();
  await files.getByRole('button', { name: 'Close', exact: true }).click();
  await os.open('monitor');

  await sleep(2500);
  await os.shot('monitor-main');
  await win.locator('.app-main').evaluate((e) => { e.scrollTop = e.scrollHeight; });
  await sleep(200);
  await os.shot('monitor-bottom');

  // Recent activity opens the item.
  await card('Recent activity').getByRole('button', { name: /Watched by the monitor/ }).first().click();
  await until(async () => page.locator('.window[data-app="notes"].focused').count(), 'opened from recent');
  await os.open('monitor');

  // A file that has gone to the Trash is reported as being there, not as lost.
  await os.api('POST', '/api/fs/trash', { path: '/Documents/later.md' });
  await card('Recent activity').getByRole('button', { name: /later\.md/ }).first().click();
  await expectText(page.locator('body'), 'is in the Trash');
  await os.open('monitor');

  await card('Open windows').getByRole('button', { name: /^Close .*Notes/ }).click();
  await until(async () => (await page.locator('.window[data-app="notes"]').count()) === 0, 'notes closed');

  await win.getByRole('button', { name: 'Save report' }).click();
  await until(async () => (await os.api('GET', '/api/fs/list?path=/Documents')).data.some((f) => f.name.startsWith('System report')), 'report saved');

  // A second account raises the totals and sees none of the first account's things.
  const other = await os.newPage();
  await os.register('bob', 'secret1', other);
  await expectText(win.getByLabel('People online'), 'of 2 accounts');
  await until(async () => (await win.getByLabel('People online').locator('strong').innerText()) === '2', 'two online', 9000);
  const theirs = (await os.api('GET', '/api/monitor/stats', undefined, other)).data;
  assert.equal(theirs.files, 0);
  assert.deepEqual(Object.values(theirs.items).filter(Boolean), []);
  assert.equal(JSON.stringify(theirs).includes('ada'), false);
  await other.close();

  // Light theme, narrow window.
  await os.api('PATCH', '/api/settings', { theme: 'light' });
  await page.reload();
  await expectText(win.getByLabel('People online'), 'account');
  await sleep(4500);
  await os.shot('monitor-light');
  await page.evaluate(() => { const w = document.querySelector('.window[data-app="monitor"]'); w.style.width = '520px'; });
  await sleep(400);
  await os.shot('monitor-narrow');
});
console.log('monitor ok');
