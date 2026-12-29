// Habits, clicked through like a person would. Shots: tests/shots/habits-*.png
import { readFileSync } from 'node:fs';
import { withOS, assert, until, sleep } from '../harness.mjs';
import { addDays, iso, dayStreak, bestDayStreak, weekStreak, bestWeekStreak, completion, weekStart, nextReminder } from '../../public/apps/habits/model.js';

// ---------------------------------------------------------------- streak maths, without a browser
{
  const days = Object.fromEntries(['2026-12-20', '2026-12-21', '2026-12-22', '2026-12-27', '2026-12-28'].map((d) => [d, true]));
  assert.equal(dayStreak(days, '2026-12-29'), 2); // today still open
  assert.equal(dayStreak({ ...days, '2026-12-29': true }, '2026-12-29'), 3);
  assert.equal(dayStreak(days, '2026-12-31'), 0);
  assert.equal(bestDayStreak(days), 3);
  assert.equal(weekStart('2026-12-29'), '2026-12-28');
  assert.equal(weekStreak(days, 2, '2026-12-29'), 1);
  assert.equal(weekStreak({ ...days, '2026-12-29': true }, 2, '2026-12-29'), 2);
  assert.equal(bestWeekStreak(days, 2), 1);
  assert.equal(completion({ target: 7, createdAt: new Date(2026, 11, 20).getTime() }, days, '2026-12-29'), 50);
  assert.equal(nextReminder('08:00', false, new Date(2026, 11, 29, 9, 0)), new Date(2026, 11, 30, 8, 0).getTime());
  assert.equal(nextReminder('', false), null);
}

const step = (name) => console.log('  ·', name);
const today = iso();

await withOS(async (os) => {
  const { page } = os;
  await os.register('ada');
  const win = await os.open('habits');
  const input = win.getByLabel('New habit', { exact: true });
  const all = async () => (await os.api('GET', '/api/db/habits')).data;
  const doc = async (n) => (await all()).find((h) => h.name === n);
  const row = (n) => win.locator('.habits-row[data-habit]', { hasText: n });
  const names = () => win.locator('.habits-row[data-habit] .habits-title').allInnerTexts();
  const stat = async (n, key) => (await row(n).locator(`[data-stat="${key}"]`).innerText()).replace(/\s+/g, ' ').trim();
  const tick = (n, day) => win.getByRole('button', { name: `${n} on ${day}`, exact: true });
  const undo = () => page.locator('.toast').getByRole('button', { name: 'Undo' }).last().click();
  const reminders = async () => (await os.api('GET', '/api/reminders')).data.filter((r) => r.id.startsWith('habit:'));
  const detail = win.locator('.habits-detail');

  step('add habits by typing');
  await win.getByText('No habits yet').waitFor();
  await os.type(input, 'Read 20 pages');
  await input.press('Enter');
  await until(async () => await doc('Read 20 pages'), 'created');
  await os.type(input, 'Stretch');
  await input.press('Enter');
  await until(async () => (await names()).join() === 'Read 20 pages,Stretch', 'two rows');

  step('tick today and past days quickly; streaks update');
  await tick('Read 20 pages', today).click();
  await until(async () => (await stat('Read 20 pages', 'streak')) === '1 d', 'streak 1');
  // Three past days, clicked without waiting for the server, possibly in last week.
  const monday = weekStart(today);
  await win.getByRole('button', { name: 'Previous week' }).click();
  const past = [1, 2, 3].map((n) => addDays(monday, -n));
  for (const d of past) await tick('Read 20 pages', d).click();
  await until(async () => Object.keys((await doc('Read 20 pages')).days).length === 4, 'all four saved');
  await win.getByRole('button', { name: 'Back to this week' }).click();
  for (let d = addDays(today, -1); d >= monday; d = addDays(d, -1)) await tick('Read 20 pages', d).click();
  const run = 4 + (new Date().getDay() + 6) % 7;
  await until(async () => (await stat('Read 20 pages', 'streak')) === `${run} d`, `streak ${run}`);
  assert.equal(await stat('Read 20 pages', 'best'), `${run} d`);
  if (today < addDays(monday, 6)) assert.equal(await tick('Read 20 pages', addDays(today, 1)).isDisabled(), true);
  await tick('Stretch', today).click();
  await tick('Stretch', today).click();
  await until(async () => Object.keys((await doc('Stretch')).days).length === 0, 'untick');

  step('details: target, colour, reminder, rename, year heatmap');
  await row('Stretch').locator('.habits-namecell').click();
  await detail.getByLabel('Weekly target').selectOption('3');
  await detail.getByRole('button', { name: 'Berry' }).click();
  await detail.getByLabel('Reminder time').fill('21:30');
  const name = detail.getByLabel('Habit name');
  await name.click();
  await name.press('End');
  await page.keyboard.type(' daily', { delay: 60 });
  await sleep(1200);
  await page.keyboard.type(' x', { delay: 60 });
  await until(async () => { const h = await doc('Stretch daily x'); return h && h.target === 3 && h.color === '#bd4f77' && h.reminder === '21:30'; }, 'saved');
  await until(async () => (await reminders()).length === 1, 'reminder');
  assert.equal((await reminders())[0].repeat, 'daily');
  await detail.getByRole('button', { name: `Year square ${today}` }).click();
  await until(async () => (await doc('Stretch daily x')).days[today], 'ticked in the heatmap');
  await until(async () => (await stat('Stretch daily x', 'week')) === '1/3', 'week count');
  await row('Read 20 pages').locator('.habits-namecell').click();
  await until(async () => (await detail.getByLabel('Habit name').inputValue()) === 'Read 20 pages', 'other detail');
  await detail.getByRole('button', { name: 'Previous year' }).click();
  await detail.getByRole('button', { name: 'Next year' }).click();
  await os.shot('habits-detail');

  step('reorder, archive, restore, delete with undo');
  await detail.getByRole('button', { name: 'Move down' }).click();
  await until(async () => (await names())[0] === 'Stretch daily x', 'moved down');
  await row('Read 20 pages').dragTo(row('Stretch daily x'));
  await until(async () => (await names())[0] === 'Read 20 pages', 'dragged back');
  await row('Stretch daily x').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Archive' }).click();
  await until(async () => (await names()).length === 1 && (await reminders()).length === 0, 'archived, reminder gone');
  await win.getByRole('tab', { name: 'Archived (1)' }).click();
  await row('Stretch daily x').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Restore' }).click();
  await win.getByRole('tab', { name: 'Active' }).click();
  await until(async () => (await names()).length === 2, 'restored');
  await row('Stretch daily x').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  await until(async () => (await all()).length === 1, 'deleted');
  await undo();
  await until(async () => (await all()).length === 2 && (await doc('Stretch daily x')).days[today], 'restored with history');

  step('survives reload');
  await page.reload();
  await page.locator('.dock').waitFor();
  await win.waitFor();
  await until(async () => (await stat('Read 20 pages', 'streak')) === `${run} d`, 'streak after reload');
  await os.shot('habits-main');

  step('all-habits overview jumps to a week; CSV export');
  await win.locator('.habits-overall').waitFor();
  await win.getByRole('button', { name: `Week of ${addDays(today, -21)}, 0 of 2`, exact: true }).click();
  await win.getByText('Week of', { exact: true }).waitFor();
  await win.getByRole('button', { name: 'Back to this week' }).click();
  const download = page.waitForEvent('download');
  await win.getByRole('button', { name: 'Export CSV' }).click();
  const csv = readFileSync(await (await download).path(), 'utf8').trim().split('\r\n');
  assert.equal(csv[0], 'date,habit');
  assert.equal(csv.length, 1 + run + 1);
  await os.shot('habits-overall');

  step('light theme and narrow window');
  await os.api('PATCH', '/api/settings', { theme: 'light' });
  await page.reload();
  await page.locator('.dock').waitFor();
  await win.waitFor();
  await row('Read 20 pages').locator('.habits-namecell').click();
  await os.shot('habits-light');
  await win.evaluate((e) => { e.style.width = '520px'; });
  await sleep(200);
  await os.shot('habits-narrow');
});
console.log('habits ok');

await withOS(async (os) => {
  const { page } = os;
  await os.register('ada');
  const win = await os.open('habits');
  const all = async () => (await os.api('GET', '/api/db/habits')).data;
  step('a rename survives an immediate reload; Delete key with undo; Ctrl+K opens the habit');
  await os.type(win.getByLabel('New habit', { exact: true }), 'Water plants');
  await win.getByRole('button', { name: 'Add', exact: true }).click();
  await win.locator('.habits-row[data-habit] .habits-namecell').click();
  const name = win.getByLabel('Habit name');
  await name.click();
  await name.press('End');
  await page.keyboard.type(' often', { delay: 40 });
  await page.reload();
  await page.locator('.dock').waitFor();
  await win.waitFor();
  await until(async () => (await all())[0].name === 'Water plants often', 'flushed');
  await win.locator('.habits-row[data-habit] .habits-namecell').press('Delete');
  await until(async () => (await all()).length === 0, 'Delete key');
  await page.locator('.toast').getByRole('button', { name: 'Undo' }).last().click();
  await until(async () => (await all()).length === 1, 'undone');
  await win.getByRole('button', { name: 'Close' }).first().click();
  await page.keyboard.press('Control+k');
  await page.keyboard.type('Water pl', { delay: 60 });
  await page.getByText('Habit', { exact: true }).waitFor();
  await page.keyboard.press('Enter');
  await until(async () => (await win.getByLabel('Habit name').inputValue()) === 'Water plants often', 'opened from search');
});
console.log('habits extras ok');

