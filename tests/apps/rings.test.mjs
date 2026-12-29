import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { withOS, expectText, assert, until, sleep, SHOTS } from '../harness.mjs';

const iso = (ago) => { const d = new Date(); d.setDate(d.getDate() - ago); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

await withOS(async (os) => {
  const { page } = os;
  await os.register('ada');
  const win = await os.open('rings');

  // An honest empty state that offers a first note.
  await win.getByRole('heading', { name: 'No rings yet' }).waitFor();
  await os.shot('rings-empty');
  await win.getByRole('button', { name: 'Write a first note' }).click();
  const notes = page.locator('.window[data-app="notes"]');
  await notes.getByLabel('Title').waitFor();
  await os.type(notes.getByLabel('Title'), 'Moss on the north side');
  await until(async () => (await os.api('GET', '/api/db/notes')).data[0]?.title === 'Moss on the north side', 'note saved');
  await notes.getByRole('button', { name: 'Close', exact: true }).click();
  await win.getByRole('img', { name: /Tree rings/ }).waitFor();

  // Some history: habit check-ins and finished tasks on earlier days, a journal entry a week ago.
  const days = {};
  for (const ago of [1, 2, 3, 5, 6, 7, 9, 12, 13, 18, 25, 40, 60]) days[iso(ago)] = true;
  await os.api('POST', '/api/db/habits', { name: 'Water the ferns', color: '#26a88d', days, target: 5, archived: false });
  await os.api('POST', '/api/db/habits', { name: 'Walk', color: '#26a88d', days: { [iso(1)]: true, [iso(2)]: true, [iso(7)]: true, [iso(12)]: true }, target: 3, archived: false });
  for (const [i, ago] of [1, 1, 3, 9, 9, 9, 18].entries()) {
    await os.api('POST', '/api/db/tasks', { title: `Finished chore ${i + 1}`, notes: '', done: true, doneAt: Date.now() - ago * 86400_000, priority: 0, list: '', tags: [], subtasks: [] });
  }
  await os.api('POST', '/api/db/journal', { date: iso(7), body: 'Planted a row of hazel.', mood: 4, tags: [] });
  await os.api('POST', '/api/db/events', { title: 'Seed swap', date: iso(7), start: '10:00', end: '11:00', allDay: false });
  await os.api('POST', '/api/db/contacts', { name: 'Linnea Holm', birthday: `--${iso(0).slice(5)}` });
  const doomed = (await os.api('POST', '/api/db/notes', { title: 'Short-lived thought', body: '', trashed: false })).data;
  await os.api('DELETE', `/api/db/notes/${doomed.id}`);
  await os.api('PUT', '/api/fs/write?path=/Documents/plan.md', { a: 1 });
  await page.reload();
  await win.getByRole('img', { name: /Tree rings/ }).waitFor();
  await sleep(300);
  await os.shot('rings-month');

  // Hover shows the day; click opens its panel; items open.
  const svg = win.locator('.rings-svg');
  const box = await svg.boundingBox();
  const size = Math.min(box.width, box.height);
  const centre = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  await page.mouse.move(centre.x, centre.y - size * 0.415);
  await win.locator('.rings-tip').waitFor();
  await expectText(win.locator('.rings-tip'), 'Click to open the day');
  await os.shot('rings-hover');
  await page.mouse.click(centre.x, centre.y - size * 0.415);
  await win.locator('.rings-day').waitFor();
  await expectText(win.locator('.rings-day h3'), 'Today');
  await expectText(win.locator('.rings-day'), 'Moss on the north side');
  await os.shot('rings-day');
  await win.getByRole('button', { name: 'Previous day' }).click();
  await expectText(win.locator('.rings-day'), 'Water the ferns');
  await win.locator('.rings-svg').focus();
  await page.keyboard.press('ArrowRight');
  await expectText(win.locator('.rings-day h3'), 'Today');
  await win.locator('.rings-day .rings-item', { hasText: 'Moss on the north side' }).click();
  await expectText(notes.getByLabel('Title'), 'Moss on the north side');
  await notes.getByRole('button', { name: 'Close', exact: true }).click();
  await win.getByRole('button', { name: 'Close day' }).click();

  // A deleted item stays on record but cannot be opened; a file opens from the day list.
  await win.getByRole('tab', { name: 'Timeline' }).click();
  await win.locator('.rings-timeline .rings-item', { hasText: 'Short-lived thought' }).click();
  await page.locator('.toast', { hasText: 'has been deleted' }).waitFor();
  await win.locator('.rings-timeline .rings-item', { hasText: 'plan.md' }).click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Show in Files' }).click();
  const files = page.locator('.window[data-app="files"]');
  await files.getByText('plan.md').first().waitFor();
  await files.getByRole('button', { name: 'Close', exact: true }).click();
  await win.getByRole('tab', { name: 'Trunk' }).click();

  // A file in the Trash says so, and the message leads to the Trash.
  await os.api('PUT', '/api/fs/write?path=/Documents/old-list.md', { a: 2 });
  await os.api('POST', '/api/fs/trash', { path: '/Documents/old-list.md' });
  await win.getByRole('tab', { name: 'Timeline' }).click();
  await expectText(win.locator('.rings-timeline .rings-item', { hasText: 'old-list.md' }), 'in the Trash');
  await win.locator('.rings-timeline .rings-item', { hasText: 'old-list.md' }).click();
  await page.locator('.toast', { hasText: 'is in the Trash' }).getByRole('button', { name: 'Show Trash' }).click();
  await files.getByText('old-list.md').first().waitFor();
  await files.getByRole('button', { name: 'Close', exact: true }).click();
  await win.getByRole('tab', { name: 'Trunk' }).click();

  // The growth replay draws the tree day by day and ends on the whole tree.
  await win.getByRole('button', { name: 'Replay growth' }).click();
  await sleep(1500);
  await os.shot('rings-replay');
  await win.getByRole('button', { name: 'Stop' }).waitFor();
  await win.getByRole('button', { name: 'Replay growth' }).waitFor({ timeout: 9000 });

  // Right-click a ring for a menu.
  await svg.click({ button: 'right', position: { x: box.width / 2, y: box.height / 2 - size * 0.415 } });
  await page.getByRole('menuitem', { name: 'Open Tue', exact: false }).or(page.getByRole('menuitem', { name: /^Open / })).first().click();
  await win.locator('.rings-day').waitFor();
  await win.getByRole('button', { name: 'Close day' }).click();

  // Ranges, highlight, on this day.
  await expectText(win.locator('.rings-stats'), 'Birthdays today');
  await expectText(win.locator('.rings-stats'), 'Linnea Holm');
  await expectText(win.locator('.rings-stats'), 'This week:');
  await expectText(win.locator('.rings-rhythm'), 'Busiest on ');
  await win.locator('.rings-side').evaluate((e) => { e.scrollTop = 300; });
  await os.shot('rings-rhythm');
  await win.locator('.rings-side').evaluate((e) => { e.scrollTop = 0; });
  await expectText(win.locator('.rings-stats'), 'One week ago');
  await win.getByRole('tab', { name: 'Week' }).click();
  await sleep(200);
  await os.shot('rings-week');
  await win.getByRole('tab', { name: 'Quarter' }).click();
  await sleep(200);
  await os.shot('rings-quarter');
  await win.getByRole('button', { name: /^Habits/ }).click();
  await sleep(200);
  await os.shot('rings-highlight');
  await win.getByRole('button', { name: /^Habits/ }).click();
  await win.getByRole('tab', { name: 'Month' }).click();

  // Save the picture to Pictures, both kinds.
  await win.getByRole('button', { name: 'Save PNG' }).click();
  await until(async () => (await os.api('GET', '/api/fs/list?path=/Pictures')).data.some((f) => f.name.endsWith('.png') && f.size > 20000), 'png saved');
  await win.getByRole('button', { name: 'Save SVG' }).click();
  await until(async () => (await os.api('GET', '/api/fs/list?path=/Pictures')).data.some((f) => f.name.endsWith('.svg')), 'svg saved');
  // Keep a copy of the saved picture next to the screenshots, to look at.
  const png = await page.evaluate(async () => {
    const list = await (await fetch('/api/fs/list?path=/Pictures')).json();
    const file = list.find((f) => f.name.endsWith('.png'));
    return [...new Uint8Array(await (await fetch(`/api/fs/raw?path=${encodeURIComponent(file.path)}`)).arrayBuffer())];
  });
  writeFileSync(path.join(SHOTS, 'rings-export.png'), Buffer.from(png));
  await page.locator('.toast', { hasText: '.png' }).getByRole('button', { name: 'Show in Files' }).click();
  await files.getByText(/Rings .*\.png/).first().waitFor();
  await files.getByRole('button', { name: 'Close', exact: true }).click();

  // Timeline: filters and search.
  await win.getByRole('tab', { name: 'Timeline' }).click();
  await win.locator('.rings-timeline').waitFor();
  await win.locator('.rings-filters').getByRole('button', { name: /^Tasks/ }).click();
  assert.equal(await win.locator('.rings-timeline .rings-item', { hasText: 'Water the ferns' }).count(), 0);
  await win.locator('.rings-filters').getByRole('button', { name: /^All apps/ }).click();
  // A habit check-off has a date but no time, so none is made up for it.
  const ticked = win.locator('.rings-timeline .rings-item', { hasText: 'checked off' }).first();
  assert.doesNotMatch(await ticked.innerText(), /\d\d:\d\d/);
  await os.type(win.getByRole('textbox', { name: 'Search activity' }), 'chore 4');
  await until(async () => (await win.locator('.rings-timeline .rings-item').count()) === 2, 'search narrows');
  await os.shot('rings-timeline');
  await win.getByRole('button', { name: 'Clear search' }).click();
  await win.getByRole('tab', { name: 'Trunk' }).click();

  // Light theme and a narrow window.
  await os.api('PATCH', '/api/settings', { theme: 'light' });
  await page.reload();
  await win.getByRole('img', { name: /Tree rings/ }).waitFor();
  await sleep(300);
  await os.shot('rings-light');
  await page.evaluate(() => { const w = document.querySelector('.window[data-app="rings"]'); w.style.width = '520px'; });
  await sleep(300);
  await os.shot('rings-narrow');
});
console.log('rings ok');
